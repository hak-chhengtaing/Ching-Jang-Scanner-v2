export type OcrPreprocessMode =
  | 'none'
  | 'grayscale'
  | 'enhanced'
  | 'binarize';

export interface OcrPreprocessOptions {
  mode: OcrPreprocessMode;
  brightness: number; // -50..50
  contrast: number; // -50..100
  rotationDeg: 0 | 90 | 180 | 270;
  maxEdge: number; // 0 = no resize, default 2600
}

export const DEFAULT_OCR_PREPROCESS: OcrPreprocessOptions = {
  mode: 'none',
  brightness: 0,
  contrast: 0,
  rotationDeg: 0,
  maxEdge: 2600,
};

export interface OcrScaledSize {
  width: number;
  height: number;
  resized: boolean;
}

/**
 * Compute working dimensions for OCR so huge 12MP–48MP photos do not exhaust
 * WASM memory on mobile browsers while preserving the untouched original.
 */
export function computeOcrTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  rotationDeg: number,
  maxEdge: number,
): OcrScaledSize {
  const rot = ((rotationDeg % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const orientedW = Math.max(1, swap ? srcHeight : srcWidth);
  const orientedH = Math.max(1, swap ? srcWidth : srcHeight);
  const longEdge = Math.max(orientedW, orientedH);

  if (maxEdge <= 0 || longEdge <= maxEdge) {
    return { width: orientedW, height: orientedH, resized: false };
  }
  const scale = maxEdge / longEdge;
  return {
    width: Math.max(1, Math.round(orientedW * scale)),
    height: Math.max(1, Math.round(orientedH * scale)),
    resized: true,
  };
}

/**
 * Pure RGBA preprocessing pipeline for OCR working copies.
 * Supports grayscale, contrast stretching, brightness/contrast tuning, and
 * adaptive-like thresholding (binarization) without mutating the source image.
 */
export function applyOcrPreprocessingInPlace(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: Pick<OcrPreprocessOptions, 'mode' | 'brightness' | 'contrast'>,
): void {
  const totalPixels = Math.max(1, width * height);
  const isNeutral =
    opts.mode === 'none' && opts.brightness === 0 && opts.contrast === 0;
  if (isNeutral) return;

  const gray = new Uint8Array(totalPixels);
  let minLum = 255;
  let maxLum = 0;

  const brightOffset = opts.brightness * 2.1;
  const contrastFactor = Math.pow((opts.contrast + 100) / 100, 1.5);

  for (let i = 0; i < totalPixels; i++) {
    const si = i * 4;
    const lum = 0.299 * rgba[si] + 0.587 * rgba[si + 1] + 0.114 * rgba[si + 2];
    const adjusted = Math.max(
      0,
      Math.min(255, (lum - 128) * contrastFactor + 128 + brightOffset),
    );
    const v = Math.round(adjusted);
    gray[i] = v;
    if (v < minLum) minLum = v;
    if (v > maxLum) maxLum = v;
  }

  // Contrast stretching for 'enhanced' and 'binarize'
  if ((opts.mode === 'enhanced' || opts.mode === 'binarize') && maxLum > minLum + 8) {
    const span = maxLum - minLum;
    for (let i = 0; i < totalPixels; i++) {
      gray[i] = Math.max(0, Math.min(255, Math.round(((gray[i] - minLum) * 255) / span)));
    }
  }

  if (opts.mode === 'binarize') {
    // Simple local-block adaptive threshold via integral image
    const integral = new Uint32Array((width + 1) * (height + 1));
    const stride = width + 1;
    for (let y = 0; y < height; y++) {
      let rowSum = 0;
      const gRow = y * width;
      const iRow = (y + 1) * stride;
      const prevRow = y * stride;
      for (let x = 0; x < width; x++) {
        rowSum += gray[gRow + x];
        integral[iRow + x + 1] = integral[prevRow + x + 1] + rowSum;
      }
    }
    const radius = Math.max(8, Math.min(24, Math.round(Math.min(width, height) / 32)));
    const bias = 12;

    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      for (let x = 0; x < width; x++) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(width - 1, x + radius);
        const count = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integral[(y1 + 1) * stride + (x1 + 1)] -
          integral[y0 * stride + (x1 + 1)] -
          integral[(y1 + 1) * stride + x0] +
          integral[y0 * stride + x0];
        const mean = sum / count;
        const val = gray[y * width + x] < mean - bias ? 0 : 255;
        const si = (y * width + x) * 4;
        rgba[si] = val;
        rgba[si + 1] = val;
        rgba[si + 2] = val;
      }
    }
    return;
  }

  if (opts.mode === 'grayscale' || opts.mode === 'enhanced') {
    for (let i = 0; i < totalPixels; i++) {
      const si = i * 4;
      const v = gray[i];
      rgba[si] = v;
      rgba[si + 1] = v;
      rgba[si + 2] = v;
    }
    return;
  }

  // mode === 'none' with brightness/contrast only (keep original color hue)
  for (let i = 0; i < totalPixels; i++) {
    const si = i * 4;
    for (let c = 0; c < 3; c++) {
      const val = (rgba[si + c] - 128) * contrastFactor + 128 + brightOffset;
      rgba[si + c] = Math.max(0, Math.min(255, Math.round(val)));
    }
  }
}

/**
 * Prepare a rotated/preprocessed working copy data URL for OCR without
 * altering the user's original image.
 */
export async function prepareOcrWorkingImage(
  sourceDataUrl: string,
  opts: OcrPreprocessOptions,
): Promise<{
  dataUrl: string;
  width: number;
  height: number;
  resized: boolean;
  originalWidth: number;
  originalHeight: number;
}> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load OCR image'));
    el.src = sourceDataUrl;
  });

  const target = computeOcrTargetDimensions(
    img.naturalWidth,
    img.naturalHeight,
    opts.rotationDeg,
    opts.maxEdge,
  );

  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, target.width, target.height);

    const rot = ((opts.rotationDeg % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    ctx.save();
    ctx.translate(target.width / 2, target.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    const drawW = swap ? target.height : target.width;
    const drawH = swap ? target.width : target.height;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    if (opts.mode !== 'none' || opts.brightness !== 0 || opts.contrast !== 0) {
      const imgData = ctx.getImageData(0, 0, target.width, target.height);
      applyOcrPreprocessingInPlace(imgData.data, target.width, target.height, opts);
      ctx.putImageData(imgData, 0, 0);
    }

    const dataUrl = canvas.toDataURL('image/png');
    return {
      dataUrl,
      width: target.width,
      height: target.height,
      resized: target.resized,
      originalWidth: img.naturalWidth,
      originalHeight: img.naturalHeight,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
