import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { QUICK_TOOL_LABELS, QUICK_TOOLS } from './quickTools.ts';

test('QUICK_TOOLS contains exactly 10 unique tools with distinct icon assets', () => {
  assert.equal(QUICK_TOOLS.length, 10);

  const ids = new Set(QUICK_TOOLS.map((t) => t.id));
  assert.equal(ids.size, 10, 'Tool IDs must be unique');

  const icons = new Set(QUICK_TOOLS.map((t) => t.iconSrc));
  assert.equal(icons.size, 10, 'Every tool button must use a unique illustration');
});

test('Every quick tool icon asset exists on disk', () => {
  for (const tool of QUICK_TOOLS) {
    const filePath = path.resolve(process.cwd(), 'public', tool.iconSrc.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(filePath), `Missing icon asset: ${filePath}`);
  }
});

test('Every quick tool has non-empty English and Khmer labels', () => {
  for (const tool of QUICK_TOOLS) {
    const en = QUICK_TOOL_LABELS.en[tool.labelKey];
    const km = QUICK_TOOL_LABELS.km[tool.labelKey];
    assert.ok(typeof en === 'string' && en.trim().length > 0, `Missing EN label for ${tool.id}`);
    assert.ok(typeof km === 'string' && km.trim().length > 0, `Missing KM label for ${tool.id}`);
  }
});
