import {
  type AnnotationItem,
  type CropQuad,
  DEFAULT_EDIT_STATE,
  type EdgeDetectionResult,
  type PageEditState,
  type Point2D,
} from '../types/scanner';
import {
  clamp,
  computeHomography,
  computeWarpedDimensions,
  isFullQuad,
  orderQuadCorners,
} from './geometry';
import { detectDocumentEdgesFromRgba } from './edgeDetection';
import {
  applyDocumentCleanInPlace,
  applyFiltersAndAdjustments,
  hasActiveClean,
} from './imageFilters';

const THUMB_MAX_DIMENSION = 320;

/** Conservative browser canvas limits that avoid crashes on iOS Safari and older devices. */
export const MAX_CANVAS_EDGE = 8192;
export const MAX_CANVAS_AREA = 16_000_000;

/**
 * Clamp dimensions to an optional long-edge cap and safe browser canvas limits.
 * maxEdge <= 0 means "preserve native resolution" (limits still apply).
 */
export function fitDimensionsToCanvasLimits(
  width: number,
  height: number,
  maxEdge = 0,
): { width: number; height: number; scale: number } {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  let scale = 1;
  const maxDim = Math.max(safeW, safeH);
  if (maxEdge > 0 && maxDim > maxEdge) {
    scale = Math.min(scale, maxEdge / maxDim);
  }
  if (maxDim * scale > MAX_CANVAS_EDGE) {
    scale = Math.min(scale, MAX_CANVAS_EDGE / maxDim);
  }
  const area = safeW * safeH;
  if (area * scale * scale > MAX_CANVAS_AREA) {
    scale = Math.min(scale, Math.sqrt(MAX_CANVAS_AREA / area));
  }
  scale = Math.min(scale, 1);
  let outW = Math.max(1, Math.round(safeW * scale));
  let outH = Math.max(1, Math.round(safeH * scale));
  if (outW * outH > MAX_CANVAS_AREA) {
    const shrink = Math.sqrt(MAX_CANVAS_AREA / (outW * outH)) * 0.999;
    outW = Math.max(1, Math.floor(outW * shrink));
    outH = Math.max(1, Math.floor(outH * shrink));
  }
  return { width: outW, height: outH, scale };
}

/** Estimate final pixel dimensions of a page after its crop and rotation. */
export function computeEditedDimensions(
  originalWidth: number,
  originalHeight: number,
  edits: PageEditState,
): { width: number; height: number } {
  let width = Math.max(1, originalWidth);
  let height = Math.max(1, originalHeight);
  if (edits.cropApplied && !isFullQuad(edits.cropQuad)) {
    const dims = computeWarpedDimensions(orderQuadCorners(edits.cropQuad), width, height);
    width = dims.width;
    height = dims.height;
  }
  const rotation = ((edits.rotation % 360) + 360) % 360;
  if (rotation === 90 || rotation === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Load an image element from a data URL or object URL. */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

/** Read a File into a dataURL preserving PNG/WebP transparency and original resolution whenever browser canvas limits allow. */
export async function processUploadedImageFile(
  file: File,
  options: { maxDimension?: number } = {},
): Promise<{
  originalDataUrl: string;
  thumbnailDataUrl: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  mime: string;
  bytes: number;
  wasResized: boolean;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const originalWidth = img.naturalWidth;
    const originalHeight = img.naturalHeight;

    const maxEdgeCap = options.maxDimension && options.maxDimension > 0 ? options.maxDimension : 0;
    const fit = fitDimensionsToCanvasLimits(originalWidth, originalHeight, maxEdgeCap);
    const width = fit.width;
    const height = fit.height;
    const wasResized = width < originalWidth || height < originalHeight;

    const lowerType = (file.type || '').toLowerCase();
    const lowerName = (file.name || '').toLowerCase();
    const isPng = lowerType === 'image/png' || lowerName.endsWith('.png');
    const isWebp = lowerType === 'image/webp' || lowerName.endsWith('.webp');
    const isTransparentCapable = isPng || isWebp;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      if (isTransparentCapable) {
        ctx.clearRect(0, 0, width, height);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);

      const thumbnailDataUrl = makeThumbnailFromCanvas(canvas);
      let mime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
      let originalDataUrl: string;

      if (!wasResized && (isPng || isWebp || lowerType === 'image/jpeg' || lowerType === 'image/jpg')) {
        originalDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Failed to read image file'));
          reader.readAsDataURL(file);
        });
        mime = file.type || mime;
      } else if (isWebp) {
        const probe = canvas.toDataURL('image/webp', 0.96);
        if (probe.startsWith('data:image/webp')) {
          originalDataUrl = probe;
          mime = 'image/webp';
        } else {
          originalDataUrl = canvas.toDataURL('image/png');
          mime = 'image/png';
        }
      } else if (isPng) {
        originalDataUrl = canvas.toDataURL('image/png');
        mime = 'image/png';
      } else {
        originalDataUrl = canvas.toDataURL('image/jpeg', 0.94);
        mime = 'image/jpeg';
      }

      return {
        originalDataUrl,
        thumbnailDataUrl,
        width,
        height,
        originalWidth,
        originalHeight,
        mime,
        bytes: estimateDataUrlBytes(originalDataUrl),
        wasResized,
      };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Create a lightweight thumbnail dataURL from an existing canvas. */
export function makeThumbnailFromCanvas(srcCanvas: HTMLCanvasElement): string {
  const scale = Math.min(1, THUMB_MAX_DIMENSION / Math.max(srcCanvas.width, srcCanvas.height));
  const tw = Math.max(1, Math.round(srcCanvas.width * scale));
  const th = Math.max(1, Math.round(srcCanvas.height * scale));
  const tc = document.createElement('canvas');
  tc.width = tw;
  tc.height = th;
  const tctx = tc.getContext('2d');
  if (!tctx) return srcCanvas.toDataURL('image/jpeg', 0.7);
  tctx.fillStyle = '#ffffff';
  tctx.fillRect(0, 0, tw, th);
  tctx.drawImage(srcCanvas, 0, 0, tw, th);
  return tc.toDataURL('image/jpeg', 0.74);
}

/**
 * Multi-channel pure-TS computer vision document edge detector.
 * Delegates to `detectDocumentEdgesFromRgba` so the exact same algorithm is
 * unit-tested in Node.js across straight, tilted, perspective, shadowed, and
 * dark/gray/light background test cases.
 */
export async function detectDocumentEdges(imageDataUrl: string): Promise<EdgeDetectionResult> {
  const fallbackQuad: CropQuad = [
    { x: 0.05, y: 0.05 },
    { x: 0.95, y: 0.05 },
    { x: 0.95, y: 0.95 },
    { x: 0.05, y: 0.95 },
  ];

  const img = await loadImage(imageDataUrl);
  const workMax = 360;
  const scale = Math.min(1, workMax / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(48, Math.round(img.naturalWidth * scale));
  const h = Math.max(48, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      quad: fallbackQuad,
      detected: false,
      status: 'not-detected',
      confidence: 0,
      suggestedAngleDeg: 0,
      candidateCount: 0,
    };
  }

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  return detectDocumentEdgesFromRgba(data, w, h, img.naturalWidth, img.naturalHeight);
}

/**
 * Warp a perspective quad from source canvas into a flat rectangular canvas
 * using exact inverse homography + bilinear interpolation.
 */
export function warpPerspectiveCanvas(
  srcCanvas: HTMLCanvasElement,
  quad: CropQuad,
  maxOutputEdge = 1800,
  bgColor = '#ffffff',
): HTMLCanvasElement {
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const ordered = orderQuadCorners(quad);

  const dims = computeWarpedDimensions(ordered, sw, sh);
  const limit = fitDimensionsToCanvasLimits(dims.width, dims.height, maxOutputEdge);
  const dw = Math.max(32, limit.width);
  const dh = Math.max(32, limit.height);

  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dw;
  dstCanvas.height = dh;
  const dstCtx = dstCanvas.getContext('2d');
  if (!srcCtx || !dstCtx) return srcCanvas;

  if (isFullQuad(ordered)) {
    if (bgColor === 'transparent') {
      dstCtx.clearRect(0, 0, dw, dh);
    } else {
      dstCtx.fillStyle = bgColor;
      dstCtx.fillRect(0, 0, dw, dh);
    }
    dstCtx.drawImage(srcCanvas, 0, 0, dw, dh);
    return dstCanvas;
  }

  const srcPts: [Point2D, Point2D, Point2D, Point2D] = [
    { x: ordered[0].x * sw, y: ordered[0].y * sh },
    { x: ordered[1].x * sw, y: ordered[1].y * sh },
    { x: ordered[2].x * sw, y: ordered[2].y * sh },
    { x: ordered[3].x * sw, y: ordered[3].y * sh },
  ];

  const dstPts: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: dw - 1, y: 0 },
    { x: dw - 1, y: dh - 1 },
    { x: 0, y: dh - 1 },
  ];

  const Hinv = computeHomography(dstPts, srcPts);
  if (!Hinv) {
    dstCtx.drawImage(srcCanvas, 0, 0, dw, dh);
    return dstCanvas;
  }

  const srcImgData = srcCtx.getImageData(0, 0, sw, sh);
  const sData = srcImgData.data;
  const dstImgData = dstCtx.createImageData(dw, dh);
  const dData = dstImgData.data;

  const h0 = Hinv[0], h1 = Hinv[1], h2 = Hinv[2];
  const h3 = Hinv[3], h4 = Hinv[4], h5 = Hinv[5];
  const h6 = Hinv[6], h7 = Hinv[7], h8 = Hinv[8];
  const maxX = sw - 1;
  const maxY = sh - 1;

  const cleanHex = (bgColor || '#ffffff').replace('#', '');
  const bgR = cleanHex.length === 6 ? parseInt(cleanHex.slice(0, 2), 16) : 255;
  const bgG = cleanHex.length === 6 ? parseInt(cleanHex.slice(2, 4), 16) : 255;
  const bgB = cleanHex.length === 6 ? parseInt(cleanHex.slice(4, 6), 16) : 255;

  for (let y = 0; y < dh; y++) {
    const rowOff = y * dw * 4;
    const h1y = h1 * y + h2;
    const h4y = h4 * y + h5;
    const h7y = h7 * y + h8;

    for (let x = 0; x < dw; x++) {
      const denom = h6 * x + h7y;
      if (Math.abs(denom) < 1e-8) continue;
      const invD = 1 / denom;
      const u = (h0 * x + h1y) * invD;
      const v = (h3 * x + h4y) * invD;

      const dIdx = rowOff + x * 4;
      if (u < 0 || v < 0 || u > maxX || v > maxY) {
        dData[dIdx] = bgR;
        dData[dIdx + 1] = bgG;
        dData[dIdx + 2] = bgB;
        dData[dIdx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;
      const fx = u - x0;
      const fy = v - y0;
      const fx1 = 1 - fx;
      const fy1 = 1 - fy;

      const w00 = fx1 * fy1;
      const w10 = fx * fy1;
      const w01 = fx1 * fy;
      const w11 = fx * fy;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;

      dData[dIdx] = sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11;
      dData[dIdx + 1] =
        sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11;
      dData[dIdx + 2] =
        sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11;
      dData[dIdx + 3] = 255;
    }
  }

  dstCtx.putImageData(dstImgData, 0, 0);
  return dstCanvas;
}

/** Rotate, flip, and/or straighten a canvas onto the chosen background color. */
export function rotateCanvas(
  srcCanvas: HTMLCanvasElement,
  rotationDeg: number,
  straightenDeg = 0,
  flipH = false,
  flipV = false,
  bgColor = '#ffffff',
): HTMLCanvasElement {
  const normRot = ((rotationDeg % 360) + 360) % 360;
  if (normRot === 0 && Math.abs(straightenDeg) < 0.05 && !flipH && !flipV) {
    return srcCanvas;
  }

  const swap = normRot === 90 || normRot === 270;
  const baseW = swap ? srcCanvas.height : srcCanvas.width;
  const baseH = swap ? srcCanvas.width : srcCanvas.height;

  const out = document.createElement('canvas');
  out.width = baseW;
  out.height = baseH;
  const ctx = out.getContext('2d');
  if (!ctx) return srcCanvas;

  if (bgColor === 'transparent') {
    ctx.clearRect(0, 0, baseW, baseH);
  } else {
    ctx.fillStyle = bgColor || '#ffffff';
    ctx.fillRect(0, 0, baseW, baseH);
  }

  ctx.save();
  ctx.translate(baseW / 2, baseH / 2);
  ctx.rotate(((normRot + straightenDeg) * Math.PI) / 180);
  if (flipH || flipV) {
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  }

  if (Math.abs(straightenDeg) > 0.05) {
    const rad = Math.abs((straightenDeg * Math.PI) / 180);
    const zoom = 1 + Math.sin(rad) * 0.45;
    ctx.scale(zoom, zoom);
  }

  ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
  ctx.restore();

  return out;
}

/** Render annotations (pen, highlighter, rect, text, signature, watermark) onto a canvas context. */
export async function drawAnnotationsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  annotations: AnnotationItem[],
): Promise<void> {
  if (!annotations || annotations.length === 0) return;

  for (const item of annotations) {
    ctx.save();
    ctx.globalAlpha = item.opacity ?? 1;

    if ((item.type === 'pen' || item.type === 'highlighter') && item.points && item.points.length > 0) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(1.5, item.strokeWidth * (Math.max(width, height) / 900));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (item.type === 'highlighter') {
        ctx.globalCompositeOperation = 'multiply';
      }
      ctx.beginPath();
      const first = item.points[0];
      ctx.moveTo(first.x * width, first.y * height);
      for (let i = 1; i < item.points.length; i++) {
        const pt = item.points[i];
        ctx.lineTo(pt.x * width, pt.y * height);
      }
      if (item.points.length === 1) {
        ctx.lineTo(first.x * width + 0.5, first.y * height + 0.5);
      }
      ctx.stroke();
    } else if (item.type === 'rect') {
      const rx = (item.x ?? 0.2) * width;
      const ry = (item.y ?? 0.2) * height;
      const rw = (item.width ?? 0.25) * width;
      const rh = (item.height ?? 0.12) * height;
      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(2, item.strokeWidth * (Math.max(width, height) / 900));
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (item.type === 'text' && item.text) {
      const tx = (item.x ?? 0.1) * width;
      const ty = (item.y ?? 0.1) * height;
      const fontSize = Math.max(14, Math.round(((item.fontSize ?? 28) / 1000) * height));
      ctx.fillStyle = item.color;
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", "Noto Sans Khmer", sans-serif`;
      ctx.textBaseline = 'top';
      const lines = item.text.split('\n');
      lines.forEach((line, idx) => {
        ctx.fillText(line, tx, ty + idx * fontSize * 1.3);
      });
    } else if (item.type === 'watermark' && item.text) {
      const fontSize = Math.max(24, Math.round(((item.fontSize ?? 64) / 1000) * Math.max(width, height)));
      ctx.translate(width / 2, height / 2);
      ctx.rotate(((item.rotation ?? -32) * Math.PI) / 180);
      ctx.fillStyle = item.color;
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", "Noto Sans Khmer", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.text, 0, 0);
    } else if (item.type === 'signature' && item.dataUrl) {
      try {
        const sigImg = await loadImage(item.dataUrl);
        const sw = (item.width ?? 0.26) * width;
        const aspect = sigImg.naturalHeight / Math.max(1, sigImg.naturalWidth);
        const sh = item.height ? item.height * height : sw * aspect;
        const sx = (item.x ?? 0.5 - (item.width ?? 0.26) / 2) * width;
        const sy = (item.y ?? 0.72) * height;
        ctx.drawImage(sigImg, sx, sy, sw, sh);
      } catch {
        // Ignore broken signature asset
      }
    }

    ctx.restore();
  }
}

/**
 * Full rendering pipeline for a scanned page:
 * Original -> (Optional Crop/Perspective Warp) -> Rotation/Flip/Straighten
 * -> Clean Document -> Filters & Adjustments -> Annotations.
 *
 * `maxEdge` defaults to a fast preview size; pass 0 to render at the original
 * resolution (browser canvas limits still apply for safety).
 */
export async function renderEditedPageToCanvas(
  originalDataUrl: string,
  edits: PageEditState = DEFAULT_EDIT_STATE,
  options: {
    maxEdge?: number;
    includeAnnotations?: boolean;
    applyCrop?: boolean;
  } = {},
): Promise<HTMLCanvasElement> {
  const maxEdge = options.maxEdge ?? 1600;
  const includeAnnotations = options.includeAnnotations ?? true;
  const applyCrop = options.applyCrop ?? edits.cropApplied;
  const bgColor = edits.backgroundColor ?? '#ffffff';

  const img = await loadImage(originalDataUrl);
  const srcDims = fitDimensionsToCanvasLimits(img.naturalWidth, img.naturalHeight, maxEdge);
  const sw = srcDims.width;
  const sh = srcDims.height;

  let workCanvas = document.createElement('canvas');
  workCanvas.width = sw;
  workCanvas.height = sh;
  const sctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) throw new Error('Canvas context unavailable');
  if (bgColor === 'transparent') {
    sctx.clearRect(0, 0, sw, sh);
  } else {
    sctx.fillStyle = bgColor;
    sctx.fillRect(0, 0, sw, sh);
  }
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(img, 0, 0, sw, sh);

  if (applyCrop && !isFullQuad(edits.cropQuad)) {
    const warped = warpPerspectiveCanvas(workCanvas, edits.cropQuad, maxEdge, bgColor);
    workCanvas.width = 0;
    workCanvas.height = 0;
    workCanvas = warped;
  }

  workCanvas = rotateCanvas(
    workCanvas,
    edits.rotation,
    edits.straighten,
    Boolean(edits.flipH),
    Boolean(edits.flipV),
    bgColor,
  );

  const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (wctx) {
    const imgData = wctx.getImageData(0, 0, workCanvas.width, workCanvas.height);
    if (hasActiveClean(edits.clean)) {
      applyDocumentCleanInPlace(imgData.data, workCanvas.width, workCanvas.height, edits.clean ?? {});
    }
    applyFiltersAndAdjustments(
      imgData.data,
      workCanvas.width,
      workCanvas.height,
      edits.filter,
      edits.adjustments,
    );
    wctx.putImageData(imgData, 0, 0);

    if (includeAnnotations && edits.annotations.length > 0) {
      await drawAnnotationsOnCanvas(wctx, workCanvas.width, workCanvas.height, edits.annotations);
    }
  }

  return workCanvas;
}

/** Generate a fresh thumbnail data URL for a page reflecting its current edits. */
export async function generateEditedThumbnail(
  originalDataUrl: string,
  edits: PageEditState,
): Promise<string> {
  const canvas = await renderEditedPageToCanvas(originalDataUrl, edits, {
    maxEdge: 420,
    includeAnnotations: true,
    applyCrop: edits.cropApplied,
  });
  return makeThumbnailFromCanvas(canvas);
}

/** Convert a canvas element to a JPEG or PNG data URL. */
export function canvasToDataUrl(
  canvas: HTMLCanvasElement,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  quality = 0.85,
): string {
  return canvas.toDataURL(mimeType, quality);
}

/** Trigger a local file download without popups, keeping Object URLs alive longer for large mobile files. */
export function triggerDownload(
  blob: Blob,
  filename: string,
  revokeAfterMs?: number,
): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  const ttl = revokeAfterMs ?? (blob.size >= 2 * 1024 * 1024 ? 60_000 : 30_000);
  window.setTimeout(() => URL.revokeObjectURL(url), ttl);
}

/** Estimate byte size of a base64 data URL. */
export function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - idx - 1;
  return Math.round((base64Len * 3) / 4);
}
