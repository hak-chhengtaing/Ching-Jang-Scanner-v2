import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';
import {
  DEFAULT_EDIT_STATE,
  type PdfCompression,
  type PdfExportSettings,
  type PdfSignOverlayItem,
  type ScannedPage,
} from '../types/scanner';
import {
  generateId,
  makeThumbnailFromCanvas,
  renderEditedPageToCanvas,
  triggerDownload,
} from './canvasEngine';
import { getPdfPageSizePt, mmToPt } from './geometry';
import {
  type PdfPageNumberConfig,
  type PdfWatermarkConfig,
  type WatermarkFontFamily,
  resolvePageNumberLabel,
  resolveWatermarkTargetPages,
} from './pageNumberUtils';
import {
  getCompressionPreset,
  hasNonWinAnsiText,
  resolveEffectiveExportEdge,
  sanitizeFilename,
  toPdfWinAnsiSafe,
} from './pdfUtils';

// Configure local bundled PDF.js worker so PDF rendering stays 100% offline
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 1, g: 1, b: 1 };
  return {
    r: parseInt(clean.slice(0, 2), 16) / 255,
    g: parseInt(clean.slice(2, 4), 16) / 255,
    b: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const parts = dataUrl.split(',');
  const bstr = atob(parts[1] || '');
  const len = bstr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bstr.charCodeAt(i);
  }
  return bytes;
}

/** Export ScannedPage[] to a valid downloadable PDF Uint8Array. */
export async function exportPagesToPdfBytes(
  pages: ScannedPage[],
  settings: PdfExportSettings,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  if (settings.title.trim()) {
    pdfDoc.setTitle(settings.title.trim());
  }
  pdfDoc.setCreator('Ching Jang Scanner');
  pdfDoc.setProducer('Ching Jang Scanner (Local Browser Engine)');

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const bg = hexToRgb01(settings.backgroundColor || '#ffffff');
  const marginPt = mmToPt(Math.max(0, settings.marginMm));
  const preset = getCompressionPreset(settings.compression);
  const maxEdge = Math.max(800, Math.round((settings.dpi / 150) * 1600));
  const effectiveEdge = resolveEffectiveExportEdge(maxEdge, preset.maxEdgePx);
  const jpegQuality = Math.min(0.95, Math.max(0.32, settings.quality));

  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i + 1, pages.length);
    const pageData = pages[i];
    const renderedCanvas = await renderEditedPageToCanvas(pageData.originalDataUrl, pageData.edits, {
      maxEdge: effectiveEdge,
      includeAnnotations: true,
      applyCrop: pageData.edits.cropApplied,
    });

    const pageSize = getPdfPageSizePt(
      settings.pageSize,
      settings.orientation,
      settings.customWidthMm,
      settings.customHeightMm,
      renderedCanvas.width,
      renderedCanvas.height,
    );

    const pdfPage = pdfDoc.addPage([pageSize.width, pageSize.height]);
    pdfPage.drawRectangle({
      x: 0,
      y: 0,
      width: pageSize.width,
      height: pageSize.height,
      color: rgb(bg.r, bg.g, bg.b),
    });

    const jpgDataUrl = renderedCanvas.toDataURL('image/jpeg', jpegQuality);
    const jpgBytes = dataUrlToUint8Array(jpgDataUrl);
    const jpgImg = await pdfDoc.embedJpg(jpgBytes);

    const footerReserve = settings.includePageNumbers ? 20 : 0;
    const availW = Math.max(20, pageSize.width - marginPt * 2);
    const availH = Math.max(20, pageSize.height - marginPt * 2 - footerReserve);

    const imgScale = Math.min(availW / jpgImg.width, availH / jpgImg.height);
    const drawW = jpgImg.width * imgScale;
    const drawH = jpgImg.height * imgScale;
    const drawX = (pageSize.width - drawW) / 2;
    const drawY = footerReserve + marginPt + (availH - drawH) / 2;

    pdfPage.drawImage(jpgImg, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });

    // Optional watermark text (renders Khmer/Unicode cleanly via offscreen canvas PNG)
    if (settings.watermarkText.trim()) {
      const wmText = settings.watermarkText.trim();
      const wmSize = Math.min(54, Math.max(24, pageSize.width * 0.085));
      await drawTextWithUnicodeSupport(pdfDoc, pdfPage, wmText, {
        font: boldFont,
        fontFamily: 'helvetica',
        bold: true,
        italic: false,
        size: wmSize,
        colorHex: '#59667a',
        opacity: settings.watermarkOpacity ?? 0.16,
        rotateDegCCW: 35,
        centerX: pageSize.width / 2,
        centerY: pageSize.height / 2,
      });
    }

    if (settings.includePageNumbers) {
      const label = `${i + 1} / ${pages.length}`;
      const lw = font.widthOfTextAtSize(label, 9);
      pdfPage.drawText(label, {
        x: (pageSize.width - lw) / 2,
        y: Math.max(8, marginPt * 0.4 + 6),
        size: 9,
        font,
        color: rgb(0.35, 0.4, 0.46),
      });
    }
  }

  return pdfDoc.save();
}

function cssFontFamilyForPdf(family: WatermarkFontFamily): string {
  if (family === 'times') return '"Noto Sans Khmer", "Battambang", Georgia, "Times New Roman", serif';
  if (family === 'courier') return '"Noto Sans Khmer", "Battambang", "JetBrains Mono", monospace';
  return '"Noto Sans Khmer", "Battambang", "Plus Jakarta Sans", Helvetica, Arial, sans-serif';
}

/** Rasterize Unicode (e.g. Khmer) text onto a transparent PNG so pdf-lib can embed it without bundling TTF fonts. */
function renderUnicodeTextToPng(
  text: string,
  sizePt: number,
  options: {
    fontFamily: WatermarkFontFamily;
    bold: boolean;
    italic: boolean;
    colorHex: string;
  },
): { dataUrl: string; widthPt: number; heightPt: number } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const scale = 3; // crisp 216 DPI text raster
  const pxSize = Math.max(12, sizePt * scale);
  const fontSpec = `${options.italic ? 'italic ' : ''}${options.bold ? '700 ' : '400 '}${pxSize}px ${cssFontFamilyForPdf(options.fontFamily)}`;
  ctx.font = fontSpec;
  const metrics = ctx.measureText(text);
  const padX = Math.ceil(pxSize * 0.35);
  const padY = Math.ceil(pxSize * 0.55); // room for Khmer subscripts & upper vowels
  const ascent = metrics.actualBoundingBoxAscent || pxSize * 0.9;
  const descent = metrics.actualBoundingBoxDescent || pxSize * 0.5;
  const widthPx = Math.max(4, Math.ceil(metrics.width + padX * 2));
  const heightPx = Math.max(4, Math.ceil(ascent + descent + padY * 2));

  canvas.width = widthPx;
  canvas.height = heightPx;
  ctx.font = fontSpec;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = options.colorHex || '#0f172a';
  ctx.fillText(text, padX, padY + ascent);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthPt: widthPx / scale,
    heightPt: heightPx / scale,
  };
}

/** Draw text with standard WinAnsi font for Latin text, or crisp canvas PNG for Khmer/Unicode text. */
async function drawTextWithUnicodeSupport(
  pdfDoc: PDFDocument,
  page: ReturnType<PDFDocument['addPage']>,
  text: string,
  opts: {
    font: Awaited<ReturnType<PDFDocument['embedFont']>>;
    fontFamily: WatermarkFontFamily;
    bold: boolean;
    italic: boolean;
    size: number;
    colorHex: string;
    opacity?: number;
    rotateDegCCW?: number;
    centerX?: number;
    centerY?: number;
    leftX?: number;
    rightX?: number;
    bottomY?: number;
  },
): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const { r, g, b } = hexToRgb01(opts.colorHex || '#0f172a');
  const rotDeg = opts.rotateDegCCW ?? 0;
  const rad = (rotDeg * Math.PI) / 180;
  const opacity = opts.opacity ?? 1;

  if (hasNonWinAnsiText(trimmed)) {
    const rendered = renderUnicodeTextToPng(trimmed, opts.size, {
      fontFamily: opts.fontFamily,
      bold: opts.bold,
      italic: opts.italic,
      colorHex: opts.colorHex || '#0f172a',
    });
    if (rendered) {
      const embedded = await pdfDoc.embedPng(dataUrlToUint8Array(rendered.dataUrl));
      const { widthPt: w, heightPt: h } = rendered;
      if (opts.centerX !== undefined && opts.centerY !== undefined) {
        const origin = centerRotatedOrigin(opts.centerX, opts.centerY, w, h, rad);
        page.drawImage(embedded, {
          x: origin.x,
          y: origin.y,
          width: w,
          height: h,
          opacity,
          rotate: degrees(rotDeg),
        });
      } else {
        const x = opts.rightX !== undefined ? opts.rightX - w : (opts.leftX ?? 0);
        const y = (opts.bottomY ?? 0) - opts.size * 0.3;
        page.drawImage(embedded, {
          x,
          y,
          width: w,
          height: h,
          opacity,
          rotate: degrees(rotDeg),
        });
      }
      return true;
    }
  }

  const safeText = toPdfWinAnsiSafe(trimmed);
  if (!safeText) return false;
  const tw = opts.font.widthOfTextAtSize(safeText, opts.size);
  const th = opts.size * 0.72;
  if (opts.centerX !== undefined && opts.centerY !== undefined) {
    const origin = centerRotatedOrigin(opts.centerX, opts.centerY, tw, th, rad);
    page.drawText(safeText, {
      x: origin.x,
      y: origin.y,
      size: opts.size,
      font: opts.font,
      color: rgb(r, g, b),
      opacity,
      rotate: degrees(rotDeg),
    });
  } else {
    const x = opts.rightX !== undefined ? opts.rightX - tw : (opts.leftX ?? 0);
    page.drawText(safeText, {
      x,
      y: opts.bottomY ?? 0,
      size: opts.size,
      font: opts.font,
      color: rgb(r, g, b),
      opacity,
      rotate: degrees(rotDeg),
    });
  }
  return true;
}

/** Trigger browser download for exported pages PDF. */
export async function downloadDocumentAsPdf(
  pages: ScannedPage[],
  settings: PdfExportSettings,
  filename: string,
  onProgress?: (current: number, total: number) => void,
): Promise<number> {
  const bytes = await exportPagesToPdfBytes(pages, settings, onProgress);
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  triggerDownload(blob, `${sanitizeFilename(filename)}.pdf`);
  return bytes.byteLength;
}

/** Convert an array of image Files into PDF bytes for ExportDialog preview/share/download. */
export async function convertImageFilesToPdfBytes(
  files: File[],
  settings: PdfExportSettings,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const tempPages: ScannedPage[] = [];
  for (const file of files) {
    const dataUrl = await fileToDataUrl(file);
    tempPages.push({
      id: generateId('img'),
      originalDataUrl: dataUrl,
      thumbnailDataUrl: dataUrl,
      width: 1000,
      height: 1400,
      edits: { ...DEFAULT_EDIT_STATE, adjustments: { ...DEFAULT_EDIT_STATE.adjustments } },
      createdAt: Date.now(),
    });
  }
  return exportPagesToPdfBytes(tempPages, settings, onProgress);
}

/** Convert an array of image Files directly into a downloadable PDF. */
export async function convertImageFilesToPdf(
  files: File[],
  settings: PdfExportSettings,
  outputName = 'images-to-pdf',
  onProgress?: (current: number, total: number) => void,
): Promise<number> {
  const bytes = await convertImageFilesToPdfBytes(files, settings, onProgress);
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  triggerDownload(blob, `${sanitizeFilename(outputName)}.pdf`);
  return bytes.byteLength;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

/** Render a PDF file's pages into canvas data URLs using local PDF.js worker. */
export async function renderPdfToImages(
  pdfBytes: ArrayBuffer,
  options: {
    format?: 'image/png' | 'image/jpeg';
    quality?: number;
    scale?: number;
    onProgress?: (current: number, total: number) => void;
  } = {},
): Promise<Array<{ pageNumber: number; dataUrl: string; width: number; height: number }>> {
  const format = options.format ?? 'image/png';
  const quality = options.quality ?? 0.9;
  const scale = options.scale ?? 1.8;

  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  let pdf: Awaited<typeof loadingTask.promise> | null = null;
  const results: Array<{ pageNumber: number; dataUrl: string; width: number; height: number }> = [];

  try {
    pdf = await loadingTask.promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      options.onProgress?.(p, pdf.numPages);
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      results.push({
        pageNumber: p,
        dataUrl: canvas.toDataURL(format, quality),
        width: canvas.width,
        height: canvas.height,
      });
      canvas.width = 0;
      canvas.height = 0;
    }

    return results;
  } finally {
    await pdf?.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

/** Build a ZIP Blob containing rendered page images for ExportDialog download/share. */
export async function buildImagesZipBlob(
  images: Array<{ pageNumber: number; dataUrl: string }>,
  ext: 'png' | 'jpg',
): Promise<Blob> {
  const zip = new JSZip();
  for (const img of images) {
    zip.file(`page-${String(img.pageNumber).padStart(3, '0')}.${ext}`, dataUrlToUint8Array(img.dataUrl));
  }
  return zip.generateAsync({ type: 'blob' });
}

/** Download an array of image data URLs bundled as a ZIP archive. */
export async function downloadImagesAsZip(
  images: Array<{ pageNumber: number; dataUrl: string }>,
  zipName: string,
  ext: 'png' | 'jpg',
): Promise<void> {
  const blob = await buildImagesZipBlob(images, ext);
  triggerDownload(blob, `${sanitizeFilename(zipName)}.zip`);
}

/** Import an existing PDF file into editable ScannedPage[] objects. */
export async function importPdfFileAsPages(
  file: File,
  onProgress?: (current: number, total: number) => void,
): Promise<ScannedPage[]> {
  const buf = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buf.slice(0) });
  let pdf: Awaited<typeof loadingTask.promise> | null = null;
  const pages: ScannedPage[] = [];

  try {
    pdf = await loadingTask.promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      onProgress?.(p, pdf.numPages);
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 1.75 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;

      const originalDataUrl = canvas.toDataURL('image/jpeg', 0.88);
      const thumbnailDataUrl = makeThumbnailFromCanvas(canvas);
      pages.push({
        id: generateId('pdfp'),
        originalDataUrl,
        thumbnailDataUrl,
        width: canvas.width,
        height: canvas.height,
        edits: {
          ...DEFAULT_EDIT_STATE,
          adjustments: { ...DEFAULT_EDIT_STATE.adjustments },
          cropQuad: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
          ],
          annotations: [],
        },
        createdAt: Date.now() + p,
      });
      canvas.width = 0;
      canvas.height = 0;
    }

    return pages;
  } finally {
    await pdf?.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

/** Inspect how many pages a PDF File has. */
export async function getPdfPageCount(file: File): Promise<number> {
  const buf = await file.arrayBuffer();
  const pdf = await PDFDocument.load(buf, { ignoreEncryption: true });
  return pdf.getPageCount();
}

/** Merge multiple PDF files in order and return bytes. */
export async function mergePdfFiles(files: File[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  merged.setCreator('Ching Jang Scanner');

  for (const file of files) {
    const buf = await file.arrayBuffer();
    const src = await PDFDocument.load(buf);
    const copied = await merged.copyPages(src, src.getPageIndices());
    copied.forEach((p) => merged.addPage(p));
  }

  return merged.save();
}

/** Extract selected 0-based page indices from a PDF file. */
export async function splitPdfByIndices(
  file: File,
  indices: number[],
): Promise<Uint8Array> {
  const buf = await file.arrayBuffer();
  const src = await PDFDocument.load(buf);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  copied.forEach((p) => out.addPage(p));
  return out.save();
}

/** Extract every page of a PDF into its own PDF file packaged as a ZIP Blob. */
export async function buildSplitPdfEachPageZipBlob(file: File): Promise<Blob> {
  const buf = await file.arrayBuffer();
  const src = await PDFDocument.load(buf);
  const zip = new JSZip();
  const total = src.getPageCount();
  const baseName = sanitizeFilename(file.name.replace(/\.pdf$/i, ''));

  for (let i = 0; i < total; i++) {
    const single = await PDFDocument.create();
    const [copied] = await single.copyPages(src, [i]);
    single.addPage(copied);
    const bytes = await single.save();
    zip.file(`${baseName}-page-${String(i + 1).padStart(3, '0')}.pdf`, bytes);
  }

  return zip.generateAsync({ type: 'blob' });
}

/** Extract every page of a PDF into its own PDF file packaged as a ZIP download. */
export async function splitPdfEachPageToZip(file: File): Promise<void> {
  const baseName = sanitizeFilename(file.name.replace(/\.pdf$/i, ''));
  const blob = await buildSplitPdfEachPageZipBlob(file);
  triggerDownload(blob, `${baseName}-split-pages.zip`);
}

export interface OrganizePageSpec {
  id: string;
  sourceIndex: number; // 0-based index in original PDF
  rotation: number; // additional degrees 0/90/180/270
  thumbnailDataUrl: string;
}

/** Load PDF page thumbnails and specs for visual PDF editing/organizing. */
export async function loadPdfForOrganizing(file: File): Promise<OrganizePageSpec[]> {
  const buf = await file.arrayBuffer();
  const imgs = await renderPdfToImages(buf, { format: 'image/jpeg', quality: 0.72, scale: 0.5 });
  return imgs.map((img, idx) => ({
    id: generateId('orgp'),
    sourceIndex: idx,
    rotation: 0,
    thumbnailDataUrl: img.dataUrl,
  }));
}

/** Rebuild an organized PDF with custom page order, rotations, duplicates, watermark, stamp, numbers, and signature. */
export async function saveOrganizedPdf(
  file: File,
  specs: OrganizePageSpec[],
  options: {
    watermarkText?: string;
    stampText?: string;
    addPageNumbers?: boolean;
    signatureDataUrl?: string;
  },
): Promise<Uint8Array> {
  const buf = await file.arrayBuffer();
  const src = await PDFDocument.load(buf);
  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const bold = await out.embedFont(StandardFonts.HelveticaBold);

  const indices = specs.map((s) => s.sourceIndex);
  const copiedPages = await out.copyPages(src, indices);

  let embeddedSig = null;
  if (options.signatureDataUrl) {
    try {
      const sigBytes = dataUrlToUint8Array(options.signatureDataUrl);
      embeddedSig = await out.embedPng(sigBytes);
    } catch {
      embeddedSig = null;
    }
  }

  for (let i = 0; i < copiedPages.length; i++) {
    const page = copiedPages[i];
    const spec = specs[i];
    const currentRot = page.getRotation().angle;
    page.setRotation(degrees((currentRot + spec.rotation) % 360));
    out.addPage(page);

    const { width, height } = page.getSize();

    if (options.watermarkText?.trim()) {
      const size = Math.min(54, Math.max(24, width * 0.08));
      await drawTextWithUnicodeSupport(out, page, options.watermarkText.trim(), {
        font: bold,
        fontFamily: 'helvetica',
        bold: true,
        italic: false,
        size,
        colorHex: '#59667a',
        opacity: 0.16,
        rotateDegCCW: 35,
        centerX: width / 2,
        centerY: height / 2,
      });
    }

    if (options.stampText?.trim()) {
      await drawTextWithUnicodeSupport(out, page, options.stampText.trim(), {
        font: bold,
        fontFamily: 'helvetica',
        bold: true,
        italic: false,
        size: 11,
        colorHex: '#264073',
        leftX: 28,
        bottomY: height - 28,
      });
    }

    if (options.addPageNumbers) {
      const label = `${i + 1} / ${copiedPages.length}`;
      const lw = font.widthOfTextAtSize(label, 9);
      page.drawText(label, {
        x: (width - lw) / 2,
        y: 14,
        size: 9,
        font,
        color: rgb(0.35, 0.4, 0.48),
      });
    }

    if (embeddedSig && i === copiedPages.length - 1) {
      const sigW = Math.min(160, width * 0.26);
      const sigH = (embeddedSig.height / Math.max(1, embeddedSig.width)) * sigW;
      page.drawImage(embeddedSig, {
        x: width - sigW - 36,
        y: 44,
        width: sigW,
        height: sigH,
      });
    }
  }

  return out.save();
}

/** Compress an existing PDF in-browser by re-encoding rendered pages at chosen quality/scale. */
export async function compressPdfFile(
  file: File,
  level: PdfCompression,
  onProgress?: (current: number, total: number) => void,
): Promise<{
  bytes: Uint8Array;
  originalBytes: number;
  compressedBytes: number;
  keptOriginal: boolean;
}> {
  const buf = await file.arrayBuffer();
  const originalBytes = buf.byteLength;
  const preset = getCompressionPreset(level);
  const scale = level === 'low' ? 1.7 : level === 'medium' ? 1.3 : 0.95;

  const images = await renderPdfToImages(buf, {
    format: 'image/jpeg',
    quality: preset.quality,
    scale,
    onProgress,
  });

  const out = await PDFDocument.create();
  out.setCreator('Ching Jang Scanner');

  for (const img of images) {
    const jpg = await out.embedJpg(dataUrlToUint8Array(img.dataUrl));
    const pageW = img.width / (scale / 1.0);
    const pageH = img.height / (scale / 1.0);
    const page = out.addPage([pageW, pageH]);
    page.drawImage(jpg, { x: 0, y: 0, width: pageW, height: pageH });
  }

  const bytes = await out.save();
  if (bytes.byteLength >= originalBytes) {
    return {
      bytes: new Uint8Array(buf),
      originalBytes,
      compressedBytes: originalBytes,
      keptOriginal: true,
    };
  }
  return { bytes, originalBytes, compressedBytes: bytes.byteLength, keptOriginal: false };
}

/** Compute bottom-left origin (x, y) in PDF pts so a rectangle stays centered at (cx, cy) when rotated by CCW rad. */
function centerRotatedOrigin(
  cx: number,
  cy: number,
  width: number,
  height: number,
  ccwRad: number,
): { x: number; y: number } {
  const cos = Math.cos(ccwRad);
  const sin = Math.sin(ccwRad);
  const ox = -width / 2;
  const oy = -height / 2;
  return {
    x: cx + ox * cos - oy * sin,
    y: cy + ox * sin + oy * cos,
  };
}

/** Pick StandardFont enum name for watermark / page number styling. */
function pickStandardFontName(
  family: WatermarkFontFamily,
  bold: boolean,
  italic: boolean,
): StandardFonts {
  if (family === 'times') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (family === 'courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

/** Convert any browser image dataUrl (PNG/JPG/WebP) into embeddable PNG/JPG bytes for pdf-lib. */
async function ensurePdfImageEmbed(
  pdfDoc: PDFDocument,
  dataUrl: string,
): Promise<Awaited<ReturnType<typeof pdfDoc.embedPng>> | null> {
  try {
    if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) {
      return await pdfDoc.embedJpg(dataUrlToUint8Array(dataUrl));
    }
    if (dataUrl.startsWith('data:image/png')) {
      return await pdfDoc.embedPng(dataUrlToUint8Array(dataUrl));
    }
    // WebP or other browser-supported format -> convert cleanly to PNG locally
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = dataUrl;
    });
    const c = document.createElement('canvas');
    c.width = Math.max(1, img.naturalWidth);
    c.height = Math.max(1, img.naturalHeight);
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return await pdfDoc.embedPng(dataUrlToUint8Array(c.toDataURL('image/png')));
  } catch {
    return null;
  }
}

export interface PdfSignExportOptions {
  watermark?: PdfWatermarkConfig;
  pageNumbers?: PdfPageNumberConfig;
  /** Optional extra clockwise rotation degrees (0 | 90 | 180 | 270) keyed by 1-based page number. */
  pageRotations?: Record<number, number>;
}

/**
 * Apply interactive visual signatures, dates, initials, text notes, checkmarks,
 * crosses, per-page rotation, advanced text/image watermarks, and custom page numbering
 * directly onto a PDF while preserving all original pages and vector content.
 * Note: This inserts visual markings (not a cryptographic certificate signature).
 */
export async function applyPdfSignOverlays(
  file: File,
  items: PdfSignOverlayItem[],
  options: PdfSignExportOptions = {},
): Promise<Uint8Array> {
  const buf = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: false });
  const rotMap = options.pageRotations ?? {};
  const hasAnyRotation = Object.values(rotMap).some((deg) => ((deg % 360) + 360) % 360 !== 0);

  // If any page is rotated, bake rotated vector pages via embedPage so page.getSize()
  // matches the exact visual orientation seen in preview for overlays/watermarks/page numbers.
  let pdfDoc: PDFDocument;
  if (hasAnyRotation) {
    pdfDoc = await PDFDocument.create();
    const srcPages = srcDoc.getPages();
    for (let i = 0; i < srcPages.length; i++) {
      const srcPage = srcPages[i];
      const normCw = ((rotMap[i + 1] ?? 0) % 360 + 360) % 360;
      if (normCw === 0) {
        const [copied] = await pdfDoc.copyPages(srcDoc, [i]);
        pdfDoc.addPage(copied);
      } else {
        const { width: sw, height: sh } = srcPage.getSize();
        const swap = normCw === 90 || normCw === 270;
        const dw = swap ? sh : sw;
        const dh = swap ? sw : sh;
        const embeddedPage = await pdfDoc.embedPage(srcPage);
        const destPage = pdfDoc.addPage([dw, dh]);
        // pdf-lib rotates CCW; clockwise normCw maps cleanly to:
        if (normCw === 90) {
          destPage.drawPage(embeddedPage, {
            x: 0,
            y: dh,
            width: sw,
            height: sh,
            rotate: degrees(-90),
          });
        } else if (normCw === 180) {
          destPage.drawPage(embeddedPage, {
            x: dw,
            y: dh,
            width: sw,
            height: sh,
            rotate: degrees(-180),
          });
        } else if (normCw === 270) {
          destPage.drawPage(embeddedPage, {
            x: dw,
            y: 0,
            width: sw,
            height: sh,
            rotate: degrees(-270),
          });
        }
      }
    }
  } else {
    pdfDoc = srcDoc;
  }

  pdfDoc.setCreator('Ching Jang Scanner');

  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  const sigCache = new Map<string, Awaited<ReturnType<typeof pdfDoc.embedPng>>>();

  // 1) Watermark pass (drawn under signatures/text so signatures remain crisp on top)
  const wm = options.watermark;
  if (wm?.enabled) {
    const targetPages = new Set(resolveWatermarkTargetPages(totalPages, wm));
    if (targetPages.size > 0) {
      const wmRotDeg = -(wm.rotation || 0); // CSS clockwise -> pdf-lib CCW
      const wmRad = (wmRotDeg * Math.PI) / 180;
      const wmScale = Math.max(0.2, Math.min(3, wm.scale || 1));
      const wmOpacity = Math.max(0.02, Math.min(1, wm.opacity ?? 0.22));

      if (wm.kind === 'text' && wm.text.trim()) {
        const wmFont = await pdfDoc.embedFont(
          pickStandardFontName(wm.fontFamily, wm.bold, wm.italic),
        );
        for (const pNum of targetPages) {
          const page = pages[pNum - 1];
          if (!page) continue;
          const { width: pw, height: ph } = page.getSize();
          const size = Math.max(8, (wm.fontSize || 44) * (ph / 792) * wmScale);
          await drawTextWithUnicodeSupport(pdfDoc, page, wm.text.trim(), {
            font: wmFont,
            fontFamily: wm.fontFamily,
            bold: wm.bold,
            italic: wm.italic,
            size,
            colorHex: wm.color || '#334155',
            opacity: wmOpacity,
            rotateDegCCW: wmRotDeg,
            centerX: wm.x * pw,
            centerY: ph - wm.y * ph,
          });
        }
      } else if (wm.kind === 'image' && wm.imageDataUrl) {
        const embeddedWm = await ensurePdfImageEmbed(pdfDoc, wm.imageDataUrl);
        if (embeddedWm) {
          const aspect = wm.preserveAspect
            ? embeddedWm.width / Math.max(1, embeddedWm.height)
            : wm.imageAspectRatio || 1;
          for (const pNum of targetPages) {
            const page = pages[pNum - 1];
            if (!page) continue;
            const { width: pw, height: ph } = page.getSize();
            const drawW = pw * 0.34 * wmScale;
            const drawH = drawW / Math.max(0.1, aspect);
            const cx = wm.x * pw;
            const cy = ph - wm.y * ph;
            const origin = centerRotatedOrigin(cx, cy, drawW, drawH, wmRad);
            page.drawImage(embeddedWm, {
              x: origin.x,
              y: origin.y,
              width: drawW,
              height: drawH,
              opacity: wmOpacity,
              rotate: degrees(wmRotDeg),
            });
          }
        }
      }
    }
  }

  // 2) Visual overlays (signatures, dates, initials, text, vector checkmarks & crosses)
  for (const item of items) {
    const pageIdx = item.pageNumber - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;
    const page = pages[pageIdx];
    const { width: pw, height: ph } = page.getSize();
    const { r, g, b } = hexToRgb01(item.color || '#0f172a');

    // Convert normalized top-left coords to PDF bottom-left coords (center-pivot rotation!)
    const boxW = item.width * pw;
    const boxH = item.height * ph;
    const cx = (item.x + item.width / 2) * pw;
    const cy = ph - (item.y + item.height / 2) * ph;
    const rotDeg = -(item.rotation || 0);
    const rad = (rotDeg * Math.PI) / 180;
    const pdfX = item.x * pw;
    const pdfY = ph - (item.y + item.height) * ph;

    if (item.type === 'signature' && item.dataUrl) {
      let embedded = sigCache.get(item.dataUrl);
      if (!embedded) {
        const res = await ensurePdfImageEmbed(pdfDoc, item.dataUrl);
        if (!res) continue;
        embedded = res;
        sigCache.set(item.dataUrl, embedded);
      }

      // Preserve signature aspect ratio inside its bounding box (matches CSS object-contain)
      const imgAspect = embedded.width / Math.max(1, embedded.height);
      const boxAspect = boxW / Math.max(1, boxH);
      let drawW = boxW;
      let drawH = boxH;
      if (item.keepAspect !== false) {
        if (imgAspect > boxAspect) {
          drawH = boxW / imgAspect;
        } else {
          drawW = boxH * imgAspect;
        }
      }
      const origin = centerRotatedOrigin(cx, cy, drawW, drawH, rad);
      page.drawImage(embedded, {
        x: origin.x,
        y: origin.y,
        width: drawW,
        height: drawH,
        opacity: item.opacity ?? 1,
        rotate: degrees(rotDeg),
      });
    } else if (item.type === 'checkmark') {
      const strokeW = Math.max(2, Math.min(boxW, boxH) * 0.14);
      const col = rgb(r, g, b);
      page.drawLine({
        start: { x: pdfX + boxW * 0.12, y: pdfY + boxH * 0.45 },
        end: { x: pdfX + boxW * 0.4, y: pdfY + boxH * 0.18 },
        thickness: strokeW,
        color: col,
        opacity: item.opacity ?? 1,
      });
      page.drawLine({
        start: { x: pdfX + boxW * 0.4, y: pdfY + boxH * 0.18 },
        end: { x: pdfX + boxW * 0.88, y: pdfY + boxH * 0.84 },
        thickness: strokeW,
        color: col,
        opacity: item.opacity ?? 1,
      });
    } else if (item.type === 'cross') {
      const strokeW = Math.max(2, Math.min(boxW, boxH) * 0.14);
      const col = rgb(r, g, b);
      page.drawLine({
        start: { x: pdfX + boxW * 0.18, y: pdfY + boxH * 0.18 },
        end: { x: pdfX + boxW * 0.82, y: pdfY + boxH * 0.82 },
        thickness: strokeW,
        color: col,
        opacity: item.opacity ?? 1,
      });
      page.drawLine({
        start: { x: pdfX + boxW * 0.18, y: pdfY + boxH * 0.82 },
        end: { x: pdfX + boxW * 0.82, y: pdfY + boxH * 0.18 },
        thickness: strokeW,
        color: col,
        opacity: item.opacity ?? 1,
      });
    } else if (item.text?.trim()) {
      const fontSize = Math.max(9, Math.min(48, (item.fontSize ?? 0.024) * ph));
      await drawTextWithUnicodeSupport(pdfDoc, page, item.text.trim(), {
        font,
        fontFamily: 'helvetica',
        bold: true,
        italic: false,
        size: fontSize,
        colorHex: item.color || '#0f172a',
        opacity: item.opacity ?? 1,
        rotateDegCCW: rotDeg,
        centerX: cx,
        centerY: cy,
      });
    }
  }

  // 3) Advanced Page Numbering pass
  const pn = options.pageNumbers;
  if (pn?.enabled) {
    const isBold = pn.fontStyle === 'bold';
    const isItalic = pn.fontStyle === 'italic';
    const pnFont = await pdfDoc.embedFont(pickStandardFontName('helvetica', isBold, isItalic));
    const sizeBase = Math.max(7, Math.min(32, pn.fontSize || 10));
    const marginX = Math.max(0, pn.marginX ?? 36);
    const marginY = Math.max(4, pn.marginY ?? 22);

    for (let i = 0; i < totalPages; i++) {
      const label = resolvePageNumberLabel(i + 1, totalPages, pn);
      if (!label) continue;
      const page = pages[i];
      const { width: pw, height: ph } = page.getSize();
      const py = Math.max(4, Math.min(ph - sizeBase - 4, pn.vPos === 'top' ? ph - marginY - sizeBase * 0.8 : marginY));
      const drawOpts = {
        font: pnFont,
        fontFamily: 'helvetica' as WatermarkFontFamily,
        bold: isBold,
        italic: isItalic,
        size: sizeBase,
        colorHex: pn.color || '#334155',
        bottomY: py,
      };
      if (pn.align === 'left') {
        await drawTextWithUnicodeSupport(pdfDoc, page, label, { ...drawOpts, leftX: Math.max(4, marginX) });
      } else if (pn.align === 'right') {
        await drawTextWithUnicodeSupport(pdfDoc, page, label, { ...drawOpts, rightX: Math.min(pw - 4, pw - marginX) });
      } else {
        await drawTextWithUnicodeSupport(pdfDoc, page, label, {
          ...drawOpts,
          centerX: pw / 2,
          centerY: py + sizeBase * 0.36,
        });
      }
    }
  }

  return pdfDoc.save();
}

/**
 * Unlock a password-protected PDF locally ONLY when the user supplies the valid password.
 * Re-renders decrypted pages into a clean unlocked PDF (rasterized copy).
 */
export async function unlockPasswordPdfFile(
  file: File,
  password: string,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const buf = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: buf.slice(0),
    password,
  });
  let pdf: Awaited<typeof loadingTask.promise> | null = null;
  const out = await PDFDocument.create();
  out.setCreator('Ching Jang Scanner');

  const scale = 1.65;
  try {
    pdf = await loadingTask.promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      onProgress?.(p, pdf.numPages);
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;

      const jpg = await out.embedJpg(dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.9)));
      const ptW = canvas.width / scale;
      const ptH = canvas.height / scale;
      const outPage = out.addPage([ptW, ptH]);
      outPage.drawImage(jpg, { x: 0, y: 0, width: ptW, height: ptH });
    }

    return out.save();
  } finally {
    await pdf?.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

