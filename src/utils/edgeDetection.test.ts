import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDocumentEdgesFromRgba } from './edgeDetection';

/** Helper: point-in-polygon ray casting test for synthetic test scenes. */
function pointInPoly(x: number, y: number, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function makeScene(
  w: number,
  h: number,
  bgColor: [number, number, number],
  poly: Array<{ x: number; y: number }>,
  docColor: [number, number, number],
  opts?: { shadowSplitX?: number; shadowFactor?: number; borderLineColor?: [number, number, number] },
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inDoc = pointInPoly(x / w, y / h, poly);
      let [r, g, b] = inDoc ? docColor : bgColor;

      // Subtle simulated printed text lines inside paper
      if (inDoc && y % 9 === 0 && x > w * 0.28 && x < w * 0.72) {
        r = Math.max(0, r - 60);
        g = Math.max(0, g - 60);
        b = Math.max(0, b - 60);
      }

      if (opts?.shadowSplitX !== undefined && x / w > opts.shadowSplitX) {
        const f = opts.shadowFactor ?? 0.58;
        r = Math.round(r * f);
        g = Math.round(g * f);
        b = Math.round(b * f);
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

function cornerError(
  detected: Array<{ x: number; y: number }>,
  expected: Array<{ x: number; y: number }>,
): number {
  let maxErr = 0;
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(detected[i].x - expected[i].x, detected[i].y - expected[i].y);
    if (d > maxErr) maxErr = d;
  }
  return maxErr;
}

test('detects straight white document on dark desk accurately', () => {
  const expected = [
    { x: 0.18, y: 0.14 },
    { x: 0.82, y: 0.14 },
    { x: 0.82, y: 0.86 },
    { x: 0.18, y: 0.86 },
  ];
  const img = makeScene(180, 140, [42, 48, 56], expected, [246, 246, 244]);
  const res = detectDocumentEdgesFromRgba(img, 180, 140);
  assert.equal(res.detected, true);
  assert.equal(res.status, 'detected');
  assert.ok(res.confidence >= 0.65, `expected high confidence, got ${res.confidence}`);
  assert.ok(cornerError(res.quad, expected) < 0.06, `corner error too high: ${cornerError(res.quad, expected)}`);
});

test('detects diagonally tilted document (~18 deg) accurately', () => {
  const cx = 0.5;
  const cy = 0.5;
  const hw = 0.25;
  const hh = 0.31;
  const ang = (18 * Math.PI) / 180;
  const rot = (dx: number, dy: number) => ({
    x: cx + dx * Math.cos(ang) - dy * Math.sin(ang),
    y: cy + dx * Math.sin(ang) + dy * Math.cos(ang),
  });
  const expected = [rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh)];
  const img = makeScene(200, 180, [50, 58, 68], expected, [245, 244, 240]);
  const res = detectDocumentEdgesFromRgba(img, 200, 180);
  assert.equal(res.detected, true);
  assert.ok(cornerError(res.quad, expected) < 0.08, `tilted corner error too high: ${cornerError(res.quad, expected)}`);
});

test('detects strong perspective-distorted trapezoid document', () => {
  const expected = [
    { x: 0.28, y: 0.12 },
    { x: 0.72, y: 0.16 },
    { x: 0.88, y: 0.88 },
    { x: 0.12, y: 0.84 },
  ];
  const img = makeScene(200, 160, [52, 58, 66], expected, [248, 248, 245]);
  const res = detectDocumentEdgesFromRgba(img, 200, 160);
  assert.equal(res.detected, true);
  const err = cornerError(res.quad, expected);
  assert.ok(err < 0.08, `perspective trapezoid corner error too high: ${err.toFixed(3)}`);
});

test('detects white document on colored wood desk with shadow across half the page', () => {
  const expected = [
    { x: 0.2, y: 0.15 },
    { x: 0.8, y: 0.15 },
    { x: 0.82, y: 0.85 },
    { x: 0.16, y: 0.85 },
  ];
  const img = makeScene(200, 160, [138, 92, 52], expected, [244, 244, 242], {
    shadowSplitX: 0.52,
    shadowFactor: 0.56,
  });
  const res = detectDocumentEdgesFromRgba(img, 200, 160);
  assert.equal(res.detected, true);
  const err = cornerError(res.quad, expected);
  assert.ok(err < 0.09, `shadowed corner error too high: ${err.toFixed(3)}`);
});

test('detects dark card on light white desk', () => {
  const expected = [
    { x: 0.22, y: 0.24 },
    { x: 0.78, y: 0.24 },
    { x: 0.78, y: 0.76 },
    { x: 0.22, y: 0.76 },
  ];
  const img = makeScene(180, 140, [244, 245, 247], expected, [34, 48, 72]);
  const res = detectDocumentEdgesFromRgba(img, 180, 140);
  assert.equal(res.detected, true);
  assert.ok(cornerError(res.quad, expected) < 0.07);
});

test('detects document on medium gray background', () => {
  const expected = [
    { x: 0.2, y: 0.18 },
    { x: 0.78, y: 0.14 },
    { x: 0.84, y: 0.84 },
    { x: 0.18, y: 0.82 },
  ];
  const img = makeScene(180, 140, [168, 170, 172], expected, [246, 246, 246]);
  const res = detectDocumentEdgesFromRgba(img, 180, 140);
  assert.equal(res.detected, true);
  assert.ok(cornerError(res.quad, expected) < 0.09);
});

test('returns not-detected fallback on uniform blank image (never forces bad crop)', () => {
  const w = 120;
  const h = 100;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = 210;
    buf[i * 4 + 1] = 210;
    buf[i * 4 + 2] = 210;
    buf[i * 4 + 3] = 255;
  }
  const res = detectDocumentEdgesFromRgba(buf, w, h);
  assert.equal(res.detected, false);
  assert.equal(res.status, 'not-detected');
});

test('detects full perspective trapezoid even with thick edge-to-edge dark header bars and shadow', () => {
  const w = 240;
  const h = 180;
  const expected = [
    { x: 0.296, y: 0.108 },
    { x: 0.711, y: 0.162 },
    { x: 0.856, y: 0.875 },
    { x: 0.122, y: 0.829 },
  ];
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inDoc = pointInPoly(x / w, y / h, expected);
      let r = inDoc ? 248 : 122;
      let g = inDoc ? 248 : 83;
      let b = inDoc ? 245 : 50;
      if (inDoc && y >= 38 && y <= 146 && (y - 38) % 10 < 3) {
        r = 30;
        g = 41;
        b = 59;
      }
      if (inDoc && x / w > 0.53) {
        r = Math.round(r * 0.72);
        g = Math.round(g * 0.72);
        b = Math.round(b * 0.72);
      }
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  const res = detectDocumentEdgesFromRgba(buf, w, h);
  assert.equal(res.detected, true);
  const err = cornerError(res.quad, expected);
  assert.ok(err < 0.06, `expected full trapezoid locked within 6%, got max error ${(err * 100).toFixed(1)}%`);
});
