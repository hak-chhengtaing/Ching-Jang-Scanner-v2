import { DEFAULT_EDIT_STATE, type DocumentFolder, type ScanDocument, type ScannedPage } from '../types/scanner';
import { makeThumbnailFromCanvas } from './canvasEngine';
import { computeDocumentSizeBytes, db, markSeeded, wasSeeded } from './storage';

/** Generate a realistic synthetic printed document canvas for initial sample library items. */
function buildSampleInvoicePage(): { dataUrl: string; thumbUrl: string; width: number; height: number } {
  const w = 960;
  const h = 1320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Subtle off-white paper on light warm-gray desk border to demonstrate crop & filters
  ctx.fillStyle = '#d8dee6';
  ctx.fillRect(0, 0, w, h);

  // Paper shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.fillRect(46, 48, w - 76, h - 76);

  // Crisp paper sheet
  const px = 38;
  const py = 38;
  const pw = w - 76;
  const ph = h - 76;
  ctx.fillStyle = '#fdfdfd';
  ctx.fillRect(px, py, pw, ph);

  // Header accent bar
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(px + 54, py + 62, 64, 8);

  // Title & details
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('INVOICE #2026-0418', px + 54, py + 128);

  ctx.fillStyle = '#475569';
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Mekong Office Supply Co., Ltd.', px + 54, py + 168);
  ctx.fillText('Street 271, Phnom Penh, Cambodia', px + 54, py + 198);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Issue Date: 18 Dec 2026', px + pw - 54, py + 168);
  ctx.fillStyle = '#475569';
  ctx.fillText('Due Date: 02 Jan 2027', px + pw - 54, py + 198);
  ctx.textAlign = 'left';

  // Divider
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px + 54, py + 240);
  ctx.lineTo(px + pw - 54, py + 240);
  ctx.stroke();

  // Table header
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(px + 54, py + 275, pw - 108, 48);
  ctx.fillStyle = '#334155';
  ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('DESCRIPTION', px + 74, py + 306);
  ctx.fillText('QTY', px + pw - 270, py + 306);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT (USD)', px + pw - 74, py + 306);
  ctx.textAlign = 'left';

  const rows = [
    ['A4 Archival Printing Paper (80gsm, Box)', '5', '$145.00'],
    ['Laser Toner Cartridge — High Yield Black', '2', '$196.00'],
    ['Document Binding Spirals & Covers', '3', '$42.50'],
    ['Delivery & Handling (Phnom Penh)', '1', '$12.00'],
  ];

  let ry = py + 368;
  ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
  rows.forEach(([desc, qty, amt]) => {
    ctx.fillStyle = '#1e293b';
    ctx.fillText(desc, px + 74, ry);
    ctx.fillText(qty, px + pw - 262, ry);
    ctx.textAlign = 'right';
    ctx.fillText(amt, px + pw - 74, ry);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 54, ry + 26);
    ctx.lineTo(px + pw - 54, ry + 26);
    ctx.stroke();
    ry += 74;
  });

  // Total section
  ry += 30;
  ctx.fillStyle = '#475569';
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Subtotal', px + pw - 390, ry);
  ctx.textAlign = 'right';
  ctx.fillText('$395.50', px + pw - 74, ry);
  ctx.textAlign = 'left';

  ry += 40;
  ctx.fillStyle = '#475569';
  ctx.fillText('VAT (10%)', px + pw - 390, ry);
  ctx.textAlign = 'right';
  ctx.fillText('$39.55', px + pw - 74, ry);
  ctx.textAlign = 'left';

  ry += 52;
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('TOTAL DUE', px + pw - 390, ry);
  ctx.textAlign = 'right';
  ctx.fillText('$435.05', px + pw - 74, ry);
  ctx.textAlign = 'left';

  // Blue ink stamp
  ctx.save();
  ctx.translate(px + 200, py + 840);
  ctx.rotate(-0.14);
  ctx.strokeStyle = '#1d4ed8';
  ctx.lineWidth = 4;
  ctx.strokeRect(-110, -34, 220, 68);
  ctx.fillStyle = '#1d4ed8';
  ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RECEIVED', 0, 10);
  ctx.restore();

  // Bottom notes
  ctx.fillStyle = '#64748b';
  ctx.font = '400 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Payment Terms: Bank transfer within 15 days of invoice date.', px + 54, py + ph - 120);
  ctx.fillText('Reference: PO-PP-2026-881 · Verified locally in Ching Jang Scanner', px + 54, py + ph - 88);

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.88),
    thumbUrl: makeThumbnailFromCanvas(canvas),
    width: w,
    height: h,
  };
}

function buildSampleNotesPage(pageNum: number): { dataUrl: string; thumbUrl: string; width: number; height: number } {
  const w = 960;
  const h = 1320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#fcfcfd';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#0f172a';
  ctx.font = '700 36px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    pageNum === 1 ? 'Quarterly Operations Brief' : 'Action Items & Schedule',
    84,
    120,
  );

  ctx.fillStyle = '#64748b';
  ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`Ching Jang Studio · Q4 Review · Page ${pageNum} of 2`, 84, 158);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(84, 186);
  ctx.lineTo(w - 84, 186);
  ctx.stroke();

  const lines =
    pageNum === 1
      ? [
          '1. Executive Summary',
          'All physical contracts, shipping manifests, and vendor receipts',
          'from October through December have been digitized locally.',
          'Perspective correction reduced skew on mobile captures and',
          'improved OCR readability across archived English records.',
          '',
          '2. Storage & Backup Policy',
          'Keep active scans organized in monthly folders inside the',
          'browser library. Export a JSON backup archive every Friday',
          'before clearing cache or moving to another workstation.',
          '',
          '3. Document Quality Checklist',
          '• Verify all four corners are aligned before exporting PDF.',
          '• Use Document Clear or Magic Color for print readability.',
          '• Choose Medium compression (160 DPI) for email attachments.',
          '• Keep High Quality (240 DPI) for signed legal agreements.',
        ]
      : [
          '1. Upcoming Milestones',
          'Week 1: Digitize remaining Q4 supplier invoices and receipts.',
          'Week 2: Run batch OCR extraction on archived contract notes.',
          'Week 3: Merge regional branch reports into one signed PDF.',
          'Week 4: Verify backup archive restore on backup laptop.',
          '',
          '2. Approval Signatures',
          'Operations Lead:  _________________________',
          '',
          'Finance Review:   _________________________',
          '',
          'Date Approved:    _________________________',
        ];

  let y = 258;
  lines.forEach((line) => {
    const isHeading = /^\d\.\s/.test(line);
    ctx.fillStyle = isHeading ? '#0f172a' : '#334155';
    ctx.font = isHeading
      ? '700 24px "Plus Jakarta Sans", sans-serif'
      : '400 22px "Plus Jakarta Sans", sans-serif';
    if (line) ctx.fillText(line, 84, y);
    y += isHeading ? 48 : 42;
  });

  // Page footer
  ctx.fillStyle = '#94a3b8';
  ctx.font = '400 16px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`Page ${pageNum}`, w / 2, h - 60);
  ctx.textAlign = 'left';

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.88),
    thumbUrl: makeThumbnailFromCanvas(canvas),
    width: w,
    height: h,
  };
}

/**
 * Seed realistic sample documents on very first launch so users immediately
 * experience the library, editor filters, crop handles, OCR, and PDF export.
 */
export async function seedSampleDataIfFirstRun(): Promise<boolean> {
  if (wasSeeded()) return false;
  const existing = await db.documents.count();
  if (existing > 0) {
    markSeeded();
    return false;
  }

  const now = Date.now();
  const folderFinance: DocumentFolder = {
    id: 'folder_receipts',
    name: 'Invoices & Receipts',
    createdAt: now - 86400000 * 3,
  };
  const folderWork: DocumentFolder = {
    id: 'folder_office',
    name: 'Office Notes',
    createdAt: now - 86400000 * 2,
  };

  const inv = buildSampleInvoicePage();
  const invoiceDoc: ScanDocument = {
    id: 'doc_sample_invoice',
    name: 'Invoice 2026-0418 — Mekong Supply',
    folderId: folderFinance.id,
    createdAt: now - 3600000 * 5,
    updatedAt: now - 3600000 * 2,
    sizeBytes: 0,
    pages: [
      {
        id: 'page_inv_1',
        originalDataUrl: inv.dataUrl,
        thumbnailDataUrl: inv.thumbUrl,
        width: inv.width,
        height: inv.height,
        edits: {
          ...DEFAULT_EDIT_STATE,
          adjustments: { ...DEFAULT_EDIT_STATE.adjustments },
          cropQuad: [
            { x: 0.04, y: 0.029 },
            { x: 0.96, y: 0.029 },
            { x: 0.96, y: 0.971 },
            { x: 0.04, y: 0.971 },
          ],
          annotations: [],
        },
        createdAt: now - 3600000 * 5,
      },
    ],
  };
  invoiceDoc.sizeBytes = computeDocumentSizeBytes(invoiceDoc);

  const note1 = buildSampleNotesPage(1);
  const note2 = buildSampleNotesPage(2);
  const briefPages: ScannedPage[] = [
    {
      id: 'page_brief_1',
      originalDataUrl: note1.dataUrl,
      thumbnailDataUrl: note1.thumbUrl,
      width: note1.width,
      height: note1.height,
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
      createdAt: now - 86400000,
    },
    {
      id: 'page_brief_2',
      originalDataUrl: note2.dataUrl,
      thumbnailDataUrl: note2.thumbUrl,
      width: note2.width,
      height: note2.height,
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
      createdAt: now - 86400000 + 1000,
    },
  ];
  const briefDoc: ScanDocument = {
    id: 'doc_sample_brief',
    name: 'Quarterly Operations Brief',
    folderId: folderWork.id,
    createdAt: now - 86400000,
    updatedAt: now - 3600000 * 8,
    sizeBytes: 0,
    pages: briefPages,
  };
  briefDoc.sizeBytes = computeDocumentSizeBytes(briefDoc);

  await db.transaction('rw', db.folders, db.documents, async () => {
    await db.folders.bulkPut([folderFinance, folderWork]);
    await db.documents.bulkPut([invoiceDoc, briefDoc]);
  });

  markSeeded();
  return true;
}
