import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateBackgroundColor, processSignatureRgba } from './signatureUtils';

function makeSignatureBuffer(w: number, h: number, bg: [number, number, number], ink: [number, number, number]) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const isInk = y === Math.floor(h / 2) && x >= 4 && x < w - 4;
      const [r, g, b] = isInk ? ink : bg;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

test('estimates off-white paper background color from border pixels', () => {
  const buf = makeSignatureBuffer(32, 16, [248, 245, 240], [18, 22, 30]);
  const [r, g, b] = estimateBackgroundColor(buf, 32, 16);
  assert.equal(r, 248);
  assert.equal(g, 245);
  assert.equal(b, 240);
});

test('removes solid JPG-like paper background while keeping ink stroke opaque and original intact', () => {
  const original = makeSignatureBuffer(32, 16, [250, 248, 245], [15, 20, 35]);
  const snapshot = new Uint8ClampedArray(original);

  const out = processSignatureRgba(original, 32, 16, {
    removeBackground: true,
    bgThreshold: 40,
    tintHex: null,
    opacity: 1,
  });

  // Original buffer must NEVER be mutated
  assert.deepEqual(original, snapshot);

  // Corner background pixel becomes fully transparent
  assert.equal(out[3], 0);
  // Center ink stroke pixel stays opaque
  const inkIdx = (8 * 32 + 16) * 4;
  assert.equal(out[inkIdx + 3], 255);
});

test('recolors ink strokes accurately and applies transparency', () => {
  const original = makeSignatureBuffer(24, 12, [255, 255, 255], [10, 10, 10]);
  const out = processSignatureRgba(original, 24, 12, {
    removeBackground: true,
    bgThreshold: 38,
    tintHex: '#1d4ed8',
    opacity: 0.5,
  });

  const inkIdx = (6 * 24 + 12) * 4;
  // Blue channel must clearly dominate after recoloring to #1d4ed8
  assert.ok(out[inkIdx + 2] > out[inkIdx] * 2);
  assert.ok(out[inkIdx + 3] >= 120 && out[inkIdx + 3] <= 135);
});
