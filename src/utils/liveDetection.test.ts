import test from 'node:test';
import assert from 'node:assert/strict';
import type { CropQuad } from '../types/scanner';
import {
  DETECTION_TIMING,
  classifyDetection,
  computeFrameLuminance,
  createTracker,
  fitContainRect,
  mapQuadToObjectCover,
  quadArea,
  quadMaxCornerDelta,
  updateDetectionTracker,
} from './liveDetection';

const QUAD: CropQuad = [
  { x: 0.15, y: 0.12 },
  { x: 0.85, y: 0.14 },
  { x: 0.84, y: 0.88 },
  { x: 0.16, y: 0.86 },
];

const SMALL_QUAD: CropQuad = [
  { x: 0.45, y: 0.45 },
  { x: 0.6, y: 0.45 },
  { x: 0.6, y: 0.58 },
  { x: 0.45, y: 0.58 },
];

const jitter = (quad: CropQuad, amount: number): CropQuad =>
  quad.map((p, i) => ({
    x: p.x + (i % 2 === 0 ? amount : -amount),
    y: p.y + (i < 2 ? amount : -amount),
  })) as CropQuad;

test('quadArea measures normalized polygon area', () => {
  const half: CropQuad = [
    { x: 0.25, y: 0.25 },
    { x: 0.75, y: 0.25 },
    { x: 0.75, y: 0.75 },
    { x: 0.25, y: 0.75 },
  ];
  assert.ok(Math.abs(quadArea(half) - 0.25) < 1e-6);
  assert.ok(quadArea(QUAD) > 0.5);
  assert.equal(quadArea(SMALL_QUAD) < DETECTION_TIMING.minDocumentArea, true);
});

test('quadMaxCornerDelta reports the largest corner displacement', () => {
  assert.equal(quadMaxCornerDelta(QUAD, QUAD), 0);
  const shifted = QUAD.map((p) => ({ x: p.x + 0.1, y: p.y })) as CropQuad;
  assert.ok(Math.abs(quadMaxCornerDelta(QUAD, shifted) - 0.1) < 1e-9);
});

test('a steady detected document becomes ready for auto capture', () => {
  let tracker = createTracker();
  let now = 1000;
  let state = classifyDetection(tracker, now);
  assert.equal(state.guidance, 'position');
  assert.equal(state.autoCaptureReady, false);

  for (let i = 0; i < 12; i++) {
    tracker = updateDetectionTracker(tracker, { detected: true, quad: jitter(QUAD, i % 2 ? 0.004 : -0.004), confidence: 0.9 }, now);
    state = classifyDetection(tracker, now);
    now += 100;
  }

  assert.ok(state.quad);
  assert.equal(state.guidance, 'ready');
  assert.equal(state.autoCaptureReady, true);
  assert.ok(state.readyProgress >= 1);
  assert.ok(state.stableMs >= DETECTION_TIMING.readyStableMs);
});

test('a tiny detected document asks the user to move closer', () => {
  let tracker = createTracker();
  tracker = updateDetectionTracker(tracker, { detected: true, quad: SMALL_QUAD, confidence: 0.92 }, 2000);
  const state = classifyDetection(tracker, 2300);
  assert.equal(state.guidance, 'closer');
  assert.equal(state.autoCaptureReady, false);
});

test('fast movement keeps guidance at hold steady and resets stability', () => {
  let tracker = createTracker();
  tracker = updateDetectionTracker(tracker, { detected: true, quad: QUAD, confidence: 0.9 }, 1000);
  const moved = jitter(QUAD, 0.12);
  tracker = updateDetectionTracker(tracker, { detected: true, quad: moved, confidence: 0.9 }, 1080);
  const state = classifyDetection(tracker, 1080);
  assert.equal(state.guidance, 'steady');
  assert.equal(state.autoCaptureReady, false);
  assert.ok(state.stableMs < DETECTION_TIMING.confirmStableMs);
});

test('detection is confirmed shortly after the quad stops moving', () => {
  let tracker = createTracker();
  let now = 3000;
  tracker = updateDetectionTracker(tracker, { detected: true, quad: QUAD, confidence: 0.9 }, now);
  tracker = updateDetectionTracker(tracker, { detected: true, quad: QUAD, confidence: 0.9 }, (now += DETECTION_TIMING.confirmStableMs + 40));
  const state = classifyDetection(tracker, now + 10);
  assert.notEqual(state.guidance, 'position');
  assert.equal(state.autoCaptureReady, false);
  assert.ok(state.guidance === 'detected' || state.guidance === 'steady');
});

test('short detection dropouts keep the last quad, long dropouts clear it', () => {
  let tracker = createTracker();
  tracker = updateDetectionTracker(tracker, { detected: true, quad: QUAD, confidence: 0.9 }, 100);
  tracker = updateDetectionTracker(tracker, { detected: false, quad: QUAD, confidence: 0.1 }, 200);
  assert.ok(tracker.quad, 'first miss should bridge the gap');
  tracker = updateDetectionTracker(tracker, { detected: false, quad: QUAD, confidence: 0.1 }, 300);
  assert.ok(tracker.quad, 'second miss should still bridge the gap');
  tracker = updateDetectionTracker(tracker, { detected: false, quad: QUAD, confidence: 0.1 }, 400);
  assert.equal(tracker.quad, null, 'third consecutive miss clears detection');
  assert.equal(classifyDetection(tracker, 400).guidance, 'position');
});

test('computeFrameLuminance averages sampled pixels', () => {
  const white = new Uint8ClampedArray(64 * 4).fill(255);
  const black = new Uint8ClampedArray(64 * 4).fill(0);
  assert.ok(computeFrameLuminance(white, 4) > 254);
  assert.equal(computeFrameLuminance(black, 4), 0);
});

test('mapQuadToObjectCover maps a landscape frame into a portrait cover box', () => {
  const mapped = mapQuadToObjectCover(
    [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    1920,
    1080,
    390,
    844,
  );
  assert.ok(mapped);
  const scale = 844 / 1080;
  const drawnW = 1920 * scale;
  const offsetX = (390 - drawnW) / 2;
  assert.ok(Math.abs(mapped[0].x - offsetX) < 1e-6);
  assert.ok(Math.abs(mapped[2].x - (offsetX + drawnW)) < 1e-6);
  assert.ok(Math.abs(mapped[1].y - 0) < 1e-6);
  assert.ok(Math.abs(mapped[2].y - 844) < 1e-6);
  assert.ok(Math.abs(mapped[2].x - mapped[3].x - drawnW) < 1e-6);
});

test('mapQuadToObjectCover mirrors horizontally for the front camera', () => {
  const base = mapQuadToObjectCover(QUAD, 1000, 1000, 400, 400, false);
  const mirrored = mapQuadToObjectCover(QUAD, 1000, 1000, 400, 400, true);
  assert.ok(base && mirrored);
  assert.ok(Math.abs(mirrored[0].x - (400 - base[0].x)) < 1e-6);
  assert.ok(Math.abs(mirrored[1].x - (400 - base[1].x)) < 1e-6);
  assert.ok(Math.abs(mirrored[0].y - base[0].y) < 1e-6);
  assert.ok(Math.abs(mirrored[2].y - base[2].y) < 1e-6);
});

test('mapQuadToObjectCover rejects empty frame or box sizes', () => {
  assert.equal(mapQuadToObjectCover(QUAD, 0, 1080, 390, 844), null);
  assert.equal(mapQuadToObjectCover(QUAD, 1920, 1080, 0, 844), null);
});

test('fitContainRect preserves aspect ratio inside the box', () => {
  assert.deepEqual(fitContainRect(1000, 500, 390, 844), { width: 390, height: 195 });
  assert.deepEqual(fitContainRect(500, 1000, 390, 844), { width: 390, height: 780 });
  assert.deepEqual(fitContainRect(0, 100, 390, 844), { width: 0, height: 0 });
});
