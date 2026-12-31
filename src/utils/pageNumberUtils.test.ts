import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PAGE_NUMBER_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  getWatermarkPresetCoords,
  resolvePageNumberLabel,
  resolveWatermarkTargetPages,
  toRoman,
} from './pageNumberUtils';

test('confirmed default page numbering starts on PDF page 3 with displayed number 1', () => {
  assert.equal(DEFAULT_PAGE_NUMBER_CONFIG.startPdfPage, 3);
  assert.equal(DEFAULT_PAGE_NUMBER_CONFIG.startDisplayNumber, 1);

  const cfg = { ...DEFAULT_PAGE_NUMBER_CONFIG, enabled: true };
  const results = [1, 2, 3, 4, 5, 6].map((p) => resolvePageNumberLabel(p, 6, cfg));
  assert.deepEqual(results, [null, null, '1', '2', '3', '4']);
});

test('supports starting page numbering on page 2', () => {
  const cfg = {
    ...DEFAULT_PAGE_NUMBER_CONFIG,
    enabled: true,
    startPdfPage: 2,
    startDisplayNumber: 1,
  };
  const results = [1, 2, 3, 4, 5].map((p) => resolvePageNumberLabel(p, 5, cfg));
  assert.deepEqual(results, [null, '1', '2', '3', '4']);
});

test('supports custom start page, custom starting display number, end page, prefix/suffix, and formats', () => {
  const cfg = {
    ...DEFAULT_PAGE_NUMBER_CONFIG,
    enabled: true,
    startPdfPage: 4,
    startDisplayNumber: 10,
    endPdfPage: 6,
    prefix: '[',
    suffix: ']',
    format: 'page-n' as const,
  };
  const results = [1, 2, 3, 4, 5, 6, 7].map((p) => resolvePageNumberLabel(p, 7, cfg));
  assert.deepEqual(results, [null, null, null, '[Page 10]', '[Page 11]', '[Page 12]', null]);
});

test('supports roman numerals and n-of-total formats', () => {
  assert.equal(toRoman(4), 'IV');
  assert.equal(toRoman(14), 'XIV');
  const romanCfg = {
    ...DEFAULT_PAGE_NUMBER_CONFIG,
    enabled: true,
    startPdfPage: 1,
    startDisplayNumber: 1,
    format: 'roman-lower' as const,
  };
  assert.deepEqual(
    [1, 2, 3, 4].map((p) => resolvePageNumberLabel(p, 4, romanCfg)),
    ['i', 'ii', 'iii', 'iv'],
  );

  const ofTotalCfg = {
    ...DEFAULT_PAGE_NUMBER_CONFIG,
    enabled: true,
    startPdfPage: 3,
    startDisplayNumber: 1,
    format: 'n-of-total' as const,
  };
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map((p) => resolvePageNumberLabel(p, 6, ofTotalCfg)),
    [null, null, '1 / 4', '2 / 4', '3 / 4', '4 / 4'],
  );
});

test('resolves watermark target pages for all, selected, and range scopes', () => {
  assert.deepEqual(
    resolveWatermarkTargetPages(5, { ...DEFAULT_WATERMARK_CONFIG, enabled: true, scope: 'all' }),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    resolveWatermarkTargetPages(6, {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      scope: 'selected',
      selectedPages: [5, 2, 2, 99],
    }),
    [2, 5],
  );
  assert.deepEqual(
    resolveWatermarkTargetPages(8, {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      scope: 'range',
      rangeText: '1-2, 5, 7-8',
    }),
    [1, 2, 5, 7, 8],
  );
  assert.deepEqual(
    resolveWatermarkTargetPages(5, { ...DEFAULT_WATERMARK_CONFIG, enabled: false, scope: 'all' }),
    [],
  );
});

test('watermark preset coordinates match expected positions', () => {
  assert.deepEqual(getWatermarkPresetCoords('top-left'), { x: 0.2, y: 0.14 });
  assert.deepEqual(getWatermarkPresetCoords('bottom-right'), { x: 0.8, y: 0.86 });
  assert.deepEqual(getWatermarkPresetCoords('diagonal'), { x: 0.5, y: 0.5, rotation: -35 });
});
