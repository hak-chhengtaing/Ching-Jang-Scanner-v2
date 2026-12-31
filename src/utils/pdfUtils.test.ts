import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimatePdfSizeBytes,
  formatBytes,
  getCompressionPreset,
  hasNonWinAnsiText,
  parsePageRanges,
  resolveEffectiveExportEdge,
  sanitizeFilename,
  toPdfWinAnsiSafe,
} from './pdfUtils';

test('parsePageRanges parses valid ranges and deduplicates', () => {
  assert.deepEqual(parsePageRanges('1-3, 5, 2', 6), [0, 1, 2, 4]);
  assert.deepEqual(parsePageRanges('4-2', 5), [1, 2, 3]);
  assert.deepEqual(parsePageRanges('1-10', 5), []);
  assert.deepEqual(parsePageRanges('abc', 5), []);
});

test('compression presets scale monotonically from low to high compression', () => {
  const low = getCompressionPreset('low');
  const med = getCompressionPreset('medium');
  const high = getCompressionPreset('high');
  assert.ok(low.quality > med.quality && med.quality > high.quality);
  assert.ok(low.dpi > med.dpi && med.dpi > high.dpi);
});

test('estimatePdfSizeBytes scales with pages and quality', () => {
  const s1 = estimatePdfSizeBytes(1, 0.8, 150);
  const s4 = estimatePdfSizeBytes(4, 0.8, 150);
  assert.ok(s4 > s1 * 3);
  assert.equal(estimatePdfSizeBytes(0, 0.8, 150), 0);
});

test('formatBytes and sanitizeFilename format cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(sanitizeFilename('Invoice: Q4/2026?'), 'Invoice- Q4-2026');
});

test('resolveEffectiveExportEdge enforces the smaller of DPI edge and preset ceiling', () => {
  assert.equal(resolveEffectiveExportEdge(3200, 1800), 1800);
  assert.equal(resolveEffectiveExportEdge(1200, 1800), 1200);
  assert.equal(resolveEffectiveExportEdge(2600, 2600), 2600);
});

test('hasNonWinAnsiText detects Khmer Unicode while preserving WinAnsi check', () => {
  assert.equal(hasNonWinAnsiText('Approved 2026'), false);
  assert.equal(hasNonWinAnsiText('សម្ងាត់ — 2026'), true);
  assert.equal(toPdfWinAnsiSafe('សម្ងាត់ Draft 2026'), 'Draft 2026');
});
