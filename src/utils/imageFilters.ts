import {
  DEFAULT_ADJUSTMENTS,
  type DocumentCleanOptions,
  type FilterPreset,
  type ImageAdjustments,
} from '../types/scanner';
import { clamp } from './geometry';

export function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/** Check if adjustments differ from neutral defaults. */
export function hasCustomAdjustments(adj: ImageAdjustments): boolean {
  return (
    adj.brightness !== DEFAULT_ADJUSTMENTS.brightness ||
    adj.contrast !== DEFAULT_ADJUSTMENTS.contrast ||
    adj.saturation !== DEFAULT_ADJUSTMENTS.saturation ||
    adj.sharpness !== DEFAULT_ADJUSTMENTS.sharpness ||
    adj.exposure !== DEFAULT_ADJUSTMENTS.exposure ||
    adj.highlights !== DEFAULT_ADJUSTMENTS.highlights ||
    adj.shadows !== DEFAULT_ADJUSTMENTS.shadows ||
    Math.abs(adj.gamma - DEFAULT_ADJUSTMENTS.gamma) > 0.005 ||
    adj.temperature !== DEFAULT_ADJUSTMENTS.temperature ||
    adj.blackPoint !== DEFAULT_ADJUSTMENTS.blackPoint ||
    adj.whitePoint !== DEFAULT_ADJUSTMENTS.whitePoint ||
    (adj.backgroundWhiteness ?? 0) > 0 ||
    (adj.noiseReduction ?? 0) > 0 ||
    (adj.blur ?? 0) > 0
  );
}

/**
 * Compute adaptive luminance histogram bounds (for auto-enhance & document filters).
 */
export function computeLuminancePercentiles(
  data: Uint8ClampedArray,
  lowPct = 0.02,
  highPct = 0.98,
): { low: number; high: number; mean: number } {
  const hist = new Uint32Array(256);
  const pixelCount = data.length / 4;
  let sum = 0;

  const stride = pixelCount > 250000 ? 16 : 4;
  let sampled = 0;
  for (let i = 0; i < data.length; i += stride) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    hist[lum]++;
    sum += lum;
    sampled++;
  }

  if (sampled === 0) return { low: 0, high: 255, mean: 128 };

  const lowTarget = sampled * lowPct;
  const highTarget = sampled * highPct;
  let acc = 0;
  let low = 0;
  let high = 255;
  let foundLow = false;

  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (!foundLow && acc >= lowTarget) {
      low = v;
      foundLow = true;
    }
    if (acc >= highTarget) {
      high = v;
      break;
    }
  }

  return { low, high: Math.max(low + 1, high), mean: sum / sampled };
}

/** Compute Otsu optimal global threshold for grayscale luminance values. */
export function computeOtsuThreshold(data: Uint8ClampedArray): number {
  const hist = new Uint32Array(256);
  const stride = data.length > 1000000 ? 16 : 4;
  let total = 0;
  for (let i = 0; i < data.length; i += stride) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    hist[lum]++;
    total++;
  }
  if (total === 0) return 128;

  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let varMax = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > varMax) {
      varMax = varBetween;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Estimate smooth uneven background illumination using block 88th-percentile luminance
 * and divide it out to genuinely remove shadows, gradients, and gray paper tones.
 */
export function removeBackgroundIlluminationInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  strength = 0.85,
  preserveColor = true,
): void {
  if (width < 8 || height < 8 || strength <= 0.01) return;

  const gridCols = clamp(Math.round(width / 32), 4, 24);
  const gridRows = clamp(Math.round(height / 32), 4, 24);
  const bgGrid = new Float32Array(gridCols * gridRows);

  const cellW = width / gridCols;
  const cellH = height / gridRows;

  // Estimate bright paper level in each grid cell using 88th percentile luminance
  const hist = new Uint32Array(256);
  for (let gy = 0; gy < gridRows; gy++) {
    const y0 = Math.floor(gy * cellH);
    const y1 = Math.min(height, Math.ceil((gy + 1) * cellH));
    for (let gx = 0; gx < gridCols; gx++) {
      const x0 = Math.floor(gx * cellW);
      const x1 = Math.min(width, Math.ceil((gx + 1) * cellW));
      hist.fill(0);
      let count = 0;
      const stepY = Math.max(1, Math.floor((y1 - y0) / 14));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 14));
      for (let y = y0; y < y1; y += stepY) {
        const row = y * width * 4;
        for (let x = x0; x < x1; x += stepX) {
          const i = row + x * 4;
          const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
          hist[lum]++;
          count++;
        }
      }
      const target = count * 0.88;
      let acc = 0;
      let ref = 240;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= target) {
          ref = v;
          break;
        }
      }
      bgGrid[gy * gridCols + gx] = Math.max(60, ref);
    }
  }

  // Smooth the illumination grid slightly to avoid block seams
  const smoothed = new Float32Array(bgGrid.length);
  for (let gy = 0; gy < gridRows; gy++) {
    for (let gx = 0; gx < gridCols; gx++) {
      let sum = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= gridRows) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= gridCols) continue;
          sum += bgGrid[ny * gridCols + nx];
          cnt++;
        }
      }
      smoothed[gy * gridCols + gx] = sum / Math.max(1, cnt);
    }
  }

  const s = clamp(strength, 0, 1);

  for (let y = 0; y < height; y++) {
    const fy = (y / Math.max(1, height - 1)) * (gridRows - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(gridRows - 1, y0 + 1);
    const ty = fy - y0;
    const rowOff = y * width * 4;

    for (let x = 0; x < width; x++) {
      const fx = (x / Math.max(1, width - 1)) * (gridCols - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(gridCols - 1, x0 + 1);
      const tx = fx - x0;

      const b00 = smoothed[y0 * gridCols + x0];
      const b10 = smoothed[y0 * gridCols + x1];
      const b01 = smoothed[y1 * gridCols + x0];
      const b11 = smoothed[y1 * gridCols + x1];
      const top = b00 + (b10 - b00) * tx;
      const bot = b01 + (b11 - b01) * tx;
      const bgVal = Math.max(55, top + (bot - top) * ty);

      const idx = rowOff + x * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      const gain = clamp(250 / bgVal, 0.85, 3.2);
      const effGain = 1 + (gain - 1) * s;

      if (preserveColor) {
        data[idx] = clampByte(r * effGain);
        data[idx + 1] = clampByte(g * effGain);
        data[idx + 2] = clampByte(b * effGain);
      } else {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const v = clampByte(lum * effGain);
        data[idx] = data[idx + 1] = data[idx + 2] = v;
      }
    }
  }
}

/**
 * Edge-preserving 3x3 neighborhood denoise pass.
 * Smooths subtle sensor speckle while keeping sharp ink edges intact.
 */
export function applyNoiseReductionInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount: number, // 0..1
): void {
  const s = clamp(amount, 0, 1);
  if (s <= 0.02 || width < 3 || height < 3) return;

  const src = new Uint8ClampedArray(data);
  const rowStride = width * 4;
  // Threshold controlling edge preservation
  const edgeLimit = 18 + s * 42;

  for (let y = 1; y < height - 1; y++) {
    const row = y * rowStride;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x * 4;
      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];

      let sr = cr;
      let sg = cg;
      let sb = cb;
      let wSum = 1;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const ni = idx + dy * rowStride + dx * 4;
          const nr = src[ni];
          const ng = src[ni + 1];
          const nb = src[ni + 2];
          const diff =
            (Math.abs(nr - cr) + Math.abs(ng - cg) + Math.abs(nb - cb)) / 3;
          if (diff < edgeLimit) {
            const w = 1 - diff / edgeLimit;
            sr += nr * w;
            sg += ng * w;
            sb += nb * w;
            wSum += w;
          }
        }
      }

      const avgR = sr / wSum;
      const avgG = sg / wSum;
      const avgB = sb / wSum;
      data[idx] = clampByte(cr + (avgR - cr) * s);
      data[idx + 1] = clampByte(cg + (avgG - cg) * s);
      data[idx + 2] = clampByte(cb + (avgB - cb) * s);
    }
  }
}

/** Fast separable box blur (radius in pixels, 1..20). */
export function applyBoxBlurInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
): void {
  const r = clamp(Math.round(radius), 0, 18);
  if (r <= 0 || width < 3 || height < 3) return;

  const tmp = new Uint8ClampedArray(data.length);
  const diam = r * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    let sr = 0, sg = 0, sb = 0, sa = 0;
    for (let x = -r; x <= r; x++) {
      const cx = clamp(x, 0, width - 1);
      const idx = rowOff + cx * 4;
      sr += data[idx];
      sg += data[idx + 1];
      sb += data[idx + 2];
      sa += data[idx + 3];
    }
    for (let x = 0; x < width; x++) {
      const outIdx = rowOff + x * 4;
      tmp[outIdx] = (sr / diam) | 0;
      tmp[outIdx + 1] = (sg / diam) | 0;
      tmp[outIdx + 2] = (sb / diam) | 0;
      tmp[outIdx + 3] = (sa / diam) | 0;

      const remX = clamp(x - r, 0, width - 1);
      const addX = clamp(x + r + 1, 0, width - 1);
      const remIdx = rowOff + remX * 4;
      const addIdx = rowOff + addX * 4;
      sr += data[addIdx] - data[remIdx];
      sg += data[addIdx + 1] - data[remIdx + 1];
      sb += data[addIdx + 2] - data[remIdx + 2];
      sa += data[addIdx + 3] - data[remIdx + 3];
    }
  }

  // Vertical pass
  const rowStride = width * 4;
  for (let x = 0; x < width; x++) {
    const colOff = x * 4;
    let sr = 0, sg = 0, sb = 0, sa = 0;
    for (let y = -r; y <= r; y++) {
      const cy = clamp(y, 0, height - 1);
      const idx = cy * rowStride + colOff;
      sr += tmp[idx];
      sg += tmp[idx + 1];
      sb += tmp[idx + 2];
      sa += tmp[idx + 3];
    }
    for (let y = 0; y < height; y++) {
      const outIdx = y * rowStride + colOff;
      data[outIdx] = (sr / diam) | 0;
      data[outIdx + 1] = (sg / diam) | 0;
      data[outIdx + 2] = (sb / diam) | 0;
      data[outIdx + 3] = (sa / diam) | 0;

      const remY = clamp(y - r, 0, height - 1);
      const addY = clamp(y + r + 1, 0, height - 1);
      const remIdx = remY * rowStride + colOff;
      const addIdx = addY * rowStride + colOff;
      sr += tmp[addIdx] - tmp[remIdx];
      sg += tmp[addIdx + 1] - tmp[remIdx + 1];
      sb += tmp[addIdx + 2] - tmp[remIdx + 2];
      sa += tmp[addIdx + 3] - tmp[remIdx + 3];
    }
  }
}

/** Auto white-balance gain factors via gray-world assumption with soft clamping. */
function computeGrayWorldGains(data: Uint8ClampedArray): { gr: number; gg: number; gb: number } {
  const stride = data.length > 500000 ? 16 : 4;
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let i = 0; i < data.length; i += stride) {
    sr += data[i];
    sg += data[i + 1];
    sb += data[i + 2];
    n++;
  }
  if (n === 0) return { gr: 1, gg: 1, gb: 1 };
  const mr = sr / n;
  const mg = sg / n;
  const mb = sb / n;
  const avg = (mr + mg + mb) / 3;
  return {
    gr: clamp(avg / Math.max(20, mr), 0.78, 1.32),
    gg: clamp(avg / Math.max(20, mg), 0.78, 1.32),
    gb: clamp(avg / Math.max(20, mb), 0.78, 1.32),
  };
}

/**
 * Apply preset filter + manual Clean & Enhance adjustments to an RGBA Uint8ClampedArray in-place.
 * Pure function — testable in Node without DOM/Canvas!
 */
export function applyFiltersAndAdjustments(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  filter: FilterPreset,
  adj: ImageAdjustments,
): void {
  const bgWhite = adj.backgroundWhiteness ?? 0;
  const noiseRed = adj.noiseReduction ?? 0;
  const blurRadius = adj.blur ?? 0;

  const needsFilter = filter !== 'original';
  const needsAdj = hasCustomAdjustments(adj);
  if (!needsFilter && !needsAdj) return;

  // Spatial pre-passes for Clean & Enhance presets
  if (filter === 'clean-background') {
    removeBackgroundIlluminationInPlace(data, width, height, 0.92, true);
  } else if (filter === 'remove-shadows') {
    removeBackgroundIlluminationInPlace(data, width, height, 0.85, true);
  } else if (filter === 'denoise') {
    applyNoiseReductionInPlace(data, width, height, 0.78);
  } else if (filter === 'whiten-paper') {
    removeBackgroundIlluminationInPlace(data, width, height, 0.65, true);
  } else if (filter === 'text-clarity') {
    removeBackgroundIlluminationInPlace(data, width, height, 0.82, false);
  } else if (filter === 'doc-restoration') {
    applyNoiseReductionInPlace(data, width, height, 0.45);
    removeBackgroundIlluminationInPlace(data, width, height, 0.92, true);
  }

  // Optional user-controlled noise reduction before tonal adjustments
  if (noiseRed > 0 && filter !== 'denoise' && filter !== 'doc-restoration') {
    applyNoiseReductionInPlace(data, width, height, noiseRed / 100);
  }

  const stats = computeLuminancePercentiles(data, 0.02, 0.96);
  const otsuThresh = filter === 'bw' ? computeOtsuThreshold(data) : 128;
  const wbGains =
    filter === 'color-correction' ? computeGrayWorldGains(data) : { gr: 1, gg: 1, gb: 1 };

  const expMul = Math.pow(2, adj.exposure / 100);
  const brightShift = adj.brightness * 1.35;
  const contrastFactor =
    adj.contrast === 0 ? 1 : (259 * (adj.contrast * 1.2 + 255)) / (255 * (259 - adj.contrast * 1.2));
  const satMul = 1 + adj.saturation / 100;
  const invGamma = adj.gamma > 0 ? 1 / adj.gamma : 1;
  const tempShift = adj.temperature * 0.65;
  const bp = (adj.blackPoint / 100) * 255;
  const wp = Math.max(bp + 1, (adj.whitePoint / 100) * 255);
  const levelScale = 255 / (wp - bp);
  const hlShift = adj.highlights * 0.55;
  const shShift = adj.shadows * 0.55;
  const whiteLiftThreshold = 235 - bgWhite * 0.72; // higher whiteness pushes grayer paper to white

  const gammaLut = new Uint8Array(256);
  const useGamma = Math.abs(adj.gamma - 1.0) > 0.005;
  if (useGamma) {
    for (let v = 0; v < 256; v++) {
      gammaLut[v] = clampByte(Math.pow(v / 255, invGamma) * 255);
    }
  }

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // 1. Preset Filter
    switch (filter) {
      case 'auto-enhance': {
        const span = Math.max(30, stats.high - stats.low);
        r = clampByte(((r - stats.low) * 255) / span);
        g = clampByte(((g - stats.low) * 255) / span);
        b = clampByte(((b - stats.low) * 255) / span);
        r = clampByte(r * 1.03);
        g = clampByte(g * 1.03);
        b = clampByte(b * 1.03);
        break;
      }
      case 'clean-background': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        if (lum > 205) {
          r = g = b = 255;
        } else {
          const cf = 1.24;
          r = clampByte((r - 140) * cf + 132);
          g = clampByte((g - 140) * cf + 132);
          b = clampByte((b - 140) * cf + 132);
        }
        break;
      }
      case 'remove-shadows': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        if (lum > 224) {
          r = clampByte(r + (255 - r) * 0.65);
          g = clampByte(g + (255 - g) * 0.65);
          b = clampByte(b + (255 - b) * 0.65);
        } else {
          r = clampByte((r - 128) * 1.12 + 128);
          g = clampByte((g - 128) * 1.12 + 128);
          b = clampByte((b - 128) * 1.12 + 128);
        }
        break;
      }
      case 'whiten-paper': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const isNeutral = maxC - minC < 36;
        if (lum > 188 && isNeutral) {
          const t = clamp((lum - 188) / 48, 0, 1);
          r = clampByte(r + (255 - r) * t * 0.96);
          g = clampByte(g + (255 - g) * t * 0.96);
          b = clampByte(b + (255 - b) * t * 0.96);
        }
        break;
      }
      case 'text-clarity': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        let v = lum;
        if (v > 195) {
          v = 255;
        } else if (v < 120) {
          v = clampByte(v * 0.65);
        } else {
          v = clampByte(((v - 120) / 75) * 235);
        }
        r = g = b = v;
        break;
      }
      case 'sharpen-text': {
        const span = Math.max(35, stats.high - stats.low);
        r = clampByte(((r - stats.low) * 255) / span);
        g = clampByte(((g - stats.low) * 255) / span);
        b = clampByte(((b - stats.low) * 255) / span);
        const cf = 1.25;
        r = clampByte((r - 128) * cf + 128);
        g = clampByte((g - 128) * cf + 128);
        b = clampByte((b - 128) * cf + 128);
        break;
      }
      case 'color-correction': {
        const span = Math.max(40, stats.high - stats.low);
        r = clampByte(((r * wbGains.gr - stats.low) * 255) / span);
        g = clampByte(((g * wbGains.gg - stats.low) * 255) / span);
        b = clampByte(((b * wbGains.gb - stats.low) * 255) / span);
        break;
      }
      case 'doc-restoration': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const chroma = maxC - minC;
        if (lum > 196 && chroma < 40) {
          r = g = b = 255;
        } else if (chroma > 45 && lum < 220) {
          // Preserve stamps/signatures cleanly
          r = clampByte((r - lum) * 1.25 + lum * 0.94);
          g = clampByte((g - lum) * 1.25 + lum * 0.94);
          b = clampByte((b - lum) * 1.25 + lum * 0.94);
        } else {
          // Crisp dark ink
          const norm = clampByte(((lum - 30) * 255) / 180);
          r = g = b = norm > 180 ? 255 : clampByte(norm * 0.82);
        }
        break;
      }
      case 'magic-color': {
        const whiteTarget = Math.max(145, stats.high * 0.94);
        const blackTarget = Math.min(70, stats.low * 0.9);
        const span = Math.max(40, whiteTarget - blackTarget);
        r = clampByte(((r - blackTarget) * 255) / span);
        g = clampByte(((g - blackTarget) * 255) / span);
        b = clampByte(((b - blackTarget) * 255) / span);

        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        if (lum > 205) {
          r = clampByte(r + (255 - r) * 0.72);
          g = clampByte(g + (255 - g) * 0.72);
          b = clampByte(b + (255 - b) * 0.72);
        } else {
          r = clampByte((r - lum) * 1.28 + lum * 0.92);
          g = clampByte((g - lum) * 1.28 + lum * 0.92);
          b = clampByte((b - lum) * 1.28 + lum * 0.92);
        }
        break;
      }
      case 'document-clear': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const whiteRef = Math.max(150, stats.high * 0.92);
        const blackRef = Math.min(85, stats.low + 15);
        let norm = clampByte(((lum - blackRef) * 255) / Math.max(30, whiteRef - blackRef));
        norm = norm > 188 ? clampByte(norm + (255 - norm) * 0.85) : clampByte(norm * 0.86);
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const chroma = maxC - minC;
        if (chroma > 55 && lum < 210) {
          r = clampByte(norm * 0.35 + r * 0.65);
          g = clampByte(norm * 0.35 + g * 0.65);
          b = clampByte(norm * 0.35 + b * 0.65);
        } else {
          r = g = b = norm;
        }
        break;
      }
      case 'bw': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const v = lum >= clamp(otsuThresh, 85, 200) ? 255 : 0;
        r = g = b = v;
        break;
      }
      case 'grayscale': {
        const lum = clampByte(r * 0.299 + g * 0.587 + b * 0.114);
        r = g = b = lum;
        break;
      }
      case 'high-contrast': {
        const cf = 1.65;
        r = clampByte((r - 128) * cf + 128);
        g = clampByte((g - 128) * cf + 128);
        b = clampByte((b - 128) * cf + 128);
        break;
      }
      case 'ink-saver': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const whiteRef = Math.max(140, stats.high * 0.9);
        let v = clampByte((lum * 255) / whiteRef);
        v = v > 170 ? 255 : clampByte(v * 0.7 + 75);
        r = g = b = v;
        break;
      }
      case 'natural-color': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        r = clampByte((r - lum) * 1.12 + lum + 4);
        g = clampByte((g - lum) * 1.12 + lum + 2);
        b = clampByte((b - lum) * 1.08 + lum);
        break;
      }
      case 'photo-enhance': {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const boost = 1.2;
        r = clampByte(((r - 128) * 1.12 + 128 - lum) * boost + lum);
        g = clampByte(((g - 128) * 1.12 + 128 - lum) * boost + lum);
        b = clampByte(((b - 128) * 1.12 + 128 - lum) * boost + lum);
        break;
      }
      case 'original':
      default:
        break;
    }

    // 2. Manual Adjustments
    if (needsAdj) {
      if (adj.exposure !== 0) {
        r *= expMul;
        g *= expMul;
        b *= expMul;
      }
      if (adj.blackPoint !== 0 || adj.whitePoint !== 100) {
        r = (r - bp) * levelScale;
        g = (g - bp) * levelScale;
        b = (b - bp) * levelScale;
      }
      if (adj.brightness !== 0) {
        r += brightShift;
        g += brightShift;
        b += brightShift;
      }
      if (adj.contrast !== 0) {
        r = (r - 128) * contrastFactor + 128;
        g = (g - 128) * contrastFactor + 128;
        b = (b - 128) * contrastFactor + 128;
      }
      if (adj.highlights !== 0 || adj.shadows !== 0) {
        const lumNorm = clamp((r * 0.299 + g * 0.587 + b * 0.114) / 255, 0, 1);
        const hWeight = lumNorm * lumNorm;
        const sWeight = (1 - lumNorm) * (1 - lumNorm);
        const delta = hlShift * hWeight + shShift * sWeight;
        r += delta;
        g += delta;
        b += delta;
      }
      if (adj.temperature !== 0) {
        r += tempShift;
        b -= tempShift;
      }
      if (adj.saturation !== 0) {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        r = lum + (r - lum) * satMul;
        g = lum + (g - lum) * satMul;
        b = lum + (b - lum) * satMul;
      }

      // User Background Whiteness slider
      if (bgWhite > 0) {
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (lum >= whiteLiftThreshold && maxC - minC < 50) {
          const factor = clamp(((lum - whiteLiftThreshold) / Math.max(10, 255 - whiteLiftThreshold)) * 1.4, 0, 1);
          const pull = factor * (bgWhite / 100);
          r += (255 - r) * pull;
          g += (255 - g) * pull;
          b += (255 - b) * pull;
        }
      }

      let rc = clampByte(r);
      let gc = clampByte(g);
      let bc = clampByte(b);

      if (useGamma) {
        rc = gammaLut[rc];
        gc = gammaLut[gc];
        bc = gammaLut[bc];
      }

      data[i] = rc;
      data[i + 1] = gc;
      data[i + 2] = bc;
    } else {
      data[i] = clampByte(r);
      data[i + 1] = clampByte(g);
      data[i + 2] = clampByte(b);
    }
  }

  // 3. Optional Blur
  if (blurRadius > 0) {
    applyBoxBlurInPlace(data, width, height, blurRadius);
  }

  // 4. Sharpness (preset-boosted or slider-driven 3x3 unsharp mask)
  const autoSharpen =
    filter === 'sharpen-text'
      ? 0.72
      : filter === 'text-clarity'
        ? 0.5
        : filter === 'doc-restoration'
          ? 0.42
          : 0;
  const effectiveSharp = clamp(Math.max(adj.sharpness / 100, autoSharpen), 0, 1);
  if (effectiveSharp > 0.01 && width >= 3 && height >= 3) {
    applySharpenInPlace(data, width, height, effectiveSharp);
  }
}

/** 3x3 sharpening pass using blend amount in [0, 1]. */
export function applySharpenInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount: number,
): void {
  const k = clamp(amount, 0, 1) * 1.15;
  if (k <= 0.01) return;

  const src = new Uint8ClampedArray(data);
  const rowStride = width * 4;

  for (let y = 1; y < height - 1; y++) {
    const row = y * rowStride;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x * 4;
      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        const neighbors =
          src[idx - 4 + c] +
          src[idx + 4 + c] +
          src[idx - rowStride + c] +
          src[idx + rowStride + c];
        const laplacian = center * 4 - neighbors;
        data[idx + c] = clampByte(center + laplacian * k * 0.4);
      }
    }
  }
}

/** True when at least one Clean Document pass is enabled with non-zero strength. */
export function hasActiveClean(clean?: Partial<DocumentCleanOptions> | null): boolean {
  if (!clean) return false;
  if ((clean.strength ?? 0) <= 0) return false;
  return Boolean(clean.denoise || clean.reduceShadows || clean.whitenPaper || clean.textClarity);
}

/**
 * Non-destructive "Clean Document" pipeline: reduces visual noise, evens out
 * shadows, whitens paper, and sharpens text. When `preserveInk` is enabled,
 * colored handwriting, stamps, and signatures keep their hue and are deepened
 * instead of being thresholded away. Pure function — unit-testable in Node.
 */
export function applyDocumentCleanInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  clean: Partial<DocumentCleanOptions>,
): void {
  const strength = clamp(clean.strength ?? 60, 0, 100) / 100;
  if (strength <= 0.01 || width < 3 || height < 3) return;
  const preserveInk = clean.preserveInk ?? true;

  if (clean.denoise) {
    applyNoiseReductionInPlace(data, width, height, 0.55 * strength);
  }

  if (clean.reduceShadows) {
    removeBackgroundIlluminationInPlace(data, width, height, 0.9 * strength, preserveInk);
  }

  if (clean.whitenPaper || clean.textClarity) {
    const stats = computeLuminancePercentiles(data, 0.02, 0.96);
    const clarity = clean.textClarity ? strength : 0;
    const whiteStart = Math.min(200, Math.max(150, stats.high - 55 - strength * 14));
    const whiteChromaLimit = preserveInk ? 46 : 110;

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const chroma = maxC - minC;
      const coloredInk = chroma > 40 && lum < 220;

      if (
        clean.whitenPaper &&
        !(preserveInk && coloredInk) &&
        chroma < whiteChromaLimit &&
        lum > whiteStart
      ) {
        const t =
          clamp((lum - whiteStart) / Math.max(12, 255 - whiteStart), 0, 1) * strength * 0.95;
        r += (255 - r) * t;
        g += (255 - g) * t;
        b += (255 - b) * t;
      }

      if (clarity > 0) {
        if (preserveInk && coloredInk) {
          const boost = 1 + clarity * 0.4;
          r = clampByte(lum + (r - lum) * boost);
          g = clampByte(lum + (g - lum) * boost);
          b = clampByte(lum + (b - lum) * boost);
        } else {
          const norm = clamp(lum / 255, 0, 1);
          const curved =
            norm < 0.5
              ? 0.5 * Math.pow(norm * 2, 1 + clarity * 0.85)
              : 1 - 0.5 * Math.pow((1 - norm) * 2, 1 + clarity * 0.85);
          const target = curved * 255;
          const shift = target - lum;
          if (chroma > 24) {
            const saturationBoost = 1 + clarity * 0.15;
            r = clampByte(lum + (r - lum) * saturationBoost + shift);
            g = clampByte(lum + (g - lum) * saturationBoost + shift);
            b = clampByte(lum + (b - lum) * saturationBoost + shift);
          } else {
            r = g = b = clampByte(target);
          }
        }
      }

      data[i] = clampByte(r);
      data[i + 1] = clampByte(g);
      data[i + 2] = clampByte(b);
    }

    if (clarity > 0.01) {
      applySharpenInPlace(data, width, height, clarity * 0.45);
    }
  }
}
