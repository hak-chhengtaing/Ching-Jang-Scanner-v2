import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ADJUSTMENTS } from '../types/scanner';
import {
  applyBoxBlurInPlace,
  applyFiltersAndAdjustments,
  applyNoiseReductionInPlace,
  computeOtsuThreshold,
  hasCustomAdjustments,
  removeBackgroundIlluminationInPlace,
} from './imageFilters';

function makePixels(rgbas: number[][]): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(rgbas.length * 4);
  rgbas.forEach((px, i) => {
    arr[i * 4] = px[0];
    arr[i * 4 + 1] = px[1];
    arr[i * 4 + 2] = px[2];
    arr[i * 4 + 3] = px[3] ?? 255;
  });
  return arr;
}

test('hasCustomAdjustments detects default vs modified state', () => {
  assert.equal(hasCustomAdjustments({ ...DEFAULT_ADJUSTMENTS }), false);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_ADJUSTMENTS, brightness: 10 }), true);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_ADJUSTMENTS, gamma: 1.2 }), true);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_ADJUSTMENTS, backgroundWhiteness: 25 }), true);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_ADJUSTMENTS, noiseReduction: 30 }), true);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_ADJUSTMENTS, blur: 20 }), true);
});

test('grayscale filter equalizes RGB channels', () => {
  const buf = makePixels([[200, 100, 50, 255]]);
  applyFiltersAndAdjustments(buf, 1, 1, 'grayscale', { ...DEFAULT_ADJUSTMENTS });
  assert.equal(buf[0], buf[1]);
  assert.equal(buf[1], buf[2]);
  assert.ok(buf[0] > 100 && buf[0] < 140);
});

test('black & white filter outputs strictly 0 or 255', () => {
  const buf = makePixels([
    [15, 15, 15, 255],
    [245, 245, 245, 255],
    [30, 30, 30, 255],
    [220, 220, 220, 255],
  ]);
  applyFiltersAndAdjustments(buf, 2, 2, 'bw', { ...DEFAULT_ADJUSTMENTS });
  for (let i = 0; i < buf.length; i += 4) {
    assert.ok(buf[i] === 0 || buf[i] === 255);
  }
});

test('brightness and contrast adjustments shift pixel luminance', () => {
  const buf = makePixels([[100, 100, 100, 255]]);
  applyFiltersAndAdjustments(buf, 1, 1, 'original', {
    ...DEFAULT_ADJUSTMENTS,
    brightness: 30,
  });
  assert.ok(buf[0] > 125);
});

test('computeOtsuThreshold cleanly separates bimodal dark/light intensities', () => {
  const buf = makePixels([
    [25, 25, 25, 255],
    [30, 30, 30, 255],
    [220, 220, 220, 255],
    [230, 230, 230, 255],
  ]);
  const thr = computeOtsuThreshold(buf);
  assert.ok(thr >= 30 && thr <= 220, `Expected threshold between 30 and 220, got ${thr}`);
});

test('removeBackgroundIlluminationInPlace brightens shadowed paper while keeping ink dark', () => {
  const w = 16;
  const h = 16;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Simulate left-to-right lighting shadow on paper (120 -> 240)
      const paper = Math.round(120 + (x / (w - 1)) * 120);
      const isInk = x === 3 && y === 8;
      const v = isInk ? 20 : paper;
      const i = (y * w + x) * 4;
      buf[i] = v;
      buf[i + 1] = v;
      buf[i + 2] = v;
      buf[i + 3] = 255;
    }
  }
  removeBackgroundIlluminationInPlace(buf, w, h, 0.9);
  const leftPaperIdx = (8 * w + 1) * 4;
  const inkIdx = (8 * w + 3) * 4;
  assert.ok(buf[leftPaperIdx] > 175, `Expected shadowed paper brightened from 120, got ${buf[leftPaperIdx]}`);
  assert.ok(buf[inkIdx] < 100, `Expected dark ink preserved, got ${buf[inkIdx]}`);
});

test('applyNoiseReductionInPlace smooths isolated speckle noise', () => {
  const w = 5;
  const h = 5;
  const buf = new Uint8ClampedArray(w * h * 4);
  buf.fill(200);
  for (let i = 3; i < buf.length; i += 4) buf[i] = 255;
  // Single speckle pixel at center
  const center = (2 * w + 2) * 4;
  buf[center] = 175;
  buf[center + 1] = 175;
  buf[center + 2] = 175;
  applyNoiseReductionInPlace(buf, w, h, 0.9);
  assert.ok(buf[center] > 180, `Expected center speckle reduced toward 200, got ${buf[center]}`);
});

test('applyBoxBlurInPlace softens sharp edge', () => {
  const w = 5;
  const h = 5;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = x < 2 ? 0 : 255;
      const i = (y * w + x) * 4;
      buf[i] = v;
      buf[i + 1] = v;
      buf[i + 2] = v;
      buf[i + 3] = 255;
    }
  }
  applyBoxBlurInPlace(buf, w, h, 1);
  const edge = (2 * w + 2) * 4;
  assert.ok(buf[edge] > 50 && buf[edge] < 240, `Expected blurred edge value, got ${buf[edge]}`);
});

test('new Clean & Enhance presets run safely and whiten gray paper', () => {
  const presets = [
    'clean-background',
    'remove-shadows',
    'denoise',
    'whiten-paper',
    'text-clarity',
    'sharpen-text',
    'color-correction',
    'doc-restoration',
  ] as const;

  const w = 12;
  const h = 12;
  for (const preset of presets) {
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const isInk = i === 15;
      buf[i * 4] = isInk ? 25 : 185;
      buf[i * 4 + 1] = isInk ? 25 : 180;
      buf[i * 4 + 2] = isInk ? 25 : 170;
      buf[i * 4 + 3] = 255;
    }
    applyFiltersAndAdjustments(buf, w, h, preset, { ...DEFAULT_ADJUSTMENTS });
    assert.ok(!Number.isNaN(buf[0]) && buf[3] === 255, `Preset ${preset} produced invalid output`);
    if (preset === 'whiten-paper') {
      assert.ok(buf[0] > 215, `Expected whiten-paper to brighten paper, got ${buf[0]}`);
      assert.ok(buf[15 * 4] < 80, `Expected whiten-paper to keep dark ink dark, got ${buf[15 * 4]}`);
    }
  }
});
