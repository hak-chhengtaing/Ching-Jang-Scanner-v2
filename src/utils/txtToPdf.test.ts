import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TXT_TO_PDF_OPTIONS,
  getTxtPdfPageDimensionsPt,
  paginateLines,
  tokenizeTextForWrapping,
  wrapUnicodeParagraphs,
} from './txtToPdf';

test('getTxtPdfPageDimensionsPt returns accurate A4 and Letter dimensions for portrait/landscape', () => {
  const a4p = getTxtPdfPageDimensionsPt('a4', 'portrait');
  assert.ok(a4p.width < a4p.height);
  assert.equal(Math.round(a4p.width), 595);
  assert.equal(Math.round(a4p.height), 842);

  const a4l = getTxtPdfPageDimensionsPt('a4', 'landscape');
  assert.equal(a4l.width, a4p.height);
  assert.equal(a4l.height, a4p.width);

  const letter = getTxtPdfPageDimensionsPt('letter', 'portrait');
  assert.equal(Math.round(letter.width), 612);
  assert.equal(Math.round(letter.height), 792);
});

test('tokenizeTextForWrapping preserves mixed Khmer and English words cleanly', () => {
  const tokens = tokenizeTextForWrapping('សួស្តី Ching Jang ២០២៦');
  assert.ok(tokens.length >= 3);
  assert.equal(tokens.join(''), 'សួស្តី Ching Jang ២០២៦');
});

test('wrapUnicodeParagraphs wraps long lines and preserves empty paragraph breaks', () => {
  const lines = wrapUnicodeParagraphs(
    'Hello world this is a long line\n\nSecond paragraph',
    120,
    (s) => s.length * 10,
  );
  assert.ok(lines.length >= 4);
  assert.ok(lines.includes(''));
  assert.ok(lines.some((l) => l.includes('Second')));
});

test('paginateLines groups lines into non-empty pages respecting maxLinesPerPage', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`);
  const pages = paginateLines(lines, 80, 20);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].length, 4);
  assert.equal(pages[1].length, 4);
  assert.equal(pages[2].length, 2);
  assert.ok(DEFAULT_TXT_TO_PDF_OPTIONS.fontSizePt > 0);
});
