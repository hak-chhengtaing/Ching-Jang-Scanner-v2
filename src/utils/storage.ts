import Dexie, { type EntityTable } from 'dexie';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CLEAN_OPTIONS,
  DEFAULT_EDIT_STATE,
  FULL_QUAD,
  type AnnotationItem,
  type AppLanguage,
  type CropPreset,
  type CropQuad,
  type DocumentCleanOptions,
  type DocumentFolder,
  type FilterPreset,
  type ImageAdjustments,
  type PageEditState,
  type SavedSignature,
  type ScanDocument,
  type ScannedPage,
  type ThemeMode,
} from '../types/scanner';
import { estimateDataUrlBytes } from './canvasEngine';

class ChingJangScannerDB extends Dexie {
  documents!: EntityTable<ScanDocument, 'id'>;
  folders!: EntityTable<DocumentFolder, 'id'>;
  signatures!: EntityTable<SavedSignature, 'id'>;

  constructor() {
    super('ChingJangScannerDB');
    this.version(1).stores({
      documents: 'id, name, folderId, createdAt, updatedAt',
      folders: 'id, name, createdAt',
      signatures: 'id, name, createdAt',
    });
  }
}

export const db = new ChingJangScannerDB();

const PREF_LANG_KEY = 'cj_scanner_lang';
const PREF_THEME_KEY = 'cj_scanner_theme';
const PREF_SEEDED_KEY = 'cj_scanner_seeded_v1';

export function loadLanguagePreference(): AppLanguage {
  try {
    const saved = localStorage.getItem(PREF_LANG_KEY);
    if (saved === 'km' || saved === 'en') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'km';
}

export function saveLanguagePreference(lang: AppLanguage): void {
  try {
    localStorage.setItem(PREF_LANG_KEY, lang);
  } catch {
    // Ignore
  }
}

export function loadThemePreference(): ThemeMode {
  try {
    const saved = localStorage.getItem(PREF_THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // Ignore
  }
  return 'light';
}

export function saveThemePreference(theme: ThemeMode): void {
  try {
    localStorage.setItem(PREF_THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function wasSeeded(): boolean {
  try {
    return localStorage.getItem(PREF_SEEDED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markSeeded(): void {
  try {
    localStorage.setItem(PREF_SEEDED_KEY, '1');
  } catch {
    // Ignore
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:image/');
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const VALID_ROTATIONS = [0, 90, 180, 270];
const ANNOTATION_TYPES: AnnotationItem['type'][] = [
  'pen',
  'highlighter',
  'text',
  'rect',
  'signature',
  'watermark',
];

function normalizeCropQuad(raw: unknown): CropQuad {
  const fallback = (): CropQuad => FULL_QUAD.map((p) => ({ ...p })) as CropQuad;
  if (!Array.isArray(raw) || raw.length !== 4) return fallback();
  const points = raw.map((entry) => {
    const rec = asRecord(entry);
    if (!rec) return null;
    const x = finiteNumber(rec.x, NaN);
    const y = finiteNumber(rec.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  });
  if (points.some((p) => p === null)) return fallback();
  return points as CropQuad;
}

function normalizeAdjustments(raw: Record<string, unknown> | null): ImageAdjustments {
  const result: ImageAdjustments = { ...DEFAULT_ADJUSTMENTS };
  if (!raw) return result;
  for (const key of Object.keys(DEFAULT_ADJUSTMENTS) as Array<keyof ImageAdjustments>) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      result[key] = value;
    }
  }
  return result;
}

function normalizeCleanOptions(raw: unknown): DocumentCleanOptions | undefined {
  const rec = asRecord(raw);
  if (!rec) return undefined;
  return {
    denoise: rec.denoise === true,
    reduceShadows: rec.reduceShadows === true,
    whitenPaper: rec.whitenPaper === true,
    textClarity: rec.textClarity === true,
    preserveInk: rec.preserveInk !== false,
    strength: Math.min(100, Math.max(0, finiteNumber(rec.strength, DEFAULT_CLEAN_OPTIONS.strength))),
  };
}

function normalizeAnnotations(raw: unknown): AnnotationItem[] {
  if (!Array.isArray(raw)) return [];
  const items: AnnotationItem[] = [];
  for (const entry of raw) {
    const rec = asRecord(entry);
    if (!rec || !isNonEmptyString(rec.id)) continue;
    const type = ANNOTATION_TYPES.includes(rec.type as AnnotationItem['type'])
      ? (rec.type as AnnotationItem['type'])
      : 'text';
    items.push({
      ...(rec as unknown as AnnotationItem),
      id: rec.id,
      type,
    });
  }
  return items;
}

function normalizePage(raw: unknown, fallbackId: string): ScannedPage | null {
  const rec = asRecord(raw);
  if (!rec || !isImageDataUrl(rec.originalDataUrl)) return null;
  const editsRec = asRecord(rec.edits);
  const rotation = Number(editsRec?.rotation);
  const edits: PageEditState = {
    filter: typeof editsRec?.filter === 'string'
      ? (editsRec.filter as FilterPreset)
      : DEFAULT_EDIT_STATE.filter,
    adjustments: normalizeAdjustments(editsRec ? asRecord(editsRec.adjustments) : null),
    rotation: VALID_ROTATIONS.includes(rotation) ? rotation : DEFAULT_EDIT_STATE.rotation,
    straighten: finiteNumber(editsRec?.straighten, DEFAULT_EDIT_STATE.straighten),
    flipH: editsRec?.flipH === true,
    flipV: editsRec?.flipV === true,
    backgroundColor: typeof editsRec?.backgroundColor === 'string'
      ? editsRec.backgroundColor
      : DEFAULT_EDIT_STATE.backgroundColor,
    cropQuad: normalizeCropQuad(editsRec?.cropQuad),
    cropApplied: editsRec?.cropApplied === true,
    cropPreset: typeof editsRec?.cropPreset === 'string'
      ? (editsRec.cropPreset as CropPreset)
      : DEFAULT_EDIT_STATE.cropPreset,
    annotations: normalizeAnnotations(editsRec?.annotations),
  };
  const clean = normalizeCleanOptions(editsRec?.clean);
  if (clean) edits.clean = clean;
  const page: ScannedPage = {
    id: isNonEmptyString(rec.id) ? rec.id : fallbackId,
    originalDataUrl: rec.originalDataUrl,
    thumbnailDataUrl: isImageDataUrl(rec.thumbnailDataUrl) ? rec.thumbnailDataUrl : rec.originalDataUrl,
    width: finiteNumber(rec.width, 1) > 0 ? finiteNumber(rec.width, 1) : 1,
    height: finiteNumber(rec.height, 1) > 0 ? finiteNumber(rec.height, 1) : 1,
    edits,
    createdAt: finiteNumber(rec.createdAt, Date.now()),
  };
  if (typeof rec.ocrText === 'string') page.ocrText = rec.ocrText;
  if (typeof rec.sourceMime === 'string') page.sourceMime = rec.sourceMime;
  if (typeof rec.sourceBytes === 'number' && Number.isFinite(rec.sourceBytes) && rec.sourceBytes >= 0) {
    page.sourceBytes = rec.sourceBytes;
  }
  return page;
}

export function normalizeStoredDocument(raw: unknown): ScanDocument | null {
  const rec = asRecord(raw);
  if (!rec || !isNonEmptyString(rec.id)) return null;
  const rawPages = Array.isArray(rec.pages) ? rec.pages : [];
  const pages = rawPages
    .map((p, index) => normalizePage(p, `${rec.id}-page-${index + 1}`))
    .filter((p): p is ScannedPage => p !== null);
  if (pages.length === 0) return null;
  const now = Date.now();
  const createdAt = finiteNumber(rec.createdAt, now);
  const doc: ScanDocument = {
    id: rec.id,
    name: isNonEmptyString(rec.name) ? rec.name.slice(0, 200) : 'Untitled document',
    folderId: isNonEmptyString(rec.folderId) ? rec.folderId : null,
    pages,
    createdAt,
    updatedAt: finiteNumber(rec.updatedAt, createdAt),
    sizeBytes: 0,
  };
  doc.sizeBytes = computeDocumentSizeBytes(doc);
  return doc;
}

function normalizeFolder(raw: unknown): DocumentFolder | null {
  const rec = asRecord(raw);
  if (!rec || !isNonEmptyString(rec.id)) return null;
  return {
    id: rec.id,
    name: isNonEmptyString(rec.name) ? rec.name.slice(0, 120) : 'Folder',
    createdAt: finiteNumber(rec.createdAt, Date.now()),
  };
}

function normalizeSignature(raw: unknown): SavedSignature | null {
  const rec = asRecord(raw);
  if (!rec || !isNonEmptyString(rec.id) || !isImageDataUrl(rec.dataUrl)) return null;
  const sig: SavedSignature = {
    id: rec.id,
    name: isNonEmptyString(rec.name) ? rec.name.slice(0, 120) : 'Signature',
    dataUrl: rec.dataUrl,
    createdAt: finiteNumber(rec.createdAt, Date.now()),
  };
  if (isImageDataUrl(rec.originalDataUrl)) sig.originalDataUrl = rec.originalDataUrl;
  if (typeof rec.color === 'string') sig.color = rec.color;
  if (rec.bgRemoved === true) sig.bgRemoved = true;
  if (typeof rec.bgThreshold === 'number' && Number.isFinite(rec.bgThreshold)) {
    sig.bgThreshold = rec.bgThreshold;
  }
  return sig;
}

export function computeDocumentSizeBytes(doc: Pick<ScanDocument, 'pages'>): number {
  let total = 0;
  for (const p of doc.pages ?? []) {
    total += estimateDataUrlBytes(p.originalDataUrl ?? '');
    total += estimateDataUrlBytes(p.thumbnailDataUrl ?? '');
  }
  return total;
}

export async function saveDocument(doc: ScanDocument): Promise<void> {
  const updated: ScanDocument = {
    ...doc,
    sizeBytes: computeDocumentSizeBytes(doc),
    updatedAt: Date.now(),
  };
  await db.documents.put(updated);
}

export async function getAllDocuments(): Promise<ScanDocument[]> {
  const rows = await db.documents.orderBy('updatedAt').reverse().toArray();
  return rows
    .map((row) => normalizeStoredDocument(row))
    .filter((doc): doc is ScanDocument => doc !== null);
}

export async function deleteDocument(id: string): Promise<void> {
  await db.documents.delete(id);
}

export async function getAllFolders(): Promise<DocumentFolder[]> {
  const rows = await db.folders.orderBy('createdAt').toArray();
  return rows
    .map((row) => normalizeFolder(row))
    .filter((folder): folder is DocumentFolder => folder !== null);
}

export async function saveFolder(folder: DocumentFolder): Promise<void> {
  await db.folders.put(folder);
}

export async function deleteFolderAndUnfileDocs(folderId: string): Promise<void> {
  await db.transaction('rw', db.documents, db.folders, async () => {
    const docs = await db.documents.where('folderId').equals(folderId).toArray();
    for (const d of docs) {
      await db.documents.put({ ...d, folderId: null });
    }
    await db.folders.delete(folderId);
  });
}

export async function getAllSignatures(): Promise<SavedSignature[]> {
  const rows = await db.signatures.orderBy('createdAt').reverse().toArray();
  return rows
    .map((row) => normalizeSignature(row))
    .filter((sig): sig is SavedSignature => sig !== null);
}

export async function saveSignature(sig: SavedSignature): Promise<void> {
  await db.signatures.put(sig);
}

export async function deleteSignature(id: string): Promise<void> {
  await db.signatures.delete(id);
}

export function computeSignatureSizeBytes(sig: Pick<SavedSignature, 'dataUrl' | 'originalDataUrl'>): number {
  return estimateDataUrlBytes(sig.dataUrl ?? '') + estimateDataUrlBytes(sig.originalDataUrl ?? '');
}

export type StorageWarningLevel = 'ok' | 'warning' | 'critical' | 'unknown';

export interface StorageStats {
  dbBytes: number;
  quotaBytes: number | null;
  usageBytes: number | null;
  remainingBytes: number | null;
  usagePct: number | null;
  warningLevel: StorageWarningLevel;
  docCount: number;
  pageCount: number;
}

export function computeStorageWarning(
  usedBytes: number,
  quotaBytes: number | null,
): { remainingBytes: number | null; usagePct: number | null; warningLevel: StorageWarningLevel } {
  if (!quotaBytes || quotaBytes <= 0) {
    return { remainingBytes: null, usagePct: null, warningLevel: 'unknown' };
  }
  const safeUsed = Math.max(0, usedBytes);
  const usagePct = Math.min(100, (safeUsed / quotaBytes) * 100);
  const remainingBytes = Math.max(0, quotaBytes - safeUsed);
  const warningLevel: StorageWarningLevel =
    usagePct >= 90 ? 'critical' : usagePct >= 75 ? 'warning' : 'ok';
  return { remainingBytes, usagePct, warningLevel };
}

export async function getStorageStats(): Promise<StorageStats> {
  const [docs, sigs] = await Promise.all([getAllDocuments(), getAllSignatures()]);
  const docBytes = docs.reduce((s, d) => s + d.sizeBytes, 0);
  const sigBytes = sigs.reduce((s, sig) => s + computeSignatureSizeBytes(sig), 0);
  const dbBytes = docBytes + sigBytes;
  const pageCount = docs.reduce((s, d) => s + d.pages.length, 0);

  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      quotaBytes = est.quota ?? null;
      usageBytes = est.usage ?? null;
    }
  } catch {
    // Ignore estimate failure
  }

  const effectiveUsed = usageBytes ?? dbBytes;
  const { remainingBytes, usagePct, warningLevel } = computeStorageWarning(
    effectiveUsed,
    quotaBytes,
  );

  return {
    dbBytes,
    quotaBytes,
    usageBytes,
    remainingBytes,
    usagePct,
    warningLevel,
    docCount: docs.length,
    pageCount,
  };
}

/** Ask the browser to persist IndexedDB data when supported (best-effort, never throws). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return false;
    }
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export interface BackupPayload {
  app: 'Ching Jang Scanner';
  version: 1;
  exportedAt: string;
  folders: DocumentFolder[];
  documents: ScanDocument[];
  signatures: SavedSignature[];
}

export interface RestoreBackupResult {
  documents: number;
  folders: number;
  signatures: number;
  skipped: number;
}

export async function buildBackupJson(): Promise<string> {
  const [folders, documents, signatures] = await Promise.all([
    getAllFolders(),
    getAllDocuments(),
    getAllSignatures(),
  ]);

  const payload: BackupPayload = {
    app: 'Ching Jang Scanner',
    version: 1,
    exportedAt: new Date().toISOString(),
    folders,
    documents,
    signatures,
  };

  return JSON.stringify(payload);
}

/** Validate and normalize parsed backup JSON without touching IndexedDB (pure, testable). */
export function parseAndValidateBackupJson(jsonText: string): {
  documents: ScanDocument[];
  folders: DocumentFolder[];
  signatures: SavedSignature[];
  skipped: number;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid backup JSON');
  }

  const root = asRecord(parsed);
  if (
    !root ||
    root.app !== 'Ching Jang Scanner' ||
    !Array.isArray(root.documents) ||
    !Array.isArray(root.folders)
  ) {
    throw new Error('Invalid backup structure');
  }

  if (root.version !== undefined && root.version !== 1) {
    throw new Error('Unsupported backup version');
  }

  const rawDocs = root.documents;
  const rawFolders = root.folders;
  const rawSigs = Array.isArray(root.signatures) ? root.signatures : [];

  const documents = rawDocs.map(normalizeStoredDocument).filter((d): d is ScanDocument => d !== null);
  const folders = rawFolders.map(normalizeFolder).filter((f): f is DocumentFolder => f !== null);
  const signatures = rawSigs.map(normalizeSignature).filter((s): s is SavedSignature => s !== null);
  const skipped =
    rawDocs.length - documents.length +
    (rawFolders.length - folders.length) +
    (rawSigs.length - signatures.length);

  if (documents.length === 0 && folders.length === 0 && signatures.length === 0 && skipped > 0) {
    throw new Error('No valid records in backup');
  }

  return { documents, folders, signatures, skipped };
}

export async function restoreBackupJson(jsonText: string): Promise<RestoreBackupResult> {
  const { documents, folders, signatures, skipped } = parseAndValidateBackupJson(jsonText);

  await db.transaction('rw', db.documents, db.folders, db.signatures, async () => {
    if (folders.length > 0) await db.folders.bulkPut(folders);
    if (documents.length > 0) await db.documents.bulkPut(documents);
    if (signatures.length > 0) await db.signatures.bulkPut(signatures);
  });

  return {
    documents: documents.length,
    folders: folders.length,
    signatures: signatures.length,
    skipped,
  };
}

export async function clearAllLocalData(): Promise<void> {
  await db.transaction('rw', db.documents, db.folders, db.signatures, async () => {
    await db.documents.clear();
    await db.folders.clear();
    await db.signatures.clear();
  });
  markSeeded();
}
