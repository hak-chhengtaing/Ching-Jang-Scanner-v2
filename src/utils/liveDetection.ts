import type { CropQuad, Point2D } from '../types/scanner';
import { clamp } from './geometry';

export type CameraGuidance = 'position' | 'closer' | 'steady' | 'detected' | 'ready';

export interface DetectionSample {
  detected: boolean;
  quad: CropQuad;
  confidence: number;
}

export interface DetectionTracker {
  quad: CropQuad | null;
  confidence: number;
  /** Timestamp when the current quad became stable. */
  stableSince: number | null;
  lastSampleAt: number | null;
  lastMoveAt: number;
  /** Smoothed corner movement speed in normalized screen-units per second. */
  moveSpeed: number;
  missStreak: number;
}

export interface DetectionState {
  quad: CropQuad | null;
  confidence: number;
  area: number;
  stableMs: number;
  guidance: CameraGuidance;
  /** 0..1 progress toward the stable hold required for auto capture. */
  readyProgress: number;
  autoCaptureReady: boolean;
}

export const EMPTY_DETECTION_STATE: DetectionState = {
  quad: null,
  confidence: 0,
  area: 0,
  stableMs: 0,
  guidance: 'position',
  readyProgress: 0,
  autoCaptureReady: false,
};

export const DETECTION_TIMING = {
  smoothAlpha: 0.42,
  snapDelta: 0.22,
  missLimit: 3,
  stableJitter: 0.02,
  confirmStableMs: 260,
  readyStableMs: 850,
  readyConfidence: 0.5,
  minDocumentArea: 0.16,
  movingSpeed: 0.55,
  movingCooldownMs: 180,
} as const;

export function createTracker(): DetectionTracker {
  return {
    quad: null,
    confidence: 0,
    stableSince: null,
    lastSampleAt: null,
    lastMoveAt: 0,
    moveSpeed: 0,
    missStreak: 0,
  };
}

const cloneQuad = (quad: CropQuad): CropQuad =>
  quad.map((p) => ({ x: p.x, y: p.y })) as CropQuad;

const lerpQuad = (from: CropQuad, to: CropQuad, alpha: number): CropQuad =>
  from.map((p, i) => ({
    x: p.x + (to[i].x - p.x) * alpha,
    y: p.y + (to[i].y - p.y) * alpha,
  })) as CropQuad;

/** Shoelace area of a normalized polygon (0..1 frame). */
export function quadArea(quad: CropQuad): number {
  let area = 0;
  for (let i = 0; i < quad.length; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % quad.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

/** Largest Euclidean distance between matching corners of two quads. */
export function quadMaxCornerDelta(a: CropQuad, b: CropQuad): number {
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
    if (d > max) max = d;
  }
  return max;
}

/**
 * Feed a raw detection sample into the tracker. Returns the smoothed state used
 * for the live outline. Short detection dropouts are bridged (hysteresis) so the
 * outline does not flicker, while genuine loss of the document clears it.
 */
export function updateDetectionTracker(
  prev: DetectionTracker,
  sample: DetectionSample,
  now: number,
): DetectionTracker {
  const valid = sample.detected && Number.isFinite(sample.confidence);

  if (!valid) {
    const missStreak = prev.missStreak + 1;
    if (missStreak >= DETECTION_TIMING.missLimit || !prev.quad) {
      return {
        ...prev,
        quad: null,
        confidence: 0,
        stableSince: null,
        missStreak,
        lastSampleAt: now,
        moveSpeed: 0,
      };
    }
    return { ...prev, missStreak, lastSampleAt: now };
  }

  const prevQuad = prev.quad;
  const dt = prev.lastSampleAt != null ? Math.max(16, now - prev.lastSampleAt) : 16;

  let nextQuad: CropQuad;
  if (!prevQuad) {
    nextQuad = cloneQuad(sample.quad);
  } else {
    const delta = quadMaxCornerDelta(prevQuad, sample.quad);
    nextQuad = delta > DETECTION_TIMING.snapDelta
      ? cloneQuad(sample.quad)
      : lerpQuad(prevQuad, sample.quad, DETECTION_TIMING.smoothAlpha);
  }

  const deltaFromPrev = prevQuad ? quadMaxCornerDelta(prevQuad, nextQuad) : Infinity;
  let stableSince = prev.stableSince;
  let lastMoveAt = prev.lastMoveAt;

  if (prevQuad && deltaFromPrev <= DETECTION_TIMING.stableJitter) {
    if (stableSince == null) stableSince = now;
  } else {
    stableSince = now;
    lastMoveAt = now;
  }

  const instantSpeed = prevQuad ? (deltaFromPrev / dt) * 1000 : 0;
  const moveSpeed = prevQuad ? prev.moveSpeed * 0.6 + instantSpeed * 0.4 : 0;
  const confidence = prev.confidence > 0
    ? prev.confidence * 0.55 + sample.confidence * 0.45
    : sample.confidence;

  return {
    quad: nextQuad,
    confidence: clamp(confidence, 0, 1),
    stableSince: stableSince ?? now,
    lastSampleAt: now,
    lastMoveAt,
    moveSpeed,
    missStreak: 0,
  };
}

/** Derive the user-facing guidance state from a smoothed tracker. */
export function classifyDetection(tracker: DetectionTracker, now: number): DetectionState {
  if (!tracker.quad) return { ...EMPTY_DETECTION_STATE };

  const area = quadArea(tracker.quad);
  const stableMs = tracker.stableSince != null ? Math.max(0, now - tracker.stableSince) : 0;
  const moving =
    tracker.moveSpeed > DETECTION_TIMING.movingSpeed ||
    (tracker.lastSampleAt != null && now - tracker.lastMoveAt < DETECTION_TIMING.movingCooldownMs);

  let guidance: CameraGuidance;
  if (area < DETECTION_TIMING.minDocumentArea) {
    guidance = 'closer';
  } else if (moving || tracker.confidence < DETECTION_TIMING.readyConfidence) {
    guidance = 'steady';
  } else if (stableMs >= DETECTION_TIMING.readyStableMs) {
    guidance = 'ready';
  } else if (stableMs >= DETECTION_TIMING.confirmStableMs) {
    guidance = 'detected';
  } else {
    guidance = 'steady';
  }

  return {
    quad: tracker.quad,
    confidence: tracker.confidence,
    area,
    stableMs,
    guidance,
    readyProgress: clamp(stableMs / DETECTION_TIMING.readyStableMs, 0, 1),
    autoCaptureReady: guidance === 'ready',
  };
}

/** Cheap average luminance (0..255) sampled from an RGBA frame. */
export function computeFrameLuminance(rgba: Uint8ClampedArray | Uint8Array, pixelStep = 24): number {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return 128;
  const step = Math.max(1, Math.floor(pixelStep));
  let sum = 0;
  let count = 0;
  for (let p = 0; p < pixels; p += step) {
    const i = p * 4;
    sum += rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
    count += 1;
  }
  return count > 0 ? sum / count : 128;
}

/**
 * Map a detection quad (normalized to the video frame) into the pixel space of
 * a preview rendered with `object-fit: cover`. Corners can extend beyond the
 * box, so callers should clip the overlay to the preview bounds.
 */
export function mapQuadToObjectCover(
  quad: CropQuad,
  frameW: number,
  frameH: number,
  boxW: number,
  boxH: number,
  mirrorX = false,
): [Point2D, Point2D, Point2D, Point2D] | null {
  if (frameW <= 0 || frameH <= 0 || boxW <= 0 || boxH <= 0) return null;
  const scale = Math.max(boxW / frameW, boxH / frameH);
  const drawnW = frameW * scale;
  const drawnH = frameH * scale;
  const offsetX = (boxW - drawnW) / 2;
  const offsetY = (boxH - drawnH) / 2;
  const mapPoint = (p: Point2D): Point2D => ({
    x: offsetX + (mirrorX ? 1 - p.x : p.x) * drawnW,
    y: offsetY + p.y * drawnH,
  });
  return [mapPoint(quad[0]), mapPoint(quad[1]), mapPoint(quad[2]), mapPoint(quad[3])];
}

/** Size of a frame scaled to fit inside a box while preserving aspect ratio. */
export function fitContainRect(
  frameW: number,
  frameH: number,
  boxW: number,
  boxH: number,
): { width: number; height: number } {
  if (frameW <= 0 || frameH <= 0 || boxW <= 0 || boxH <= 0) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(boxW / frameW, boxH / frameH);
  return {
    width: Math.max(1, Math.round(frameW * scale)),
    height: Math.max(1, Math.round(frameH * scale)),
  };
}
