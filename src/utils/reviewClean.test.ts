import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CLEAN_OPTIONS, type DocumentCleanOptions } from '../types/scanner';
import { applyDocumentCleanInPlace, hasActiveClean } from './imageFilters';

const WIDTH = 64;
const HEIGHT = 40;

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Shadowed gray paper with black printed ink and a colored red stamp block. */
function buildDocument(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = (y * WIDTH + x) * 4;
      // Paper shades from dark shadow on the left (120) to bright paper (228).
      const paper = 120 + (x / (WIDTH - 1)) * 108;
      let r = paper;
      let g = paper;
      let b = paper;
      if (x >= 28 && x <= 36 && y >= 10 && y <= 30) {
        // Black printed ink stroke
        r = g = b = 32;
      }
      if (x >= 46 && x <= 56 && y >= 6 && y <= 18) {
        // Colored red stamp / signature ink
        r = 205;
        g = 38;
        b = 38;
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return data;
}

function pixel(data: Uint8ClampedArray, x: number, y: number): [number, number, number] {
  const i = (y * WIDTH + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}

test('hasActiveClean ignores default options and detects enabled passes', () => {
  assert.equal(hasActiveClean(DEFAULT_CLEAN_OPTIONS), false);
  assert.equal(hasActiveClean(undefined), false);
  assert.equal(hasActiveClean({ ...DEFAULT_CLEAN_OPTIONS, strength: 0, denoise: true }), false);
  assert.equal(hasActiveClean({ ...DEFAULT_CLEAN_OPTIONS, whitenPaper: true }), true);
});

test('clean document brightens shadowed paper while keeping printed ink dark', () => {
  const data = buildDocument();
  const options: DocumentCleanOptions = {
    ...DEFAULT_CLEAN_OPTIONS,
    reduceShadows: true,
    whitenPaper: true,
    textClarity: true,
    preserveInk: true,
    strength: 85,
  };
  applyDocumentCleanInPlace(data, WIDTH, HEIGHT, options);

  const beforeShadowPaper = 120 + (4 / (WIDTH - 1)) * 108;
  const afterShadowPaper = luminance(...pixel(data, 4, 4));
  assert.ok(
    afterShadowPaper > beforeShadowPaper + 25,
    `expected shadowed paper to brighten (${beforeShadowPaper} -> ${afterShadowPaper})`,
  );

  const ink = pixel(data, 32, 20);
  assert.ok(luminance(...ink) < 90, `expected printed ink to stay dark, got ${luminance(...ink)}`);

  // Paper well away from ink should approach white.
  const brightPaper = pixel(data, 60, 34);
  assert.ok(luminance(...brightPaper) > 235, `expected bright paper, got ${luminance(...brightPaper)}`);
});

test('preserveInk keeps colored handwriting/signature hue intact', () => {
  const data = buildDocument();
  applyDocumentCleanInPlace(data, WIDTH, HEIGHT, {
    ...DEFAULT_CLEAN_OPTIONS,
    reduceShadows: true,
    whitenPaper: true,
    textClarity: true,
    preserveInk: true,
    strength: 90,
  });
  const [r, g, b] = pixel(data, 51, 12);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  assert.ok(chroma > 90, `expected colored ink chroma to be preserved, got ${chroma}`);
  assert.ok(r > b + 70, `expected red ink to remain red, got rgb(${r}, ${g}, ${b})`);
});

test('disabling preserveInk converts the document to neutral grayscale ink', () => {
  const data = buildDocument();
  applyDocumentCleanInPlace(data, WIDTH, HEIGHT, {
    ...DEFAULT_CLEAN_OPTIONS,
    reduceShadows: true,
    whitenPaper: true,
    textClarity: true,
    preserveInk: false,
    strength: 90,
  });
  const [r, g, b] = pixel(data, 51, 12);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  assert.ok(chroma <= 4, `expected grayscale output, got rgb(${r}, ${g}, ${b})`);
});

test('denoise pass reduces speckle noise on paper', () => {
  const noisy = buildDocument();
  const paperValue = luminance(...pixel(noisy, 22, 5));
  // Simulate sensor speckle: a modest luminance drop, not a hard ink edge.
  const speckValue = Math.round(paperValue - 35);
  const speckIndex = (5 * WIDTH + 22) * 4;
  noisy[speckIndex] = speckValue;
  noisy[speckIndex + 1] = speckValue;
  noisy[speckIndex + 2] = speckValue;

  applyDocumentCleanInPlace(noisy, WIDTH, HEIGHT, {
    ...DEFAULT_CLEAN_OPTIONS,
    denoise: true,
    strength: 100,
  });
  const after = luminance(...pixel(noisy, 22, 5));
  assert.ok(
    after > speckValue + 5,
    `expected speckle to be smoothed back toward paper (${speckValue} -> ${after}, paper ${paperValue})`,
  );
});

test('clean pipeline is a no-op for neutral strength and leaves alpha intact', () => {
  const data = buildDocument();
  const before = new Uint8ClampedArray(data);
  applyDocumentCleanInPlace(data, WIDTH, HEIGHT, { ...DEFAULT_CLEAN_OPTIONS, whitenPaper: true, strength: 0 });
  assert.deepEqual(Array.from(data), Array.from(before));

  applyDocumentCleanInPlace(data, WIDTH, HEIGHT, {
    ...DEFAULT_CLEAN_OPTIONS,
    whitenPaper: true,
    strength: 70,
  });
  for (let i = 3; i < data.length; i += 4) {
    assert.equal(data[i], 255);
  }
});
