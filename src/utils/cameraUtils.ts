import type { FilterPreset, PageEditState } from '../types/scanner';
import {
  estimateDataUrlBytes,
  fitDimensionsToCanvasLimits,
  loadImage,
  makeThumbnailFromCanvas,
  renderEditedPageToCanvas,
} from './canvasEngine';

/** Filters wired into the camera experience (all are fully implemented in imageFilters). */
export const CAMERA_FILTERS: readonly FilterPreset[] = [
  'original',
  'magic-color',
  'document-clear',
  'bw',
  'grayscale',
];

/** Filter list offered on the Review Scan → Filters panel. */
export const REVIEW_FILTERS: readonly FilterPreset[] = [
  'original',
  'magic-color',
  'document-clear',
  'bw',
  'grayscale',
  'ink-saver',
];

/** One-tap presets offered on the Review Scan → Enhance panel. */
export const REVIEW_ENHANCE_PRESETS: readonly FilterPreset[] = [
  'original',
  'auto-enhance',
  'magic-color',
  'document-clear',
  'doc-restoration',
  'remove-shadows',
  'whiten-paper',
  'text-clarity',
  'sharpen-text',
  'color-correction',
];

export interface CapturedFrame {
  dataUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  mime: string;
  bytes: number;
}

const THUMB_MAX_EDGE = 320;
const PHOTO_CAPTURE_TIMEOUT_MS = 3500;
const PHOTO_CAPS_TIMEOUT_MS = 1500;

interface ImageCaptureInstance {
  getPhotoCapabilities?: () => Promise<{
    imageWidth?: { max?: number };
    imageHeight?: { max?: number };
  }>;
  takePhoto?: (settings?: { imageWidth?: number; imageHeight?: number }) => Promise<Blob>;
}

type ImageCaptureCtor = new (track: MediaStreamTrack) => ImageCaptureInstance;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Camera capture timed out')), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function makeThumbnailFromImage(img: HTMLImageElement): string {
  const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.74);
}

async function canvasToCapturedFrame(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number,
): Promise<CapturedFrame> {
  const thumbUrl = makeThumbnailFromCanvas(canvas);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Camera frame encoding failed'))),
      mime,
      quality,
    );
  });
  const dataUrl = await blobToDataUrl(blob);
  return {
    dataUrl,
    thumbUrl,
    width: canvas.width,
    height: canvas.height,
    mime: blob.type || mime,
    bytes: blob.size,
  };
}

/**
 * Best-effort native still photo capture (ImageCapture.takePhoto). On phones this
 * can return the full sensor photo resolution, which is higher and sharper than
 * the live preview stream. Falls back to null when the browser/device does not
 * support it so the caller can grab the native video frame instead.
 */
async function tryNativePhotoCapture(
  video: HTMLVideoElement,
  maxEdge: number,
): Promise<CapturedFrame | null> {
  const stream = video.srcObject;
  if (!stream || typeof MediaStream === 'undefined' || !(stream instanceof MediaStream)) return null;
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState !== 'live') return null;
  const Ctor = (window as unknown as { ImageCapture?: ImageCaptureCtor }).ImageCapture;
  if (typeof Ctor !== 'function') return null;

  let blob: Blob | null = null;
  try {
    const capture = new Ctor(track);
    if (typeof capture.takePhoto !== 'function') return null;
    let settings: { imageWidth?: number; imageHeight?: number } | undefined;
    if (typeof capture.getPhotoCapabilities === 'function') {
      const caps = await withTimeout(capture.getPhotoCapabilities(), PHOTO_CAPS_TIMEOUT_MS).catch(
        () => null,
      );
      const w = Number(caps?.imageWidth?.max);
      const h = Number(caps?.imageHeight?.max);
      if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
        settings = { imageWidth: Math.round(w), imageHeight: Math.round(h) };
      }
    }
    blob = await withTimeout(capture.takePhoto(settings), PHOTO_CAPTURE_TIMEOUT_MS);
  } catch {
    blob = null;
  }
  if (!blob || blob.size === 0 || !blob.type.startsWith('image/')) return null;

  try {
    const dataUrl = await blobToDataUrl(blob);
    const img = await loadImage(dataUrl);
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const limit = fitDimensionsToCanvasLimits(width, height, maxEdge);

    // The native photo already fits canvas limits — keep its exact original bytes.
    if (limit.width === width && limit.height === height) {
      return {
        dataUrl,
        thumbUrl: makeThumbnailFromImage(img),
        width,
        height,
        mime: blob.type || 'image/jpeg',
        bytes: blob.size,
      };
    }

    // Extremely large sensors (e.g. 48MP) exceed browser canvas limits — downscale
    // once to the largest safely processable size instead of crashing.
    const canvas = document.createElement('canvas');
    canvas.width = limit.width;
    canvas.height = limit.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, limit.width, limit.height);
    try {
      return await canvasToCapturedFrame(canvas, 'image/jpeg', 0.95);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } catch {
    return null;
  }
}

/**
 * Capture the highest-quality frame this browser/device can provide.
 * Tries native full-sensor photo capture first, then falls back to a canvas
 * snapshot at the live video's native resolution with minimal JPEG compression.
 * Passing maxEdge > 0 optionally caps the long edge; 0 preserves native resolution
 * (browser canvas limits still apply for safety).
 */
export async function captureHighQualityFrame(
  video: HTMLVideoElement,
  options: { maxEdge?: number } = {},
): Promise<CapturedFrame | null> {
  const maxEdge = options.maxEdge ?? 0;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const native = await tryNativePhotoCapture(video, maxEdge);
  if (native) return native;

  const limit = fitDimensionsToCanvasLimits(vw, vh, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = limit.width;
  canvas.height = limit.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, limit.width, limit.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, 0, 0, limit.width, limit.height);
  try {
    return await canvasToCapturedFrame(canvas, 'image/jpeg', 0.96);
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Synchronous fallback that snapshots the current video frame at native resolution.
 * Defaults to full resolution and high JPEG quality (0.96) to preserve text detail.
 */
export function captureVideoFrame(video: HTMLVideoElement, maxEdge = 0): CapturedFrame | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const limit = fitDimensionsToCanvasLimits(vw, vh, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = limit.width;
  canvas.height = limit.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, limit.width, limit.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, 0, 0, limit.width, limit.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
  const thumbUrl = makeThumbnailFromCanvas(canvas);
  const frame: CapturedFrame = {
    dataUrl,
    thumbUrl,
    width: limit.width,
    height: limit.height,
    mime: 'image/jpeg',
    bytes: estimateDataUrlBytes(dataUrl),
  };
  canvas.width = 0;
  canvas.height = 0;
  return frame;
}

/** Lightweight still used to generate live filter thumbnails in the camera UI. */
export function captureStillDataUrl(video: HTMLVideoElement, maxEdge = 720): string | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const limit = fitDimensionsToCanvasLimits(vw, vh, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = limit.width;
  canvas.height = limit.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, limit.width, limit.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** Render a small preview of a filter applied to a page edit state. */
export async function buildFilterThumbnail(
  sourceDataUrl: string,
  edits: PageEditState,
  maxEdge = 168,
): Promise<string> {
  const canvas = await renderEditedPageToCanvas(sourceDataUrl, edits, {
    maxEdge,
    includeAnnotations: false,
    applyCrop: edits.cropApplied,
  });
  const thumb = makeThumbnailFromCanvas(canvas);
  canvas.width = 0;
  canvas.height = 0;
  return thumb;
}
