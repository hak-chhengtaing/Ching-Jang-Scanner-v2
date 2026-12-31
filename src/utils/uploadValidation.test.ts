import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IMAGE_FILE_BYTES,
  MAX_PDF_FILE_BYTES,
  detectFileSignature,
  fileFingerprint,
  isHeicFile,
  isReadableTextBytes,
  isSupportedImageFile,
  matchesPdfSignature,
  validateConverterImageFiles,
  validateImageFilesWithSignatures,
  validateJsonBackupFile,
  validatePdfFiles,
  validateScanImageFiles,
  validateTxtFile,
} from './uploadValidation';

function makeFile(name: string, type: string, size = 1024): File {
  return new File([new Uint8Array(Math.min(size, 8))], name, { type });
}

function fakeFile(name: string, type: string, size: number): File {
  const file = { name, type, size, lastModified: 1 };
  return file as unknown as File;
}

test('accepts JPG, PNG, and WebP images for scanning', () => {
  const files = [
    fakeFile('a.jpg', 'image/jpeg', 1000),
    fakeFile('b.png', 'image/png', 1000),
    fakeFile('c.webp', 'image/webp', 2000),
  ];
  const result = validateScanImageFiles(files);
  assert.equal(result.accepted.length, 3);
  assert.equal(result.rejected.length, 0);
});

test('reports unsupported types instead of dropping them silently', () => {
  const files = [
    fakeFile('ok.png', 'image/png', 1000),
    fakeFile('anim.gif', 'image/gif', 1000),
    fakeFile('vector.svg', 'image/svg+xml', 1000),
    fakeFile('notes.pdf', 'application/pdf', 1000),
  ];
  const result = validateScanImageFiles(files);
  assert.equal(result.accepted.length, 1);
  assert.equal(result.unsupported.length, 3);
  assert.deepEqual(result.unsupported.map((f) => f.name), ['anim.gif', 'vector.svg', 'notes.pdf']);
});

test('falls back to extension when browser MIME type is blank', () => {
  assert.equal(isSupportedImageFile(fakeFile('photo.JPG', '', 100)), true);
  assert.equal(isSupportedImageFile(fakeFile('photo.png', '', 100)), true);
  assert.equal(isSupportedImageFile(fakeFile('scan.txt', '', 100)), false);
  assert.equal(isSupportedImageFile(fakeFile('photo.jpg', 'image/jpeg', 100)), true);
});

test('rejects oversized and empty files with explicit reasons', () => {
  const files = [
    fakeFile('huge.jpg', 'image/jpeg', MAX_IMAGE_FILE_BYTES + 1),
    fakeFile('empty.png', 'image/png', 0),
    fakeFile('fine.png', 'image/png', 2048),
  ];
  const result = validateScanImageFiles(files);
  assert.equal(result.accepted.length, 1);
  assert.equal(result.tooLarge.length, 1);
  assert.equal(result.rejected.find((r) => r.file.name === 'huge.jpg')?.reason, 'too-large');
  assert.equal(result.rejected.find((r) => r.file.name === 'empty.png')?.reason, 'empty');
});

test('deduplicates files already queued and within the same batch', () => {
  const existing = [fakeFile('doc.png', 'image/png', 500)];
  const files = [
    fakeFile('doc.png', 'image/png', 500),
    fakeFile('new.png', 'image/png', 900),
    fakeFile('new.png', 'image/png', 900),
  ];
  const result = validateScanImageFiles(files, existing);
  assert.equal(result.accepted.length, 1);
  assert.equal(result.duplicates.length, 2);
  assert.equal(fileFingerprint(fakeFile('Doc.PNG', 'image/png', 500)), 'doc.png::500');
});

test('converter keeps broader image support but applies size limits', () => {
  const files = [
    fakeFile('photo.tiff', 'image/tiff', 1000),
    fakeFile('photo.avif', 'image/avif', 1000),
    fakeFile('huge.bmp', 'image/bmp', MAX_IMAGE_FILE_BYTES + 10),
    fakeFile('movie.mp4', 'video/mp4', 1000),
  ];
  const result = validateConverterImageFiles(files);
  assert.deepEqual(result.accepted.map((f) => f.name), ['photo.tiff', 'photo.avif']);
  assert.equal(result.tooLarge.length, 1);
  assert.equal(result.unsupported.length, 1);
});

test('File instances are validated the same way', () => {
  const result = validateScanImageFiles([makeFile('scan.jpg', 'image/jpeg', 1024)]);
  assert.equal(result.accepted.length, 1);
});

test('detectFileSignature verifies JPEG, PNG, WebP, BMP, TIFF, HEIC, AVIF, and PDF headers', () => {
  assert.equal(detectFileSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'jpeg');
  assert.equal(
    detectFileSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'png',
  );
  assert.equal(
    detectFileSignature(new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBP')),
    'webp',
  );
  assert.equal(detectFileSignature(new Uint8Array([0x42, 0x4d, 0x00, 0x00])), 'bmp');
  assert.equal(detectFileSignature(new Uint8Array([0x49, 0x49, 0x2a, 0x00])), 'tiff');
  assert.equal(detectFileSignature(new TextEncoder().encode('\x00\x00\x00\x18ftypheic\x00\x00\x00\x00')), 'heic');
  assert.equal(detectFileSignature(new TextEncoder().encode('\x00\x00\x00\x18ftypavif\x00\x00\x00\x00')), 'avif');
  assert.equal(detectFileSignature(new TextEncoder().encode('%PDF-1.7\n')), 'pdf');
  assert.equal(matchesPdfSignature(new Uint8Array([0xef, 0xbb, 0xbf, 0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), true);
  assert.equal(detectFileSignature(new TextEncoder().encode('<html>fake</html>')), 'unknown');
});

test('isHeicFile detects HEIC/HEIF by MIME or extension', () => {
  assert.equal(isHeicFile(fakeFile('IMG_001.HEIC', 'image/heic', 500)), true);
  assert.equal(isHeicFile(fakeFile('IMG_002.heif', '', 500)), true);
  assert.equal(isHeicFile(fakeFile('photo.jpg', 'image/jpeg', 500)), false);
});

test('validateImageFilesWithSignatures rejects spoofed extensions and flags HEIC', async () => {
  const realPng = new File(
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])],
    'real.png',
    { type: 'image/png' },
  );
  const spoofedJpg = new File([new TextEncoder().encode('not-a-jpeg')], 'fake.jpg', {
    type: 'image/jpeg',
  });
  const heic = new File(
    [new TextEncoder().encode('\x00\x00\x00\x18ftypheic\x00\x00\x00\x00')],
    'iphone.heic',
    { type: 'image/heic' },
  );
  const res = await validateImageFilesWithSignatures([realPng, spoofedJpg, heic]);
  assert.deepEqual(res.accepted.map((f) => f.name), ['real.png']);
  assert.deepEqual(res.invalidSignature.map((f) => f.name), ['fake.jpg']);
  assert.deepEqual(res.heic.map((f) => f.name), ['iphone.heic']);
});

test('validatePdfFiles enforces %PDF- magic bytes and 50 MB size limit', async () => {
  const validPdf = new File([new TextEncoder().encode('%PDF-1.5\nhello')], 'ok.pdf', {
    type: 'application/pdf',
  });
  const spoofedPdf = new File([new TextEncoder().encode('PK\x03\x04zip')], 'fake.pdf', {
    type: 'application/pdf',
  });
  const hugePdf = {
    name: 'huge.pdf',
    type: 'application/pdf',
    size: MAX_PDF_FILE_BYTES + 1,
    slice: () => new Blob([new TextEncoder().encode('%PDF-1.7')]),
  } as unknown as File;

  const res = await validatePdfFiles([validPdf, spoofedPdf, hugePdf]);
  assert.deepEqual(res.accepted.map((f) => f.name), ['ok.pdf']);
  assert.deepEqual(res.invalidSignature.map((f) => f.name), ['fake.pdf']);
  assert.deepEqual(res.tooLarge.map((f) => f.name), ['huge.pdf']);
});

test('validateTxtFile accepts UTF-8 Khmer/English text and rejects binary bytes', async () => {
  assert.equal(isReadableTextBytes(new TextEncoder().encode('សួស្តី Ching Jang')), true);
  assert.equal(isReadableTextBytes(new Uint8Array([0x00, 0x01, 0x02, 0xff])), false);

  const okTxt = new File([new TextEncoder().encode('របាយការណ៍ប្រចាំខែ Report 2026')], 'note.txt', {
    type: 'text/plain',
  });
  const binTxt = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00])], 'bin.txt', {
    type: 'text/plain',
  });

  const okRes = await validateTxtFile(okTxt);
  assert.equal(okRes.ok, true);
  assert.ok(okRes.text?.includes('របាយការណ៍ប្រចាំខែ'));

  const badRes = await validateTxtFile(binTxt);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, 'unreadable-text');
});

test('validateJsonBackupFile validates JSON extension and leading brace', async () => {
  const ok = new File([JSON.stringify({ app: 'Ching Jang Scanner', documents: [] })], 'backup.json', {
    type: 'application/json',
  });
  const bad = new File(['not json at all'], 'bad.json', { type: 'application/json' });
  assert.equal((await validateJsonBackupFile(ok)).ok, true);
  const badRes = await validateJsonBackupFile(bad);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, 'invalid-signature');
});
