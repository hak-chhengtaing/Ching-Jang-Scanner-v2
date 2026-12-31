import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHomography,
  computeHomography,
  computeWarpedDimensions,
  getPdfPageSizePt,
  getPresetCropQuad,
  getQuadCentroid,
  getQuadEdgeMidpoints,
  isFullQuad,
  moveQuadEdge,
  orderQuadCorners,
  translateQuad,
} from './geometry';

test('orderQuadCorners sorts arbitrary points as TL, TR, BR, BL', () => {
  const ordered = orderQuadCorners([
    { x: 0.9, y: 0.92 },
    { x: 0.1, y: 0.85 },
    { x: 0.88, y: 0.08 },
    { x: 0.12, y: 0.1 },
  ]);
  assert.deepEqual(ordered[0], { x: 0.12, y: 0.1 });
  assert.deepEqual(ordered[1], { x: 0.88, y: 0.08 });
  assert.deepEqual(ordered[2], { x: 0.9, y: 0.92 });
  assert.deepEqual(ordered[3], { x: 0.1, y: 0.85 });
});

test('computeHomography maps quad corners accurately', () => {
  const src: [any, any, any, any] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 200 },
    { x: 0, y: 200 },
  ];
  const dst: [any, any, any, any] = [
    { x: 10, y: 20 },
    { x: 190, y: 15 },
    { x: 210, y: 310 },
    { x: 5, y: 295 },
  ];

  const H = computeHomography(src, dst);
  assert.ok(H, 'homography matrix should solve cleanly');

  for (let i = 0; i < 4; i++) {
    const mapped = applyHomography(H, src[i]);
    assert.ok(Math.abs(mapped.x - dst[i].x) < 1e-4);
    assert.ok(Math.abs(mapped.y - dst[i].y) < 1e-4);
  }
});

test('computeWarpedDimensions and isFullQuad work correctly', () => {
  const full = orderQuadCorners([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]);
  assert.equal(isFullQuad(full), true);

  const dims = computeWarpedDimensions(full, 800, 1200);
  assert.equal(dims.width, 800);
  assert.equal(dims.height, 1200);

  const cropped = getPresetCropQuad('a4', 1000, 1000);
  assert.equal(isFullQuad(cropped), false);
});

test('getPdfPageSizePt returns valid A4 portrait and landscape sizes', () => {
  const p = getPdfPageSizePt('a4', 'portrait', 210, 297);
  assert.ok(p.width < p.height);
  assert.ok(Math.abs(p.width - 595.28) < 0.5);
  assert.ok(Math.abs(p.height - 841.89) < 0.5);

  const l = getPdfPageSizePt('a4', 'landscape', 210, 297);
  assert.ok(l.width > l.height);
  assert.ok(Math.abs(l.width - 841.89) < 0.5);
});

test('getQuadEdgeMidpoints and getQuadCentroid compute exact averages', () => {
  const q: [any, any, any, any] = [
    { x: 0.2, y: 0.1 },
    { x: 0.8, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 },
  ];
  const mids = getQuadEdgeMidpoints(q);
  assert.ok(Math.abs(mids[0].x - 0.5) < 1e-6 && Math.abs(mids[0].y - 0.1) < 1e-6);
  assert.ok(Math.abs(mids[1].x - 0.85) < 1e-6 && Math.abs(mids[1].y - 0.5) < 1e-6);
  assert.ok(Math.abs(mids[2].x - 0.5) < 1e-6 && Math.abs(mids[2].y - 0.9) < 1e-6);
  assert.ok(Math.abs(mids[3].x - 0.15) < 1e-6 && Math.abs(mids[3].y - 0.5) < 1e-6);

  const c = getQuadCentroid(q);
  assert.ok(Math.abs(c.x - 0.5) < 1e-6 && Math.abs(c.y - 0.5) < 1e-6);
});

test('translateQuad preserves shape, dimensions, and stays within bounds', () => {
  const q: [any, any, any, any] = [
    { x: 0.2, y: 0.15 },
    { x: 0.7, y: 0.2 },
    { x: 0.75, y: 0.75 },
    { x: 0.15, y: 0.7 },
  ];
  const moved = translateQuad(q, 0.1, -0.05);
  assert.ok(Math.abs((moved[1].x - moved[0].x) - (q[1].x - q[0].x)) < 1e-6);
  assert.ok(Math.abs((moved[2].y - moved[0].y) - (q[2].y - q[0].y)) < 1e-6);
  assert.ok(Math.abs(moved[0].x - 0.3) < 1e-6);

  // Pushing far right clamps without squashing width
  const clamped = translateQuad(q, 0.8, 0.8);
  assert.equal(Math.max(...clamped.map((p) => p.x)), 1);
  assert.equal(Math.max(...clamped.map((p) => p.y)), 1);
  assert.ok(Math.abs((clamped[2].x - clamped[3].x) - (q[2].x - q[3].x)) < 1e-6);
});

test('moveQuadEdge shifts connected corners and prevents inversion', () => {
  const q: [any, any, any, any] = [
    { x: 0.2, y: 0.2 },
    { x: 0.8, y: 0.2 },
    { x: 0.8, y: 0.8 },
    { x: 0.2, y: 0.8 },
  ];
  // Drag top edge down by 0.15
  const topMoved = moveQuadEdge(q, 0, 0, 0.15);
  assert.ok(Math.abs(topMoved[0].y - 0.35) < 1e-6);
  assert.ok(Math.abs(topMoved[1].y - 0.35) < 1e-6);
  assert.equal(topMoved[2].y, 0.8);
  assert.equal(topMoved[3].y, 0.8);

  // Drag right edge past left edge -> clamped safely with minSpan
  const rightClamped = moveQuadEdge(q, 1, -0.9, 0);
  assert.ok(rightClamped[1].x > rightClamped[0].x + 0.05);
  assert.ok(rightClamped[2].x > rightClamped[3].x + 0.05);
});

