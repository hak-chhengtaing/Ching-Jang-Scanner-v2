import test from 'node:test';
import assert from 'node:assert/strict';
import { mapTesseractProgress } from './ocrEngine';

test('maps language loading status into the loading phase range', () => {
  const p = mapTesseractProgress('loading language traineddata', 0.5);
  assert.ok(p);
  assert.equal(p.status, 'loading');
  assert.ok(p.progress >= 10 && p.progress <= 60);
});

test('maps recognition status into the recognizing phase range', () => {
  const p = mapTesseractProgress('recognizing text', 0.5);
  assert.ok(p);
  assert.equal(p.status, 'recognizing');
  assert.ok(p.progress >= 25 && p.progress < 100);
});

test('maps initialization status and ignores unrelated events', () => {
  const init = mapTesseractProgress('initializing tesseract', 0.1);
  assert.equal(init?.status, 'loading');
  assert.equal(init?.progress, 15);
  assert.equal(mapTesseractProgress('image processing', 0.2), null);
});
