import JSZip from 'jszip';
import type {
  PageEditState,
  ReviewExportFormat,
  ReviewExportResolution,
  ReviewExportSettings,
  ReviewScanItem,
} from '../types/scanner';
import {
  computeEditedDimensions,
  fitDimensionsToCanvasLimits,
  renderEditedPageToCanvas,
  triggerDownload,
} from './canvasEngine';
import { detectBrowserImageFormatSupport } from './imageConverter';
import { sanitizeFilename } from './pdfUtils';

/** Long-edge target for each export resolution preset. 0 = native resolution. */
export const EXPORT_RESOLUTION_MAX_EDGE: Record<ReviewExportResolution, number> = {
  original: 0,
  high: 2400,
  standard: 1600,
};

export interface ExportRenderPlan {
  /** Long-edge cap for the source render (0 = native). */
  sourceMaxEdge: number;
  outputWidth: number;
  outputHeight: number;
}

export interface ExportedScan {
  blob: Blob;
  width: number;
  height: number;
  mime: string;
  ext: string;
  bytes: number;
}

function clampQuality(quality: number): number {
  return Math.min(1, Math.max(0.3, quality));
}

export function formatLabelFromMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'JPEG';
  if (lower.includes('png')) return 'PNG';
  if (lower.includes('webp')) return 'WebP';
  if (lower.includes('avif')) return 'AVIF';
  if (lower.includes('bmp')) return 'BMP';
  return 'IMAGE';
}

export function extensionForFormat(format: ReviewExportFormat | string): string {
  switch (format) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
    default:
      return 'jpg';
  }
}

export function isExportFormatSupported(format: ReviewExportFormat): boolean {
  const support = detectBrowserImageFormatSupport();
  if (format === 'image/png') return support.png;
  if (format === 'image/jpeg') return support.jpeg;
  return support.webp;
}

/**
 * Work out the source render cap and resulting pixel dimensions so exports match
 * the chosen resolution preset without an unnecessary round trip through a
 * larger-than-needed canvas.
 */
export function planScanExport(
  item: Pick<ReviewScanItem, 'originalWidth' | 'originalHeight'>,
  edits: PageEditState,
  resolution: ReviewExportResolution,
): ExportRenderPlan {
  const edited = computeEditedDimensions(item.originalWidth, item.originalHeight, edits);
  const editedMax = Math.max(edited.width, edited.height);
  const presetEdge = EXPORT_RESOLUTION_MAX_EDGE[resolution] ?? 0;

  let targetScale = 1;
  if (presetEdge > 0 && editedMax > presetEdge) {
    targetScale = presetEdge / editedMax;
  }

  const sourceLong = Math.max(item.originalWidth, item.originalHeight);
  let sourceMaxEdge = targetScale >= 0.999 ? 0 : Math.max(1, Math.round(sourceLong * targetScale));

  // Respect browser canvas limits on the source image too.
  const sourceFit = fitDimensionsToCanvasLimits(
    item.originalWidth,
    item.originalHeight,
    sourceMaxEdge,
  );
  if (sourceFit.scale < 1) {
    sourceMaxEdge = Math.max(sourceFit.width, sourceFit.height);
  }

  const effectiveScale = sourceFit.scale;
  return {
    sourceMaxEdge,
    outputWidth: Math.max(1, Math.round(edited.width * effectiveScale)),
    outputHeight: Math.max(1, Math.round(edited.height * effectiveScale)),
  };
}

/** Render a scan with all edits (or untouched original) at the requested resolution and encode it locally. */
export async function renderScanToBlob(
  item: Pick<ReviewScanItem, 'originalDataUrl' | 'originalWidth' | 'originalHeight'>,
  edits: PageEditState,
  settings: ReviewExportSettings,
  options: {
    includeAnnotations?: boolean;
    sourceMode?: 'edited' | 'original';
    jpegBackgroundColor?: string;
  } = {},
): Promise<ExportedScan> {
  if (!isExportFormatSupported(settings.format)) {
    throw new Error('format-unsupported');
  }
  const sourceMode = options.sourceMode ?? 'edited';
  const isOpaqueTarget = settings.format === 'image/jpeg';
  const effectiveEdits: PageEditState =
    sourceMode === 'original'
      ? {
          ...edits,
          filter: 'original',
          adjustments: {
            brightness: 0,
            contrast: 0,
            saturation: 0,
            sharpness: 0,
            exposure: 0,
            highlights: 0,
            shadows: 0,
            gamma: 1,
            temperature: 0,
            blackPoint: 0,
            whitePoint: 100,
            backgroundWhiteness: 0,
            noiseReduction: 0,
            blur: 0,
          },
          clean: undefined,
          cropApplied: false,
          rotation: 0,
          straighten: 0,
          flipH: false,
          flipV: false,
          annotations: [],
          backgroundColor: isOpaqueTarget ? options.jpegBackgroundColor || '#ffffff' : 'transparent',
        }
      : {
          ...edits,
          backgroundColor: isOpaqueTarget ? options.jpegBackgroundColor || '#ffffff' : 'transparent',
        };

  const plan = planScanExport(item, effectiveEdits, settings.resolution);
  const canvas = await renderEditedPageToCanvas(
    item.originalDataUrl,
    effectiveEdits,
    {
      maxEdge: plan.sourceMaxEdge,
      includeAnnotations: sourceMode === 'original' ? false : options.includeAnnotations ?? true,
      applyCrop: sourceMode === 'original' ? false : effectiveEdits.cropApplied,
    },
  );

  const mime = settings.format;
  const quality = mime === 'image/png' ? undefined : clampQuality(settings.quality);
  let blob: Blob;
  try {
    blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('encode-failed'))),
        mime,
        quality,
      );
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }

  if (blob.type && blob.type !== mime) {
    throw new Error('format-unsupported');
  }
  const ext = extensionForFormat(mime);
  return {
    blob,
    width: plan.outputWidth,
    height: plan.outputHeight,
    mime: blob.type || mime,
    ext,
    bytes: blob.size,
  };
}

export function buildScanFilename(
  index: number,
  ext: string,
  baseName?: string,
  options?: { includePageNumber?: boolean; customFileName?: string },
): string {
  if (options?.customFileName && options.customFileName.trim()) {
    const safe = sanitizeFilename(options.customFileName.replace(/\.[a-z0-9]+$/i, ''), 'ching-jang-scan');
    return `${safe}.${ext}`;
  }
  if (baseName && baseName.trim()) {
    const safe = sanitizeFilename(baseName, 'ching-jang-scan');
    if (options?.includePageNumber === false) {
      return `${safe}.${ext}`;
    }
    return `${safe}-page-${index + 1}.${ext}`;
  }
  return `ching-jang-scan-${String(index + 1).padStart(2, '0')}.${ext}`;
}

export interface ScanDownloadResult extends ExportedScan {
  fileName: string;
}

/** Render and download a single scan image directly (no PDF, no server). */
export async function downloadScanImage(
  item: Pick<ReviewScanItem, 'originalDataUrl' | 'originalWidth' | 'originalHeight'>,
  edits: PageEditState,
  settings: ReviewExportSettings,
  index: number,
  options: {
    fileNameBase?: string;
    customFileName?: string;
    includePageNumber?: boolean;
    includeAnnotations?: boolean;
    sourceMode?: 'edited' | 'original';
    jpegBackgroundColor?: string;
  } = {},
): Promise<ScanDownloadResult> {
  const out = await renderScanToBlob(item, edits, settings, {
    includeAnnotations: options.includeAnnotations,
    sourceMode: options.sourceMode,
    jpegBackgroundColor: options.jpegBackgroundColor,
  });
  const fileName = buildScanFilename(index, out.ext, options.fileNameBase, {
    customFileName: options.customFileName,
    includePageNumber: options.includePageNumber,
  });
  triggerDownload(out.blob, fileName);
  return { ...out, fileName };
}

/** Whether the Web Share API can share image files on this device/browser. */
export function canShareImageFiles(): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    const probe = new File([new Blob(['x'], { type: 'image/png' })], 'probe.png', {
      type: 'image/png',
    });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function shareScanImage(
  item: Pick<ReviewScanItem, 'originalDataUrl' | 'originalWidth' | 'originalHeight'>,
  edits: PageEditState,
  settings: ReviewExportSettings,
  index: number,
  options: {
    fileNameBase?: string;
    customFileName?: string;
    includePageNumber?: boolean;
    includeAnnotations?: boolean;
    sourceMode?: 'edited' | 'original';
    jpegBackgroundColor?: string;
  } = {},
): Promise<'shared' | 'unsupported' | 'cancelled'> {
  if (!canShareImageFiles()) return 'unsupported';
  const out = await renderScanToBlob(item, edits, settings, {
    includeAnnotations: options.includeAnnotations,
    sourceMode: options.sourceMode,
    jpegBackgroundColor: options.jpegBackgroundColor,
  });
  const fileName = buildScanFilename(index, out.ext, options.fileNameBase, {
    customFileName: options.customFileName,
    includePageNumber: options.includePageNumber,
  });
  const file = new File([out.blob], fileName, { type: out.mime });
  if (!navigator.canShare({ files: [file] })) return 'unsupported';
  try {
    await navigator.share({ files: [file], title: fileName });
    return 'shared';
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
    throw error;
  }
}

export interface ZipExportEntry {
  item: Pick<ReviewScanItem, 'originalDataUrl' | 'originalWidth' | 'originalHeight'>;
  edits: PageEditState;
  index: number;
}

/** Render every scan and bundle them into a single ZIP archive download. */
export async function downloadScansAsZip(
  entries: ZipExportEntry[],
  settings: ReviewExportSettings,
  options: { onProgress?: (done: number, total: number) => void } = {},
): Promise<{ fileName: string; count: number }> {
  if (entries.length === 0) throw new Error('nothing-to-export');
  const zip = new JSZip();
  const usedNames = new Map<string, number>();
  const total = entries.length;

  for (let i = 0; i < entries.length; i++) {
    const { item, edits, index } = entries[i];
    const out = await renderScanToBlob(item, edits, settings);
    const base = `ching-jang-scan-${String(index + 1).padStart(2, '0')}`;
    const seen = usedNames.get(base) ?? 0;
    usedNames.set(base, seen + 1);
    const name = seen === 0 ? `${base}.${out.ext}` : `${base}-${seen + 1}.${out.ext}`;
    const buf = await out.blob.arrayBuffer();
    zip.file(name, buf);
    options.onProgress?.(i + 1, total);
    // Yield so the progress UI can paint between heavy renders.
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const fileName = `${sanitizeFilename(`ching-jang-scans-${stamp}`, 'ching-jang-scans')}.zip`;
  triggerDownload(zipBlob, fileName);
  return { fileName, count: entries.length };
}
