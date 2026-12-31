import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_EDIT_STATE,
  FULL_QUAD,
  type CropQuad,
  type PageEditState,
} from '../types/scanner';
import { fitDimensionsToCanvasLimits, MAX_CANVAS_AREA } from './canvasEngine';
import {
  buildScanFilename,
  extensionForFormat,
  formatLabelFromMime,
  planScanExport,
} from './imageExport';

function makeEdits(overrides: Partial<PageEditState> = {}): PageEditState {
  return {
    ...DEFAULT_EDIT_STATE,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    annotations: [],
    cropQuad: FULL_QUAD.map((p) => ({ ...p })) as CropQuad,
    ...overrides,
  };
}

const item = { originalWidth: 4000, originalHeight: 3000 };

test('planScanExport keeps original resolution with no unnecessary resizing', () => {
  const plan = planScanExport(item, makeEdits(), 'original');
  assert.equal(plan.sourceMaxEdge, 0);
  assert.equal(plan.outputWidth, 4000);
  assert.equal(plan.outputHeight, 3000);
});

test('planScanExport caps long edge for high and standard quality presets', () => {
  const high = planScanExport(item, makeEdits(), 'high');
  assert.equal(Math.max(high.outputWidth, high.outputHeight), 2400);
  assert.ok(high.sourceMaxEdge > 0);

  const standard = planScanExport(item, makeEdits(), 'standard');
  assert.equal(Math.max(standard.outputWidth, standard.outputHeight), 1600);
});

test('planScanExport accounts for perspective crop output size', () => {
  const cropQuad: CropQuad = [
    { x: 0.25, y: 0.25 },
    { x: 0.75, y: 0.25 },
    { x: 0.75, y: 0.75 },
    { x: 0.25, y: 0.75 },
  ];
  const plan = planScanExport(
    item,
    makeEdits({ cropQuad, cropApplied: true }),
    'original',
  );
  assert.equal(plan.outputWidth, 2000);
  assert.equal(plan.outputHeight, 1500);
  assert.equal(plan.sourceMaxEdge, 0);
});

test('planScanExport swaps dimensions for 90 degree rotation', () => {
  const plan = planScanExport(
    { originalWidth: 3000, originalHeight: 2000 },
    makeEdits({ rotation: 90 }),
    'original',
  );
  assert.equal(plan.outputWidth, 2000);
  assert.equal(plan.outputHeight, 3000);
});

test('fitDimensionsToCanvasLimits clamps oversized sensors to safe canvas limits', () => {
  const limit = fitDimensionsToCanvasLimits(12000, 9000, 0);
  assert.ok(limit.width <= 8192);
  assert.ok(limit.height <= 8192);
  assert.ok(limit.width * limit.height <= MAX_CANVAS_AREA);
  // Aspect ratio is preserved.
  assert.ok(Math.abs(limit.width / limit.height - 4 / 3) < 0.01);

  const capped = fitDimensionsToCanvasLimits(4000, 3000, 1600);
  assert.equal(Math.max(capped.width, capped.height), 1600);
});

test('export helpers produce readable labels, extensions and names', () => {
  assert.equal(formatLabelFromMime('image/jpeg'), 'JPEG');
  assert.equal(formatLabelFromMime('image/png'), 'PNG');
  assert.equal(formatLabelFromMime('image/webp'), 'WebP');
  assert.equal(extensionForFormat('image/jpeg'), 'jpg');
  assert.equal(extensionForFormat('image/png'), 'png');
  assert.equal(extensionForFormat('image/webp'), 'webp');
  assert.equal(buildScanFilename(0, 'jpg'), 'ching-jang-scan-01.jpg');
  assert.equal(buildScanFilename(11, 'png'), 'ching-jang-scan-12.png');
  assert.equal(
    buildScanFilename(0, 'webp', 'Invoice 2026-0418 — Mekong Supply'),
    'Invoice 2026-0418 — Mekong Supply-page-1.webp',
  );
  assert.equal(
    buildScanFilename(2, 'png', 'bad/name:with*chars'),
    'bad-name-with-chars-page-3.png',
  );
  assert.equal(
    buildScanFilename(0, 'png', undefined, {
      customFileName: 'Khmer របាយការណ៍',
      includePageNumber: false,
    }),
    'Khmer របាយការណ៍.png',
  );
  assert.equal(
    buildScanFilename(1, 'jpg', 'receipt', { includePageNumber: true }),
    'receipt-page-2.jpg',
  );
});
