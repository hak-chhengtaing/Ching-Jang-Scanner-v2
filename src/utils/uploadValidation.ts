export const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_FILE_MB = Math.round(MAX_IMAGE_FILE_BYTES / (1024 * 1024));

export const SCAN_IMAGE_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'] as const;
export const SCAN_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
const SCAN_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

export const CONVERTER_IMAGE_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/avif',
  'image/tiff',
] as const;
const CONVERTER_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|bmp|avif|tiff?)$/i;

export interface FileIdentity {
  name: string;
  size: number;
}

export type UploadRejectReason = 'unsupported-type' | 'too-large' | 'empty' | 'duplicate';

export interface RejectedUpload {
  file: File;
  reason: UploadRejectReason;
}

export interface UploadValidationResult {
  accepted: File[];
  rejected: RejectedUpload[];
  unsupported: File[];
  tooLarge: File[];
  duplicates: File[];
}

export interface ImageValidationOptions {
  /** Files already queued so re-selected duplicates can be skipped. */
  existing?: FileIdentity[];
  maxBytes?: number;
  allowedMimes?: readonly string[];
  extensionPattern?: RegExp;
}

export function formatFileSizeMb(bytes: number): number {
  return Math.max(1, Math.round(bytes / (1024 * 1024)));
}

/**
 * Checks the browser-provided MIME type first and only falls back to the file
 * extension when the MIME type is missing (some mobile browsers leave it blank).
 */
export function isSupportedImageFile(
  file: Pick<File, 'type' | 'name'>,
  allowedMimes: readonly string[] = SCAN_IMAGE_MIMES,
  extensionPattern: RegExp = SCAN_IMAGE_EXTENSIONS,
): boolean {
  const type = (file.type || '').toLowerCase();
  if (type) return allowedMimes.includes(type);
  return extensionPattern.test(file.name || '');
}

export function fileFingerprint(file: FileIdentity): string {
  return `${file.name.trim().toLowerCase()}::${file.size}`;
}

/**
 * Validate a batch of image files against type, size, empty-file, and duplicate
 * rules. Never throws; rejected files are reported with a reason so the UI can
 * tell the user exactly what was skipped instead of failing silently.
 */
export function validateImageFiles(
  files: File[],
  options: ImageValidationOptions = {},
): UploadValidationResult {
  const maxBytes = options.maxBytes ?? MAX_IMAGE_FILE_BYTES;
  const existing = options.existing ?? [];
  const seen = new Set(existing.map(fileFingerprint));
  const accepted: File[] = [];
  const rejected: RejectedUpload[] = [];
  const unsupported: File[] = [];
  const tooLarge: File[] = [];
  const duplicates: File[] = [];

  for (const file of files) {
    if (!isSupportedImageFile(file, options.allowedMimes, options.extensionPattern)) {
      unsupported.push(file);
      rejected.push({ file, reason: 'unsupported-type' });
      continue;
    }
    if (file.size <= 0) {
      rejected.push({ file, reason: 'empty' });
      continue;
    }
    if (file.size > maxBytes) {
      tooLarge.push(file);
      rejected.push({ file, reason: 'too-large' });
      continue;
    }
    const fingerprint = fileFingerprint(file);
    if (seen.has(fingerprint)) {
      duplicates.push(file);
      rejected.push({ file, reason: 'duplicate' });
      continue;
    }
    seen.add(fingerprint);
    accepted.push(file);
  }

  return { accepted, rejected, unsupported, tooLarge, duplicates };
}

export function validateScanImageFiles(
  files: File[],
  existing: FileIdentity[] = [],
  maxBytes: number = MAX_IMAGE_FILE_BYTES,
): UploadValidationResult {
  return validateImageFiles(files, { existing, maxBytes });
}

export function validateConverterImageFiles(
  files: File[],
  existing: FileIdentity[] = [],
  maxBytes: number = MAX_IMAGE_FILE_BYTES,
): UploadValidationResult {
  return validateImageFiles(files, {
    existing,
    maxBytes,
    allowedMimes: CONVERTER_IMAGE_MIMES,
    extensionPattern: CONVERTER_IMAGE_EXTENSIONS,
  });
}

/**
 * 50 MB PDF limit: PDF.js + pdf-lib keep full decoded buffers in browser RAM;
 * larger PDFs frequently crash mobile Safari/Chrome tabs.
 */
export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_PDF_FILE_MB = Math.round(MAX_PDF_FILE_BYTES / (1024 * 1024));

/** 5 MB plain-text limit for client-side TXT-to-PDF conversion. */
export const MAX_TXT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TXT_FILE_MB = Math.round(MAX_TXT_FILE_BYTES / (1024 * 1024));

/** 64 MB JSON backup limit. */
export const MAX_BACKUP_FILE_BYTES = 64 * 1024 * 1024;

export const HEIC_MIMES = ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'] as const;
export const HEIC_EXTENSIONS = /\.(heic|heif)$/i;
export const TXT_ACCEPT = '.txt,text/plain';
export const PDF_ACCEPT = 'application/pdf,.pdf';
export const JSON_ACCEPT = 'application/json,.json';

export type DetectedFileSignature =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'pdf'
  | 'bmp'
  | 'tiff'
  | 'avif'
  | 'heic'
  | 'unknown';

export type ExtendedRejectReason =
  | UploadRejectReason
  | 'heic-unsupported'
  | 'invalid-signature'
  | 'unreadable-text';

export interface ExtendedRejectedUpload {
  file: File;
  reason: ExtendedRejectReason;
}

export interface ExtendedValidationResult {
  accepted: File[];
  rejected: ExtendedRejectedUpload[];
  unsupported: File[];
  heic: File[];
  tooLarge: File[];
  empty: File[];
  duplicates: File[];
  invalidSignature: File[];
}

export function isHeicFile(file: Pick<File, 'type' | 'name'>): boolean {
  const type = (file.type || '').toLowerCase();
  if ((HEIC_MIMES as readonly string[]).includes(type)) return true;
  return HEIC_EXTENSIONS.test(file.name || '');
}

export function matchesJpegSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function matchesPngSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

export function matchesWebpSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

export function matchesBmpSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d;
}

export function matchesTiffSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const le = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a;
  return le || be;
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

export function detectFtypBrand(bytes: Uint8Array): 'heic' | 'avif' | null {
  if (bytes.length < 12) return null;
  if (readAscii(bytes, 4, 4) !== 'ftyp') return null;
  const brandSlice = readAscii(bytes, 8, Math.min(24, bytes.length - 8)).toLowerCase();
  if (/heic|heix|hevc|hevx|mif1|msf1/.test(brandSlice)) return 'heic';
  if (/avif|avis/.test(brandSlice)) return 'avif';
  return null;
}

/**
 * Check `%PDF-` signature within the first 1024 bytes, allowing an optional
 * UTF-8 BOM and leading ASCII whitespace per PDF spec tolerances.
 */
export function matchesPdfSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  let offset = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  }
  const limit = Math.min(bytes.length - 5, 1024);
  while (offset <= limit) {
    const b = bytes[offset];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d || b === 0x0c) {
      offset++;
      continue;
    }
    break;
  }
  if (offset > limit) return false;
  return (
    bytes[offset] === 0x25 && // %
    bytes[offset + 1] === 0x50 && // P
    bytes[offset + 2] === 0x44 && // D
    bytes[offset + 3] === 0x46 && // F
    bytes[offset + 4] === 0x2d // -
  );
}

export function detectFileSignature(bytes: Uint8Array): DetectedFileSignature {
  if (matchesPdfSignature(bytes)) return 'pdf';
  if (matchesJpegSignature(bytes)) return 'jpeg';
  if (matchesPngSignature(bytes)) return 'png';
  if (matchesWebpSignature(bytes)) return 'webp';
  if (matchesBmpSignature(bytes)) return 'bmp';
  if (matchesTiffSignature(bytes)) return 'tiff';
  const ftyp = detectFtypBrand(bytes);
  if (ftyp) return ftyp;
  return 'unknown';
}

/** Verify uploaded bytes look like readable UTF-8 text (reject binary payloads). */
export function isReadableTextBytes(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  // Reject NUL bytes (except UTF-16 BOM which we explicitly avoid silently misreading)
  for (let i = 0; i < Math.min(bytes.length, 4096); i++) {
    if (bytes[i] === 0x00) return false;
  }
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    decoder.decode(bytes);
    return true;
  } catch {
    return false;
  }
}

async function readFileHeaderBytes(file: File, maxHeaderBytes = 1024): Promise<Uint8Array> {
  const slice = file.slice(0, Math.min(file.size, maxHeaderBytes));
  const buf = await slice.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Header-only async image validation verifying actual file signatures without
 * loading entire multi-megabyte files into memory.
 */
export async function validateImageFilesWithSignatures(
  files: File[],
  options: ImageValidationOptions & { allowConverterFormats?: boolean } = {},
): Promise<ExtendedValidationResult> {
  const maxBytes = options.maxBytes ?? MAX_IMAGE_FILE_BYTES;
  const allowedMimes = options.allowConverterFormats
    ? CONVERTER_IMAGE_MIMES
    : options.allowedMimes ?? SCAN_IMAGE_MIMES;
  const extensionPattern = options.allowConverterFormats
    ? CONVERTER_IMAGE_EXTENSIONS
    : options.extensionPattern ?? SCAN_IMAGE_EXTENSIONS;
  const allowedSigs = new Set<DetectedFileSignature>(
    options.allowConverterFormats
      ? ['jpeg', 'png', 'webp', 'bmp', 'tiff', 'avif']
      : ['jpeg', 'png', 'webp'],
  );

  const seen = new Set((options.existing ?? []).map(fileFingerprint));
  const result: ExtendedValidationResult = {
    accepted: [],
    rejected: [],
    unsupported: [],
    heic: [],
    tooLarge: [],
    empty: [],
    duplicates: [],
    invalidSignature: [],
  };

  for (const file of files) {
    if (isHeicFile(file)) {
      result.heic.push(file);
      result.rejected.push({ file, reason: 'heic-unsupported' });
      continue;
    }
    if (file.size <= 0) {
      result.empty.push(file);
      result.rejected.push({ file, reason: 'empty' });
      continue;
    }
    if (file.size > maxBytes) {
      result.tooLarge.push(file);
      result.rejected.push({ file, reason: 'too-large' });
      continue;
    }
    const fingerprint = fileFingerprint(file);
    if (seen.has(fingerprint)) {
      result.duplicates.push(file);
      result.rejected.push({ file, reason: 'duplicate' });
      continue;
    }
    if (!isSupportedImageFile(file, allowedMimes, extensionPattern)) {
      // Peek header in case a mobile browser mislabeled a HEIC file
      const header = await readFileHeaderBytes(file, 64);
      if (detectFileSignature(header) === 'heic') {
        result.heic.push(file);
        result.rejected.push({ file, reason: 'heic-unsupported' });
      } else {
        result.unsupported.push(file);
        result.rejected.push({ file, reason: 'unsupported-type' });
      }
      continue;
    }

    const header = await readFileHeaderBytes(file, 64);
    const sig = detectFileSignature(header);
    if (sig === 'heic') {
      result.heic.push(file);
      result.rejected.push({ file, reason: 'heic-unsupported' });
      continue;
    }
    if (!allowedSigs.has(sig)) {
      result.invalidSignature.push(file);
      result.rejected.push({ file, reason: 'invalid-signature' });
      continue;
    }

    seen.add(fingerprint);
    result.accepted.push(file);
  }

  return result;
}

/**
 * Header-only async PDF validation (empty, size limit, duplicate, `%PDF-` magic bytes).
 */
export async function validatePdfFiles(
  files: File[],
  options: { existing?: FileIdentity[]; maxBytes?: number } = {},
): Promise<ExtendedValidationResult> {
  const maxBytes = options.maxBytes ?? MAX_PDF_FILE_BYTES;
  const seen = new Set((options.existing ?? []).map(fileFingerprint));
  const result: ExtendedValidationResult = {
    accepted: [],
    rejected: [],
    unsupported: [],
    heic: [],
    tooLarge: [],
    empty: [],
    duplicates: [],
    invalidSignature: [],
  };

  for (const file of files) {
    if (file.size <= 0) {
      result.empty.push(file);
      result.rejected.push({ file, reason: 'empty' });
      continue;
    }
    if (file.size > maxBytes) {
      result.tooLarge.push(file);
      result.rejected.push({ file, reason: 'too-large' });
      continue;
    }
    const fingerprint = fileFingerprint(file);
    if (seen.has(fingerprint)) {
      result.duplicates.push(file);
      result.rejected.push({ file, reason: 'duplicate' });
      continue;
    }
    const header = await readFileHeaderBytes(file, 1024);
    if (!matchesPdfSignature(header)) {
      const looksLikePdfName =
        file.type.toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (looksLikePdfName) {
        result.invalidSignature.push(file);
        result.rejected.push({ file, reason: 'invalid-signature' });
      } else {
        result.unsupported.push(file);
        result.rejected.push({ file, reason: 'unsupported-type' });
      }
      continue;
    }
    seen.add(fingerprint);
    result.accepted.push(file);
  }

  return result;
}

export interface SingleFileValidationOutcome {
  ok: boolean;
  reason?: ExtendedRejectReason;
  text?: string;
}

/** Validate a plain-text `.txt` upload and return decoded UTF-8 text when valid. */
export async function validateTxtFile(
  file: File,
  maxBytes: number = MAX_TXT_FILE_BYTES,
): Promise<SingleFileValidationOutcome> {
  const mime = (file.type || '').toLowerCase();
  const extOk = /\.(txt|md|csv|log)$/i.test(file.name || '');
  const mimeOk = mime === 'text/plain' || mime === '';
  if (!extOk && !mimeOk) {
    return { ok: false, reason: 'unsupported-type' };
  }
  if (file.size <= 0) return { ok: false, reason: 'empty' };
  if (file.size > maxBytes) return { ok: false, reason: 'too-large' };

  const sample = await readFileHeaderBytes(file, 4096);
  if (!isReadableTextBytes(sample)) {
    return { ok: false, reason: 'unreadable-text' };
  }
  try {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!isReadableTextBytes(bytes)) return { ok: false, reason: 'unreadable-text' };
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return { ok: true, text };
  } catch {
    return { ok: false, reason: 'unreadable-text' };
  }
}

/** Validate a JSON backup file before loading its entire payload. */
export async function validateJsonBackupFile(
  file: File,
  maxBytes: number = MAX_BACKUP_FILE_BYTES,
): Promise<SingleFileValidationOutcome> {
  const mime = (file.type || '').toLowerCase();
  const okType = mime === 'application/json' || mime === 'text/json' || /\.json$/i.test(file.name || '');
  if (!okType) return { ok: false, reason: 'unsupported-type' };
  if (file.size <= 0) return { ok: false, reason: 'empty' };
  if (file.size > maxBytes) return { ok: false, reason: 'too-large' };

  const header = await readFileHeaderBytes(file, 64);
  const textStart = new TextDecoder('utf-8', { fatal: false }).decode(header).replace(/^\uFEFF/, '').trimStart();
  if (!textStart.startsWith('{')) return { ok: false, reason: 'invalid-signature' };
  return { ok: true };
}

