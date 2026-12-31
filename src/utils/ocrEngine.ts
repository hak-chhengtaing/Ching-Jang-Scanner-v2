import { createWorker } from 'tesseract.js';
import type { OcrLanguage } from '../types/scanner';

export interface OcrProgress {
  status: 'init' | 'loading' | 'recognizing';
  progress: number; // 0..100
  rawStatus?: string;
}

export interface OcrResult {
  text: string;
  confidence: number;
}

export interface OcrSession {
  /** Recognize text in one image, reusing the already-initialized worker. */
  recognize(
    imageDataUrl: string,
    onProgress?: (p: OcrProgress) => void,
  ): Promise<OcrResult>;
  /** Release the worker (and its WASM memory) when the batch is finished. */
  terminate(): Promise<void>;
}

/** Translate a raw Tesseract.js logger message into UI progress. */
export function mapTesseractProgress(status: string, rawProgress: number): OcrProgress | null {
  const pct = Number.isFinite(rawProgress) ? Math.round(rawProgress * 100) : 0;
  if (status.includes('loading language')) {
    return {
      status: 'loading',
      progress: Math.max(10, Math.min(60, pct * 0.6)),
      rawStatus: status,
    };
  }
  if (status.includes('recognizing')) {
    return {
      status: 'recognizing',
      progress: Math.max(20, Math.min(99, 25 + pct * 0.74)),
      rawStatus: status,
    };
  }
  if (status.includes('initializing')) {
    return { status: 'loading', progress: 15, rawStatus: status };
  }
  return null;
}

function wrapOcrError(err: unknown, language: OcrLanguage): Error {
  const isKhmer = language === 'khm' || language === 'eng+khm';
  const message = err instanceof Error ? err.message : String(err);
  return new Error(isKhmer ? `KHMER_OCR_LOAD_ERROR: ${message}` : message);
}

/**
 * Create a reusable local OCR worker. Tesseract.js caches trained data, and
 * reusing one worker across pages avoids re-initializing the WASM engine and
 * re-checking language models for every page of a multi-page document.
 */
export async function createOcrSession(
  language: OcrLanguage,
  onProgress?: (p: OcrProgress) => void,
): Promise<OcrSession> {
  onProgress?.({ status: 'init', progress: 5 });

  let activeProgress = onProgress;
  let terminateRequested = false;
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

  try {
    worker = await createWorker(language, 1, {
      logger: (msg) => {
        if (!msg || !msg.status) return;
        const mapped = mapTesseractProgress(
          String(msg.status),
          typeof msg.progress === 'number' ? msg.progress : 0,
        );
        if (mapped) activeProgress?.({ ...mapped, rawStatus: msg.status });
      },
    });
  } catch (err) {
    throw wrapOcrError(err, language);
  }

  const terminate = async () => {
    if (terminateRequested || !worker) return;
    terminateRequested = true;
    try {
      await worker.terminate();
    } catch {
      // Ignore termination cleanup error
    }
    worker = null;
  };

  return {
    async recognize(imageDataUrl, progressCb) {
      if (!worker) throw wrapOcrError(new Error('OCR worker is not available'), language);
      activeProgress = progressCb ?? onProgress;
      try {
        const result = await worker.recognize(imageDataUrl);
        activeProgress?.({ status: 'recognizing', progress: 100 });
        return {
          text: (result.data.text || '').trim(),
          confidence: result.data.confidence ?? 0,
        };
      } catch (err) {
        throw wrapOcrError(err, language);
      }
    },
    terminate,
  };
}

/**
 * Run local browser OCR via Tesseract.js for a single image.
 * Documents stay on-device; only traineddata language models are fetched when needed.
 */
export async function recognizeImageText(
  imageDataUrl: string,
  language: OcrLanguage,
  onProgress?: (p: OcrProgress) => void,
): Promise<OcrResult> {
  let session: OcrSession | null = null;
  try {
    session = await createOcrSession(language, onProgress);
    return await session.recognize(imageDataUrl, onProgress);
  } finally {
    if (session) await session.terminate();
  }
}
