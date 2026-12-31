/**
 * Pure-TS signature image processing helpers (unit-testable in Node.js).
 * Preserves the original image buffer unchanged so users can recolor or reset anytime.
 */

export interface SignatureProcessOptions {
  removeBackground: boolean;
  /** Threshold 0..100 for how aggressively near-background pixels become transparent (default 42). */
  bgThreshold?: number;
  /** Optional target ink hex color (e.g. "#0f172a"). Undefined/empty keeps original ink colors. */
  tintHex?: string | null;
  /** Opacity multiplier 0..1 applied to resulting alpha channel (default 1). */
  opacity?: number;
}

function parseHexColor(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/** Estimate paper background color from image borders (median/mean of brightest border pixels). */
export function estimateBackgroundColor(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
): [number, number, number] {
  const samples: Array<{ r: number; g: number; b: number; lum: number }> = [];
  const stepX = Math.max(1, Math.floor(w / 48));
  const stepY = Math.max(1, Math.floor(h / 48));

  const pushPx = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    if (rgba[idx + 3] < 40) return;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    samples.push({ r, g, b, lum: r * 0.299 + g * 0.587 + b * 0.114 });
  };

  for (let x = 0; x < w; x += stepX) {
    pushPx(x, 0);
    pushPx(x, h - 1);
  }
  for (let y = 1; y < h - 1; y += stepY) {
    pushPx(0, y);
    pushPx(w - 1, y);
  }

  if (samples.length === 0) return [255, 255, 255];

  samples.sort((a, b) => a.lum - b.lum);
  // Use upper-middle quantile (70th percentile) so stray dark ink on borders never skews paper color
  const pick = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.7))];
  return [pick.r, pick.g, pick.b];
}

/**
 * Pure RGBA processor: returns a NEW Uint8ClampedArray without mutating `src`.
 * Handles background removal on white/off-white/gray paper scans, smooth alpha edge feathering,
 * optional ink recoloring, and opacity control.
 */
export function processSignatureRgba(
  src: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  options: SignatureProcessOptions,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const bgThreshold = Math.max(0, Math.min(100, options.bgThreshold ?? 42));
  const tint = options.tintHex ? parseHexColor(options.tintHex) : null;
  const opacity = Math.max(0, Math.min(1, options.opacity ?? 1));

  // Estimate border background only when removing background
  const [bgR, bgG, bgB] = options.removeBackground
    ? estimateBackgroundColor(src, w, h)
    : [255, 255, 255];
  const bgLum = bgR * 0.299 + bgG * 0.587 + bgB * 0.114;

  // Map UI threshold (0..100) to color distance cutoffs
  const innerDist = 18 + bgThreshold * 1.15;
  const outerDist = innerDist + 48;

  for (let i = 0; i < src.length; i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    let a = src[i + 3];

    if (a === 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }

    if (options.removeBackground) {
      const dr = r - bgR;
      const dg = g - bgG;
      const db = b - bgB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      const lum = r * 0.299 + g * 0.587 + b * 0.114;

      if (dist <= innerDist && lum >= bgLum - 45 - bgThreshold * 0.6) {
        a = 0;
      } else if (dist < outerDist && lum >= bgLum - 85 - bgThreshold * 0.5) {
        const t = (dist - innerDist) / (outerDist - innerDist);
        a = Math.round(a * Math.max(0, Math.min(1, t * t)));
      }
    }

    a = Math.round(a * opacity);

    if (a === 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }

    if (tint) {
      // Replace ink RGB cleanly while preserving slight natural shading contrast
      const lum01 = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      const shade = 0.72 + Math.min(1, lum01 * 0.85) * 0.28;
      out[i] = Math.round(Math.min(255, tint[0] * shade));
      out[i + 1] = Math.round(Math.min(255, tint[1] * shade));
      out[i + 2] = Math.round(Math.min(255, tint[2] * shade));
    } else {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
    }
    out[i + 3] = a;
  }

  return out;
}

/** Browser helper: reprocess an original signature data URL without degrading the stored original. */
export async function processSignatureDataUrl(
  originalDataUrl: string,
  options: SignatureProcessOptions,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load signature image'));
    el.src = originalDataUrl;
  });

  const width = Math.max(1, img.naturalWidth);
  const height = Math.max(1, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { dataUrl: originalDataUrl, width, height };

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const processed = processSignatureRgba(imgData.data, width, height, options);
  const outImgData = new ImageData(new Uint8ClampedArray(processed), width, height);
  ctx.putImageData(outImgData, 0, 0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width,
    height,
  };
}
