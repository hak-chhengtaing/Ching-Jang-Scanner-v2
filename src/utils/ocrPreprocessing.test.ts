import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOcrPreprocessingInPlace,
  computeOcrTargetDimensions,
  DEFAULT_OCR_PREPROCESS,
} from './ocrPreprocessing';

test('computeOcrTargetDimensions preserves small images and scales oversized images safely', () => {
  assert.deepEqual(computeOcrTargetDimensions(1200, 900, 0, 2600), {
    width: 1200,
    height: 900,
    resized: false,
  });

  const scaled = computeOcrTargetDimensions(5200, 2600, 0, 2600);
  assert.equal(scaled.resized, true);
  assert.equal(scaled.width, 2600);
  assert.equal(scaled.height, 1300);

  const rotated = computeOcrTargetDimensions(1200, 900, 90, 2600);
  assert.deepEqual(rotated, {
    width: 900,
    height: 1200,
    resized: false,
  });
});

test('applyOcrPreprocessingInPlace converts RGB pixels to grayscale and preserves alpha', () => {
  const data = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 128,
    0, 0, 255, 255,
    240, 240, 240, 255,
  ]);
  applyOcrPreprocessingInPlace(data, 2, 2, {
    ...DEFAULT_OCR_PREPROCESS,
    mode: 'grayscale',
    brightness: 0,
    contrast: 0,
  });
  // First pixel R=G=B after grayscale
  assert.equal(data[0], data[1]);
  assert.equal(data[1], data[2]);
  assert.equal(data[3], 255);
  assert.equal(data[7], 128);
});

test('applyOcrPreprocessingInPlace binarizes dark text against light paper cleanly', () => {
  const width = 4;
  const height = 4;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const val = i === 5 ? 20 : 235;
    data[i * 4] = val;
    data[i * 4 + 1] = val;
    data[i * 4 + 2] = val;
    data[i * 4 + 3] = 255;
  }
  applyOcrPreprocessingInPlace(data, width, height, {
    ...DEFAULT_OCR_PREPROCESS,
    mode: 'binarize',
  });
  // Dark pixel becomes black (0), light background becomes white (255)
  assert.equal(data[5 * 4], 0);
  assert.equal(data[0], 255);
});
