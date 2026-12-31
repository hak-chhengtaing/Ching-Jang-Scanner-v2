import { PDFDocument } from 'pdf-lib';

export type TxtPdfPaperSize = 'a4' | 'letter';
export type TxtPdfOrientation = 'portrait' | 'landscape';
export type TxtPdfAlign = 'left' | 'center' | 'right' | 'justify';

export interface TxtToPdfOptions {
  paperSize: TxtPdfPaperSize;
  orientation: TxtPdfOrientation;
  fontSizePt: number; // 10..24
  marginMm: number; // 10..35
  lineSpacing: number; // 1.2..2.2
  align: TxtPdfAlign;
  title?: string;
}

export const DEFAULT_TXT_TO_PDF_OPTIONS: TxtToPdfOptions = {
  paperSize: 'a4',
  orientation: 'portrait',
  fontSizePt: 12,
  marginMm: 18,
  lineSpacing: 1.55,
  align: 'left',
};

const PAPER_PT: Record<TxtPdfPaperSize, { w: number; h: number }> = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
};

const MM_TO_PT = 72 / 25.4;

export function getTxtPdfPageDimensionsPt(
  paperSize: TxtPdfPaperSize,
  orientation: TxtPdfOrientation,
): { width: number; height: number } {
  const base = PAPER_PT[paperSize];
  return orientation === 'landscape'
    ? { width: base.h, height: base.w }
    : { width: base.w, height: base.h };
}

/**
 * Split text into layout tokens preserving spaces and respecting Khmer/Unicode
 * grapheme clusters via Intl.Segmenter when supported.
 */
export function tokenizeTextForWrapping(paragraph: string): string[] {
  if (!paragraph) return [];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const seg = new Intl.Segmenter('km', { granularity: 'word' });
      const tokens: string[] = [];
      for (const part of seg.segment(paragraph)) {
        tokens.push(part.segment);
      }
      if (tokens.length > 0) return tokens;
    } catch {
      // Fallback below
    }
  }
  return paragraph.split(/(\s+)/).filter(Boolean);
}

/** Split a single overly-long token into grapheme clusters that fit maxWidth. */
function splitTokenByGrapheme(
  token: string,
  maxWidth: number,
  measure: (s: string) => number,
): string[] {
  const clusters: string[] =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? Array.from(new Intl.Segmenter('km', { granularity: 'grapheme' }).segment(token), (s) => s.segment)
      : Array.from(token);

  const pieces: string[] = [];
  let current = '';
  for (const ch of clusters) {
    const candidate = current + ch;
    if (current && measure(candidate) > maxWidth) {
      pieces.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

/**
 * Wrap multiline text (Khmer + English + numbers + punctuation) into visual lines
 * that never overflow maxWidth.
 */
export function wrapUnicodeParagraphs(
  text: string,
  maxWidth: number,
  measure: (s: string) => number,
): string[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, '    ');
  const paragraphs = normalized.split('\n');
  const lines: string[] = [];

  for (const rawPara of paragraphs) {
    if (!rawPara.trim()) {
      lines.push('');
      continue;
    }
    const tokens = tokenizeTextForWrapping(rawPara);
    let current = '';
    for (const token of tokens) {
      const candidate = current + token;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current.trimEnd()) {
        lines.push(current.trimEnd());
        current = '';
      }
      const trimmedToken = token.trimStart();
      if (!trimmedToken) continue;
      if (measure(trimmedToken) <= maxWidth) {
        current = trimmedToken;
      } else {
        const pieces = splitTokenByGrapheme(trimmedToken, maxWidth, measure);
        for (let i = 0; i < pieces.length - 1; i++) {
          lines.push(pieces[i]);
        }
        current = pieces[pieces.length - 1] ?? '';
      }
    }
    if (current.trimEnd() || current === '') {
      lines.push(current.trimEnd());
    }
  }
  return lines;
}

/** Paginate visual lines cleanly across multiple pages so no line is clipped. */
export function paginateLines(
  lines: string[],
  usableHeight: number,
  lineHeight: number,
): string[][] {
  const safeLineHeight = Math.max(1, lineHeight);
  const maxLinesPerPage = Math.max(1, Math.floor(usableHeight / safeLineHeight));
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += maxLinesPerPage) {
    pages.push(lines.slice(i, i + maxLinesPerPage));
  }
  return pages.length > 0 ? pages : [['']];
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Render mixed Khmer + English plain text to a crisp multi-page PDF using the
 * browser's native HarfBuzz text shaping engine (HTML Canvas -> lossless PNG ->
 * pdf-lib embedPng). This avoids broken Khmer subscript/diacritic shaping from
 * built-in PDF standard fonts without adding heavy external font dependencies.
 */
export async function convertTxtToPdfBytes(
  text: string,
  options: TxtToPdfOptions,
  onProgress?: (page: number, total: number) => void,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with available system fonts
    }
  }

  const { width: pagePtW, height: pagePtH } = getTxtPdfPageDimensionsPt(
    options.paperSize,
    options.orientation,
  );
  const marginPt = Math.min(35, Math.max(10, options.marginMm)) * MM_TO_PT;
  const fontSizePt = Math.min(24, Math.max(10, options.fontSizePt));
  const lineSpacing = Math.min(2.2, Math.max(1.2, options.lineSpacing));
  const lineHeightPt = fontSizePt * lineSpacing;

  const usablePtW = Math.max(72, pagePtW - marginPt * 2);
  const usablePtH = Math.max(72, pagePtH - marginPt * 2);

  // Render at 2x scale for crisp Khmer & English glyphs.
  const scale = 2;
  const pxW = Math.round(pagePtW * scale);
  const pxH = Math.round(pagePtH * scale);
  const fontPx = fontSizePt * scale;
  const lineHeightPx = lineHeightPt * scale;
  const marginPx = marginPt * scale;
  const usablePxW = usablePtW * scale;

  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('Canvas unavailable for TXT to PDF rendering');
  }

  const fontStack = `"Noto Sans Khmer", "Battambang", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  ctx.font = `400 ${fontPx}px ${fontStack}`;

  const lines = wrapUnicodeParagraphs(text, usablePxW, (s) => ctx.measureText(s).width);
  const pages = paginateLines(lines, usablePtH, lineHeightPt);

  const pdfDoc = await PDFDocument.create();
  if (options.title?.trim()) {
    pdfDoc.setTitle(options.title.trim());
  }

  try {
    for (let p = 0; p < pages.length; p++) {
      onProgress?.(p + 1, pages.length);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pxW, pxH);
      ctx.fillStyle = '#0f172a';
      ctx.font = `400 ${fontPx}px ${fontStack}`;
      ctx.textBaseline = 'top';

      const pageLines = pages[p];
      for (let i = 0; i < pageLines.length; i++) {
        const line = pageLines[i];
        if (!line) continue;
        const y = marginPx + i * lineHeightPx;
        const isLastInPara = i === pageLines.length - 1 || !pageLines[i + 1];

        if (options.align === 'center') {
          const w = ctx.measureText(line).width;
          ctx.fillText(line, marginPx + (usablePxW - w) / 2, y);
        } else if (options.align === 'right') {
          const w = ctx.measureText(line).width;
          ctx.fillText(line, marginPx + usablePxW - w, y);
        } else if (options.align === 'justify' && !isLastInPara && line.includes(' ')) {
          const words = line.split(/\s+/);
          if (words.length > 1) {
            const wordsWidth = words.reduce((acc, w) => acc + ctx.measureText(w).width, 0);
            const gap = (usablePxW - wordsWidth) / (words.length - 1);
            let x = marginPx;
            for (const word of words) {
              ctx.fillText(word, x, y);
              x += ctx.measureText(word).width + gap;
            }
          } else {
            ctx.fillText(line, marginPx, y);
          }
        } else {
          ctx.fillText(line, marginPx, y);
        }
      }

      const pngBytes = dataUrlToUint8Array(canvas.toDataURL('image/png'));
      const pngImage = await pdfDoc.embedPng(pngBytes);
      const page = pdfDoc.addPage([pagePtW, pagePtH]);
      page.drawImage(pngImage, { x: 0, y: 0, width: pagePtW, height: pagePtH });
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }

  const bytes = await pdfDoc.save();
  return { bytes, pageCount: pages.length };
}
