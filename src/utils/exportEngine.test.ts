import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectMobileBrowserPlatform,
  estimateExportImageBytes,
  sanitizeExportFileName,
  stripFileExtension,
} from './exportEngine';

test('stripFileExtension strips only the trailing extension', () => {
  assert.equal(stripFileExtension('invoice.2026.pdf'), 'invoice.2026');
  assert.equal(stripFileExtension('ឯកសារ.png'), 'ឯកសារ');
  assert.equal(stripFileExtension('no-extension'), 'no-extension');
});

test('sanitizeExportFileName removes illegal characters and keeps Unicode Khmer names', () => {
  assert.equal(sanitizeExportFileName('bad/name:with*chars?.pdf'), 'bad-name-with-chars.pdf');
  assert.equal(sanitizeExportFileName('របាយការណ៍ ២០២៦'), 'របាយការណ៍ ២០២៦');
  assert.equal(sanitizeExportFileName('   '), 'ching-jang-export');
});

test('detectMobileBrowserPlatform distinguishes iOS Safari, iOS Chrome, iPad, Android, and Desktop', () => {
  assert.equal(
    detectMobileBrowserPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    ),
    'ios-safari',
  );
  assert.equal(
    detectMobileBrowserPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/130.0.0.0 Mobile/15E148 Safari/604.1',
    ),
    'ios-chrome',
  );
  assert.equal(
    detectMobileBrowserPlatform(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
    ),
    'android',
  );
  assert.equal(
    detectMobileBrowserPlatform(
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
    ),
    'ipad',
  );
  assert.equal(
    detectMobileBrowserPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    ),
    'desktop',
  );
});

test('estimateExportImageBytes produces positive monotonic estimates for JPEG quality', () => {
  const low = estimateExportImageBytes(2000, 1500, 'image/jpeg', 0.4);
  const high = estimateExportImageBytes(2000, 1500, 'image/jpeg', 0.95);
  const png = estimateExportImageBytes(2000, 1500, 'image/png', 0.9);
  assert.ok(low > 0);
  assert.ok(high > low);
  assert.ok(png > low);
});
