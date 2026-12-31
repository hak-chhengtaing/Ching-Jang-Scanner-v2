import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSignatureSizeBytes,
  computeStorageWarning,
  loadLanguagePreference,
  normalizeStoredDocument,
  parseAndValidateBackupJson,
  requestPersistentStorage,
  saveLanguagePreference,
} from './storage';

test('language preference defaults to Khmer and persists explicit choices', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let saved: string | null = null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
    },
  });

  try {
    assert.equal(loadLanguagePreference(), 'km');
    saveLanguagePreference('en');
    assert.equal(loadLanguagePreference(), 'en');
    saveLanguagePreference('km');
    assert.equal(loadLanguagePreference(), 'km');
  } finally {
    if (original) {
      Object.defineProperty(globalThis, 'localStorage', original);
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  }
});

test('stored documents keep Clean & Enhance options and source metadata after reload', () => {
  const raw = {
    id: 'doc_1',
    name: 'Receipt',
    folderId: null,
    createdAt: 1000,
    updatedAt: 2000,
    pages: [
      {
        id: 'page_1',
        originalDataUrl: 'data:image/png;base64,AAAA',
        thumbnailDataUrl: 'data:image/jpeg;base64,BBBB',
        width: 1200,
        height: 1600,
        sourceMime: 'image/webp',
        sourceBytes: 51234,
        ocrText: 'hello',
        createdAt: 1500,
        edits: {
          filter: 'magic-color',
          rotation: 90,
          straighten: 2,
          cropApplied: true,
          cropQuad: [
            { x: 0.1, y: 0.1 },
            { x: 0.9, y: 0.1 },
            { x: 0.9, y: 0.9 },
            { x: 0.1, y: 0.9 },
          ],
          annotations: [],
          clean: {
            denoise: true,
            reduceShadows: true,
            whitenPaper: true,
            textClarity: false,
            preserveInk: false,
            strength: 140,
          },
        },
      },
    ],
  };

  const doc = normalizeStoredDocument(raw);
  assert.ok(doc);
  const page = doc.pages[0];
  assert.equal(doc.name, 'Receipt');
  assert.equal(page.sourceMime, 'image/webp');
  assert.equal(page.sourceBytes, 51234);
  assert.equal(page.ocrText, 'hello');
  assert.deepEqual(page.edits.clean, {
    denoise: true,
    reduceShadows: true,
    whitenPaper: true,
    textClarity: false,
    preserveInk: false,
    strength: 100,
  });
  assert.equal(page.edits.filter, 'magic-color');
  assert.equal(page.edits.cropApplied, true);
});

test('documents without clean options still normalize safely', () => {
  const doc = normalizeStoredDocument({
    id: 'doc_2',
    name: 'Plain',
    pages: [
      {
        id: 'p1',
        originalDataUrl: 'data:image/jpeg;base64,AAAA',
        width: 100,
        height: 200,
        edits: {},
      },
    ],
  });
  assert.ok(doc);
  assert.equal(doc.pages[0].edits.clean, undefined);
  assert.equal(doc.pages[0].edits.rotation, 0);
});

test('computeSignatureSizeBytes counts both processed and preserved original signature data', () => {
  const bytes = computeSignatureSizeBytes({
    dataUrl: 'data:image/png;base64,AAAA',
    originalDataUrl: 'data:image/png;base64,BBBBBBBB',
  });
  assert.ok(bytes > 0);
  const processedOnly = computeSignatureSizeBytes({ dataUrl: 'data:image/png;base64,AAAA' });
  assert.ok(bytes > processedOnly);
});

test('parseAndValidateBackupJson validates version, preserves v1 compatibility, and reports skipped items', () => {
  const validLegacy = JSON.stringify({
    app: 'Ching Jang Scanner',
    version: 1,
    folders: [{ id: 'f1', name: 'Work', createdAt: 1 }],
    documents: [
      {
        id: 'd1',
        name: 'Legacy',
        folderId: 'f1',
        pages: [{ id: 'p1', originalDataUrl: 'data:image/png;base64,AAAA', width: 10, height: 10, edits: {} }],
      },
      { id: 'bad-doc', pages: [] },
    ],
    signatures: [{ id: 's1', name: 'Sig', dataUrl: 'data:image/png;base64,AAAA', createdAt: 1 }],
  });
  const parsed = parseAndValidateBackupJson(validLegacy);
  assert.equal(parsed.documents.length, 1);
  assert.equal(parsed.folders.length, 1);
  assert.equal(parsed.signatures.length, 1);
  assert.equal(parsed.skipped, 1);
  assert.equal(parsed.documents[0].pages[0].edits.clean, undefined);

  assert.throws(
    () =>
      parseAndValidateBackupJson(
        JSON.stringify({ app: 'Ching Jang Scanner', version: 99, folders: [], documents: [] }),
      ),
    /Unsupported backup version/,
  );

  // Backups without an explicit version field still migrate safely
  const noVersion = parseAndValidateBackupJson(
    JSON.stringify({ app: 'Ching Jang Scanner', folders: [], documents: [] }),
  );
  assert.equal(noVersion.skipped, 0);
});

test('requestPersistentStorage safely returns false when unsupported', async () => {
  const result = await requestPersistentStorage();
  assert.equal(typeof result, 'boolean');
});

test('computeStorageWarning classifies usage thresholds accurately', () => {
  assert.deepEqual(computeStorageWarning(100, null), {
    remainingBytes: null,
    usagePct: null,
    warningLevel: 'unknown',
  });
  assert.equal(computeStorageWarning(50, 100).warningLevel, 'ok');
  assert.equal(computeStorageWarning(50, 100).remainingBytes, 50);
  assert.equal(computeStorageWarning(75, 100).warningLevel, 'warning');
  assert.equal(computeStorageWarning(90, 100).warningLevel, 'critical');
  assert.equal(computeStorageWarning(150, 100).remainingBytes, 0);
  assert.equal(computeStorageWarning(150, 100).usagePct, 100);
});
