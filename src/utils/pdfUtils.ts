import type { PdfCompression } from '../types/scanner';

/**
 * Parse a human-friendly page range string such as "1-3, 5, 7-9"
 * into unique 0-based page indices bounded by [0, totalPages - 1].
 */
export function parsePageRanges(rangeStr: string, totalPages: number): number[] {
  if (!rangeStr || totalPages <= 0) return [];
  const cleaned = rangeStr.trim();
  if (!cleaned) return [];

  const result: number[] = [];
  const seen = new Set<number>();
  const parts = cleaned.split(/[\s,;]+/).filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const segs = part.split('-');
      if (segs.length !== 2) return [];
      const start = Number.parseInt(segs[0], 10);
      const end = Number.parseInt(segs[1], 10);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      if (lo < 1 || hi > totalPages) return [];
      for (let p = lo; p <= hi; p++) {
        if (!seen.has(p - 1)) {
          seen.add(p - 1);
          result.push(p - 1);
        }
      }
    } else {
      const pageNum = Number.parseInt(part, 10);
      if (!Number.isFinite(pageNum) || pageNum < 1 || pageNum > totalPages) {
        return [];
      }
      if (!seen.has(pageNum - 1)) {
        seen.add(pageNum - 1);
        result.push(pageNum - 1);
      }
    }
  }

  return result;
}

/** Map compression level preset to JPEG quality and target DPI. */
export function getCompressionPreset(level: PdfCompression): {
  quality: number;
  dpi: number;
  maxEdgePx: number;
} {
  switch (level) {
    case 'low':
      return { quality: 0.92, dpi: 240, maxEdgePx: 2600 };
    case 'high':
      return { quality: 0.56, dpi: 110, maxEdgePx: 1200 };
    case 'medium':
    default:
      return { quality: 0.78, dpi: 160, maxEdgePx: 1800 };
  }
}

/** Estimate exported PDF file size in bytes from page count, quality, and DPI. */
export function estimatePdfSizeBytes(
  pageCount: number,
  quality: number,
  dpi: number,
  sourceTotalBytes?: number,
): number {
  if (pageCount <= 0) return 0;
  const dpiFactor = Math.pow(dpi / 150, 1.75);
  const qualityFactor = 0.25 + quality * 0.95;
  const perPageBytes = Math.round(145000 * dpiFactor * qualityFactor);
  const heuristic = pageCount * perPageBytes + 8192;

  if (sourceTotalBytes && sourceTotalBytes > 0) {
    const scaled = sourceTotalBytes * qualityFactor * Math.min(1.15, dpiFactor * 0.85);
    return Math.round(Math.max(12288, (heuristic + scaled) / 2));
  }

  return Math.max(10240, heuristic);
}

/** Format byte count cleanly for UI display. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val < 10 && exp > 0 ? val.toFixed(1) : Math.round(val)} ${units[exp]}`;
}

/** Sanitize a string for safe file downloads. */
export function sanitizeFilename(name: string, fallback = 'ching-jang-document'): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

/** Cap the rendered page edge by both the requested DPI edge and the compression preset ceiling. */
export function resolveEffectiveExportEdge(maxEdge: number, presetMaxEdgePx: number): number {
  return Math.min(maxEdge, presetMaxEdgePx);
}

/** Return true when text contains characters outside WinAnsi (e.g., Khmer Unicode). */
export function hasNonWinAnsiText(input: string): boolean {
  return /[^\x20-\x7E\xA0-\xFF]/.test(input);
}

/** Avoid pdf-lib WinAnsi encoding crash when user types non-Latin text without canvas fallback. */
export function toPdfWinAnsiSafe(input: string): string {
  return input.replace(/[^\x20-\x7E\xA0-\xFF]/g, '').trim();
}

