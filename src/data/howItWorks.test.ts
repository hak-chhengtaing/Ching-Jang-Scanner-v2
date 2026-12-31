import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { HOW_IT_WORKS_CATEGORIES, HOW_IT_WORKS_GUIDES } from './howItWorks.ts';

const BANNED_KHMER_TERMS = ['ការជាវ', 'សញ្ញាសម្គាល់ទឹក', 'ស្គាល់អក្សរ'];

test('HOW_IT_WORKS_GUIDES covers all 18 tools (A-R) with unique IDs and codes', () => {
  assert.equal(HOW_IT_WORKS_GUIDES.length, 18);

  const ids = new Set(HOW_IT_WORKS_GUIDES.map((g) => g.id));
  assert.equal(ids.size, 18, 'Guide IDs must be unique');

  const codes = new Set(HOW_IT_WORKS_GUIDES.map((g) => g.code));
  assert.equal(codes.size, 18, 'Guide codes A-R must be unique');
});

test('Every guide references a valid category and existing image asset if specified', () => {
  const validCategories = new Set(HOW_IT_WORKS_CATEGORIES.map((c) => c.id));
  for (const guide of HOW_IT_WORKS_GUIDES) {
    assert.ok(validCategories.has(guide.category), `Invalid category for ${guide.id}`);
    if (guide.imageSrc) {
      const filePath = path.resolve(process.cwd(), 'public', guide.imageSrc.replace(/^\/+/, ''));
      assert.ok(fs.existsSync(filePath), `Missing image asset: ${filePath}`);
    }
  }
});

test('Every guide has complete EN and KM copy and uses updated Khmer terminology', () => {
  for (const guide of HOW_IT_WORKS_GUIDES) {
    assert.ok(guide.title.en.trim().length > 0);
    assert.ok(guide.title.km.trim().length > 0);
    assert.ok(guide.summary.en.trim().length > 0);
    assert.ok(guide.summary.km.trim().length > 0);
    assert.ok(guide.steps.en.length >= 4, `Expected >=4 EN steps for ${guide.id}`);
    assert.ok(guide.steps.km.length >= 4, `Expected >=4 KM steps for ${guide.id}`);

    const kmBundle = [
      guide.title.km,
      guide.summary.km,
      ...guide.steps.km,
      guide.note?.km ?? '',
      ...(guide.tags?.km ?? []),
    ].join(' ');

    for (const banned of BANNED_KHMER_TERMS) {
      assert.ok(!kmBundle.includes(banned), `Found outdated Khmer term "${banned}" in ${guide.id}`);
    }
  }
});
