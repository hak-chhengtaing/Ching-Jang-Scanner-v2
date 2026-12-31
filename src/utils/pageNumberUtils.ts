import { parsePageRanges } from './pdfUtils';

export type WatermarkPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'diagonal'
  | 'custom';

export type WatermarkScope = 'all' | 'selected' | 'range';
export type WatermarkKind = 'text' | 'image';
export type WatermarkFontFamily = 'helvetica' | 'times' | 'courier';

export interface PdfWatermarkConfig {
  enabled: boolean;
  kind: WatermarkKind;
  // Text settings
  text: string;
  fontFamily: WatermarkFontFamily;
  fontSize: number; // pt relative to 792pt page height scale
  color: string;
  bold: boolean;
  italic: boolean;
  // Image settings
  imageDataUrl: string | null;
  imageAspectRatio: number; // naturalWidth / naturalHeight
  // Shared positioning & transform
  position: WatermarkPosition;
  x: number; // normalized center X 0..1
  y: number; // normalized center Y 0..1
  scale: number; // 0.25..2.5
  opacity: number; // 0.05..1
  rotation: number; // degrees (-180..180)
  preserveAspect: boolean;
  // Page scope
  scope: WatermarkScope;
  selectedPages: number[]; // 1-based page numbers
  rangeText: string; // e.g. "1-3, 5"
}

export const DEFAULT_WATERMARK_CONFIG: PdfWatermarkConfig = {
  enabled: false,
  kind: 'text',
  text: 'CONFIDENTIAL',
  fontFamily: 'helvetica',
  fontSize: 44,
  color: '#334155',
  bold: true,
  italic: false,
  imageDataUrl: null,
  imageAspectRatio: 1,
  position: 'diagonal',
  x: 0.5,
  y: 0.5,
  scale: 1,
  opacity: 0.22,
  rotation: -35,
  preserveAspect: true,
  scope: 'all',
  selectedPages: [],
  rangeText: '',
};

export type PageNumberFormat = 'number' | 'page-n' | 'n-of-total' | 'roman-lower' | 'roman-upper';
export type PageNumberVPos = 'top' | 'bottom';
export type PageNumberAlign = 'left' | 'center' | 'right';
export type PageNumberStyle = 'normal' | 'bold' | 'italic';

export interface PdfPageNumberConfig {
  enabled: boolean;
  /** First 1-based PDF page that receives a number (CONFIRMED DEFAULT: 3). */
  startPdfPage: number;
  /** First displayed number printed on `startPdfPage` (CONFIRMED DEFAULT: 1). */
  startDisplayNumber: number;
  /** Optional 1-based last PDF page to number (null = through end of document). */
  endPdfPage: number | null;
  /** Extra convenience guard to always leave page 1 unnumbered. */
  skipCoverPage: boolean;
  prefix: string;
  suffix: string;
  format: PageNumberFormat;
  fontSize: number; // pt (8..28)
  color: string;
  fontStyle: PageNumberStyle;
  vPos: PageNumberVPos;
  align: PageNumberAlign;
  marginX: number; // pt from left/right edge
  marginY: number; // pt from top/bottom edge
}

/** Confirmed default: start numbering on PDF page 3, starting displayed number 1 (p1/p2 blank, p3=1, p4=2...). */
export const DEFAULT_PAGE_NUMBER_CONFIG: PdfPageNumberConfig = {
  enabled: false,
  startPdfPage: 3,
  startDisplayNumber: 1,
  endPdfPage: null,
  skipCoverPage: false,
  prefix: '',
  suffix: '',
  format: 'number',
  fontSize: 10,
  color: '#334155',
  fontStyle: 'normal',
  vPos: 'bottom',
  align: 'center',
  marginX: 36,
  marginY: 22,
};

/** Return normalized center coordinates (0..1, top-left origin) & suggested rotation for a preset. */
export function getWatermarkPresetCoords(
  position: WatermarkPosition,
): { x: number; y: number; rotation?: number } {
  switch (position) {
    case 'top-left':
      return { x: 0.2, y: 0.14 };
    case 'top-center':
      return { x: 0.5, y: 0.14 };
    case 'top-right':
      return { x: 0.8, y: 0.14 };
    case 'center-left':
      return { x: 0.2, y: 0.5 };
    case 'center':
      return { x: 0.5, y: 0.5, rotation: 0 };
    case 'center-right':
      return { x: 0.8, y: 0.5 };
    case 'bottom-left':
      return { x: 0.2, y: 0.86 };
    case 'bottom-center':
      return { x: 0.5, y: 0.86 };
    case 'bottom-right':
      return { x: 0.8, y: 0.86 };
    case 'diagonal':
      return { x: 0.5, y: 0.5, rotation: -35 };
    case 'custom':
    default:
      return { x: 0.5, y: 0.5 };
  }
}

/** Return the sorted 1-based page numbers where the watermark should apply. */
export function resolveWatermarkTargetPages(
  totalPages: number,
  config: Pick<PdfWatermarkConfig, 'enabled' | 'scope' | 'selectedPages' | 'rangeText'>,
): number[] {
  if (!config.enabled || totalPages <= 0) return [];
  if (config.scope === 'all') {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  if (config.scope === 'selected') {
    const valid = config.selectedPages.filter((p) => Number.isInteger(p) && p >= 1 && p <= totalPages);
    return Array.from(new Set(valid)).sort((a, b) => a - b);
  }
  // range
  const indices = parsePageRanges(config.rangeText, totalPages);
  return indices.map((idx) => idx + 1);
}

/** Convert positive integer to Roman numeral string. */
export function toRoman(num: number): string {
  const n = Math.max(1, Math.floor(num));
  const table: Array<[number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let rem = n;
  let out = '';
  for (const [val, sym] of table) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

/**
 * Resolve the exact page number label to render on a 1-based PDF page,
 * or `null` if that page should remain unnumbered.
 *
 * Example with confirmed defaults (`startPdfPage: 3`, `startDisplayNumber: 1`) on 6-page PDF:
 *   p1 -> null, p2 -> null, p3 -> "1", p4 -> "2", p5 -> "3", p6 -> "4"
 */
export function resolvePageNumberLabel(
  pdfPage: number,
  totalPdfPages: number,
  config: PdfPageNumberConfig,
): string | null {
  if (!config.enabled || pdfPage < 1 || pdfPage > totalPdfPages) return null;

  const startPdf = Math.max(1, Math.floor(config.startPdfPage || 1));
  const effectiveStart = Math.max(startPdf, config.skipCoverPage ? 2 : 1);
  if (pdfPage < effectiveStart) return null;

  const endPdf =
    config.endPdfPage != null && Number.isFinite(config.endPdfPage)
      ? Math.min(totalPdfPages, Math.floor(config.endPdfPage))
      : totalPdfPages;
  if (pdfPage > endPdf) return null;

  const startNum = Math.floor(Number.isFinite(config.startDisplayNumber) ? config.startDisplayNumber : 1);
  const displayNum = startNum + (pdfPage - effectiveStart);
  const totalNumbered = startNum + (endPdf - effectiveStart);

  let core = String(displayNum);
  switch (config.format) {
    case 'page-n':
      core = `Page ${displayNum}`;
      break;
    case 'n-of-total':
      core = `${displayNum} / ${Math.max(displayNum, totalNumbered)}`;
      break;
    case 'roman-lower':
      core = toRoman(Math.max(1, displayNum)).toLowerCase();
      break;
    case 'roman-upper':
      core = toRoman(Math.max(1, displayNum));
      break;
    case 'number':
    default:
      core = String(displayNum);
      break;
  }

  return `${config.prefix}${core}${config.suffix}`;
}
