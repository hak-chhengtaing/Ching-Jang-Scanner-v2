import type { ReviewExportFormat } from '../types/scanner';
import { triggerDownload } from './canvasEngine';
import { sanitizeFilename } from './pdfUtils';

export type MobileBrowserPlatform =
  | 'ios-safari'
  | 'ios-chrome'
  | 'ipad'
  | 'android'
  | 'desktop';

export type ShareOutcome = 'shared' | 'unsupported' | 'cancelled';

/**
 * Best-effort browser environment detection purely for showing accurate
 * Save / Share / Files guidance. Never used to gate core download fallback.
 */
export function detectMobileBrowserPlatform(
  userAgent?: string,
  maxTouchPoints?: number,
): MobileBrowserPlatform {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const touchPoints =
    maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0);

  if (!ua) return 'desktop';
  const lower = ua.toLowerCase();

  // Modern iPadOS reports Macintosh UA with multi-touch points.
  const isIpad = lower.includes('ipad') || (lower.includes('macintosh') && touchPoints > 1);
  if (isIpad) return 'ipad';

  const isIphone = lower.includes('iphone') || lower.includes('ipod');
  if (isIphone) {
    if (lower.includes('crios')) return 'ios-chrome';
    return 'ios-safari';
  }

  if (lower.includes('android')) return 'android';
  return 'desktop';
}

/** Whether the current browser supports Web Share API with file attachments. */
export function canShareFiles(mimeType = 'image/png', fileName = 'probe.png'): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    const probe = new File([new Blob(['x'], { type: mimeType })], fileName, {
      type: mimeType,
    });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

/**
 * Share an already-prepared File immediately inside the user's click gesture.
 * Do NOT insert setTimeout() or heavy async work before calling this helper,
 * or iOS Safari / iOS Chrome may reject with NotAllowedError.
 */
export async function sharePreparedFile(
  file: File,
  title?: string,
): Promise<ShareOutcome> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return 'unsupported';
  }

  let supported = false;
  try {
    supported = navigator.canShare({ files: [file] });
  } catch {
    supported = false;
  }
  if (!supported) return 'unsupported';

  try {
    await navigator.share({
      files: [file],
      title: title || file.name,
    });
    return 'shared';
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.toLowerCase().includes('cancel'))
    ) {
      return 'cancelled';
    }
    throw err;
  }
}

/**
 * Safe Object URL download with extended lifetime for large PDFs/ZIPs so slow
 * mobile browsers finish reading the blob before revocation.
 */
export function downloadBlobFile(
  blob: Blob,
  fileName: string,
  options?: { revokeAfterMs?: number },
): string {
  const safeName = sanitizeExportFileName(fileName);
  const largeFile = blob.size >= 2 * 1024 * 1024;
  const revokeAfterMs = options?.revokeAfterMs ?? (largeFile ? 60_000 : 30_000);
  triggerDownload(blob, safeName, revokeAfterMs);
  return safeName;
}

/** Preserve file extension while sanitizing the base filename safely. */
export function sanitizeExportFileName(fileName: string, fallbackBase = 'ching-jang-export'): string {
  const trimmed = fileName.trim();
  if (!trimmed) return fallbackBase;
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot > 0 && lastDot < trimmed.length - 1) {
    const base = sanitizeFilename(trimmed.slice(0, lastDot), fallbackBase);
    const ext = trimmed
      .slice(lastDot + 1)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    return ext ? `${base}.${ext}` : base;
  }
  return sanitizeFilename(trimmed, fallbackBase);
}

/** Strip a known image/document extension so users can edit the base name cleanly. */
export function stripFileExtension(fileName: string): string {
  return fileName.replace(/\.(jpe?g|png|webp|bmp|avif|tiff?|pdf|zip|txt|json)$/i, '').trim();
}

/** Fast deterministic pre-export size estimate for image dialogs. */
export function estimateExportImageBytes(
  width: number,
  height: number,
  format: ReviewExportFormat,
  quality: number,
  sourceBytes?: number,
  sourcePixels?: number,
): number {
  const pixels = Math.max(1, width * height);
  const clampedQ = Math.min(1, Math.max(0.3, quality));

  if (format === 'image/png') {
    if (sourceBytes && sourcePixels && sourcePixels > 0) {
      const ratio = pixels / sourcePixels;
      return Math.max(2048, Math.round(sourceBytes * ratio * 1.15));
    }
    // Typical document scan PNG compresses far below raw 4 B/px RGBA.
    return Math.max(4096, Math.round(pixels * 0.85));
  }

  if (format === 'image/webp') {
    const bpp = 0.08 + clampedQ * clampedQ * 0.48;
    return Math.max(2048, Math.round(pixels * bpp));
  }

  // JPEG
  const bpp = 0.12 + clampedQ * clampedQ * 0.72;
  return Math.max(2048, Math.round(pixels * bpp));
}
