import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeRgbaToBmpBytes,
  formatExtensionFromMime,
  resolveConvertedMimeAndExt,
} from './imageConverter';

test('formatExtensionFromMime maps MIME types to canonical extensions', () => {
  assert.equal(formatExtensionFromMime('image/png'), 'png');
  assert.equal(formatExtensionFromMime('image/jpeg'), 'jpg');
  assert.equal(formatExtensionFromMime('image/webp'), 'webp');
  assert.equal(formatExtensionFromMime('image/bmp'), 'bmp');
  assert.equal(formatExtensionFromMime('image/avif'), 'avif');
});

test('encodeRgbaToBmpBytes writes valid 24-bit uncompressed BMP header and BGR rows', () => {
  // 3x2 image (row width 3*3 = 9 -> padded to 12 bytes per row)
  const rgba = new Uint8ClampedArray([
    // Top row (y=0 in RGBA, bottom row in BMP)
    255, 0, 0, 255,   // pure red
    0, 255, 0, 255,   // pure green
    0, 0, 255, 255,   // pure blue
    // Bottom row (y=1 in RGBA, stored FIRST at offset 54 in BMP)
    10, 20, 30, 255,  // RGB(10,20,30)
    255, 0, 0, 0,     // fully transparent -> composites to bgRgb
    0, 0, 0, 128,     // ~50% transparent black over white bg -> ~127
  ]);

  const bytes = encodeRgbaToBmpBytes(rgba, 3, 2, [200, 100, 50]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Magic 'BM'
  assert.equal(bytes[0], 0x42);
  assert.equal(bytes[1], 0x4d);
  // Total size: 54 header + 2 rows * 12 bytes = 78
  assert.equal(bytes.length, 78);
  assert.equal(view.getUint32(2, true), 78);
  assert.equal(view.getUint32(10, true), 54);
  assert.equal(view.getInt32(18, true), 3);
  assert.equal(view.getInt32(22, true), 2);
  assert.equal(view.getUint16(28, true), 24);

  // First BMP row (y=1 from source), pixel 0: BGR for RGB(10,20,30)
  assert.equal(bytes[54], 30);
  assert.equal(bytes[55], 20);
  assert.equal(bytes[56], 10);

  // Pixel 1: transparent composited onto bg [200, 100, 50] -> BGR(50, 100, 200)
  assert.equal(bytes[57], 50);
  assert.equal(bytes[58], 100);
  assert.equal(bytes[59], 200);

  // Second BMP row (y=0 from source at offset 54+12=66), pixel 0: pure red -> BGR(0,0,255)
  assert.equal(bytes[66], 0);
  assert.equal(bytes[67], 0);
  assert.equal(bytes[68], 255);

  // Row padding bytes (indices 63..65) stay 0
  assert.equal(bytes[63], 0);
  assert.equal(bytes[64], 0);
  assert.equal(bytes[65], 0);
});

test('resolveConvertedMimeAndExt prevents silent AVIF-to-PNG extension mismatch', () => {
  assert.deepEqual(resolveConvertedMimeAndExt('image/avif', 'image/png'), {
    mime: 'image/png',
    ext: 'png',
    fellBack: true,
  });
  assert.deepEqual(resolveConvertedMimeAndExt('image/webp', 'image/webp'), {
    mime: 'image/webp',
    ext: 'webp',
    fellBack: false,
  });
  assert.deepEqual(resolveConvertedMimeAndExt('image/jpeg', ''), {
    mime: 'image/jpeg',
    ext: 'jpg',
    fellBack: false,
  });
});
