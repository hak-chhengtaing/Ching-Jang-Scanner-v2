import JSZip from 'jszip';
import type { ImageOutputFormat } from '../types/scanner';
import { loadImage, triggerDownload } from './canvasEngine';
import { sanitizeFilename } from './pdfUtils';

export interface FormatSupportMap {
  png: boolean;
  jpeg: boolean;
  webp: boolean;
  bmp: boolean;
  avif: boolean;
}

/** Check which output image encodings the current browser supports natively (plus pure-TS BMP). */
export function detectBrowserImageFormatSupport(): FormatSupportMap {
  if (typeof document === 'undefined') {
    return { png: true, jpeg: true, webp: true, bmp: true, avif: false };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  const check = (mime: string) => {
    try {
      return canvas.toDataURL(mime).startsWith(`data:${mime}`);
    } catch {
      return false;
    }
  };
  return {
    png: true,
    jpeg: true,
    webp: check('image/webp'),
    bmp: true, // pure-TS 24-bit BMP encoder
    avif: check('image/avif'),
  };
}

/**
 * Pure TypeScript 24-bit uncompressed BMP encoder from RGBA ImageData buffer.
 * Works identically in browsers and Node unit tests!
 */
export function encodeRgbaToBmpBytes(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgRgb: [number, number, number] = [255, 255, 255],
): Uint8Array {
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up rows
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true); // 24-bit BGR
  view.setUint32(30, 0, true); // BI_RGB uncompressed
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // ~72 DPI
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  // Pixel data (bottom-up, BGR order, composited over bgRgb if alpha < 255)
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    const dstRow = 54 + y * rowSize;
    const srcRow = srcY * width * 4;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 3;
      const a = rgba[si + 3] / 255;
      const invA = 1 - a;
      out[di] = Math.round(rgba[si + 2] * a + bgRgb[2] * invA); // B
      out[di + 1] = Math.round(rgba[si + 1] * a + bgRgb[1] * invA); // G
      out[di + 2] = Math.round(rgba[si] * a + bgRgb[0] * invA); // R
    }
  }

  return out;
}

export function formatExtensionFromMime(mime: ImageOutputFormat): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/bmp':
      return 'bmp';
    case 'image/avif':
      return 'avif';
  }
}

/** Resolve the actual output MIME and matching file extension when canvas falls back (e.g. AVIF -> PNG). */
export function resolveConvertedMimeAndExt(
  requestedFormat: ImageOutputFormat,
  actualBlobType: string,
): { mime: string; ext: string; fellBack: boolean } {
  const normalized = actualBlobType.trim().toLowerCase();
  const known: Record<string, ImageOutputFormat> = {
    'image/png': 'image/png',
    'image/jpeg': 'image/jpeg',
    'image/jpg': 'image/jpeg',
    'image/webp': 'image/webp',
    'image/bmp': 'image/bmp',
    'image/avif': 'image/avif',
  };
  const resolved = known[normalized] ?? requestedFormat;
  return {
    mime: resolved,
    ext: formatExtensionFromMime(resolved),
    fellBack: resolved !== requestedFormat,
  };
}

function parseHexColorRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [255, 255, 255];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export interface ConvertImageOptions {
  format: ImageOutputFormat;
  quality: number; // 0.1..1.0
  width?: number;
  height?: number;
  keepAspectRatio: boolean;
  backgroundColor: string; // used for opaque formats (JPG/BMP)
  rotateDeg?: number;
  flipH?: boolean;
  flipV?: boolean;
}

export interface ConvertedImageResult {
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  bytes: number;
  ext: string;
  mime: string;
}

/** Convert an image File locally in the browser with transparency preservation where supported. */
export async function convertImageFile(
  file: File,
  opts: ConvertImageOptions,
): Promise<ConvertedImageResult> {
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objUrl);
    const rot = ((opts.rotateDeg ?? 0) % 360 + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const srcW = swap ? img.naturalHeight : img.naturalWidth;
    const srcH = swap ? img.naturalWidth : img.naturalHeight;

    let targetW = srcW;
    let targetH = srcH;
    if (opts.width && opts.width > 0 && opts.height && opts.height > 0) {
      if (opts.keepAspectRatio) {
        const s = Math.min(opts.width / srcW, opts.height / srcH);
        targetW = Math.max(1, Math.round(srcW * s));
        targetH = Math.max(1, Math.round(srcH * s));
      } else {
        targetW = Math.max(1, Math.round(opts.width));
        targetH = Math.max(1, Math.round(opts.height));
      }
    } else if (opts.width && opts.width > 0) {
      targetW = Math.max(1, Math.round(opts.width));
      targetH = opts.keepAspectRatio ? Math.max(1, Math.round((srcH * targetW) / srcW)) : srcH;
    } else if (opts.height && opts.height > 0) {
      targetH = Math.max(1, Math.round(opts.height));
      targetW = opts.keepAspectRatio ? Math.max(1, Math.round((srcW * targetH) / srcH)) : srcW;
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    let blob: Blob;
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable');

      const opaqueFormat = opts.format === 'image/jpeg' || opts.format === 'image/bmp';
      if (opaqueFormat) {
        ctx.fillStyle = opts.backgroundColor || '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
      } else {
        ctx.clearRect(0, 0, targetW, targetH);
      }

      ctx.save();
      ctx.translate(targetW / 2, targetH / 2);
      ctx.rotate((rot * Math.PI) / 180);
      if (opts.flipH || opts.flipV) {
        ctx.scale(opts.flipH ? -1 : 1, opts.flipV ? -1 : 1);
      }
      const drawW = swap ? targetH : targetW;
      const drawH = swap ? targetW : targetH;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      if (opts.format === 'image/bmp') {
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        const bmpBytes = encodeRgbaToBmpBytes(
          imgData.data,
          targetW,
          targetH,
          parseHexColorRgb(opts.backgroundColor || '#ffffff'),
        );
        blob = new Blob([bmpBytes as BlobPart], { type: 'image/bmp' });
      } else {
        blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Format conversion failed'))),
            opts.format,
            opts.format === 'image/png' ? undefined : Math.min(1, Math.max(0.1, opts.quality)),
          );
        });
      }
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }

    const previewUrl = URL.createObjectURL(blob);
    const { mime, ext } = resolveConvertedMimeAndExt(opts.format, blob.type || '');
    return {
      blob,
      previewUrl,
      width: targetW,
      height: targetH,
      bytes: blob.size,
      ext,
      mime,
    };
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

/** Bundle converted images into a single ZIP file download. */
export async function downloadConvertedBatchAsZip(
  items: Array<{ originalName: string; ext: string; blob: Blob }>,
  zipName = 'ching-jang-converted-images',
): Promise<void> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const item of items) {
    const base = sanitizeFilename(item.originalName.replace(/\.[^.]+$/, '')) || 'image';
    const key = `${base}.${item.ext}`;
    const seen = usedNames.get(key) ?? 0;
    usedNames.set(key, seen + 1);
    const filename = seen === 0 ? key : `${base}-${seen + 1}.${item.ext}`;
    const buf = await item.blob.arrayBuffer();
    zip.file(filename, buf);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(zipBlob, `${sanitizeFilename(zipName)}.zip`);
}
