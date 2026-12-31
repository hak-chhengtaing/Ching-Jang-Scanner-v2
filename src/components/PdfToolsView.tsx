import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Loader2,
  Lock,
  LockOpen,
  RotateCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { formatTranslation } from '../i18n/translations';
import {
  DEFAULT_PDF_SETTINGS,
  type PdfCompression,
  type PdfToolTab,
  type SavedSignature,
} from '../types/scanner';
import {
  MAX_IMAGE_FILE_MB,
  MAX_PDF_FILE_MB,
  PDF_ACCEPT,
  SCAN_IMAGE_ACCEPT,
  validateImageFilesWithSignatures,
  validatePdfFiles,
} from '../utils/uploadValidation';
import {
  buildImagesZipBlob,
  buildSplitPdfEachPageZipBlob,
  compressPdfFile,
  convertImageFilesToPdfBytes,
  getPdfPageCount,
  loadPdfForOrganizing,
  mergePdfFiles,
  type OrganizePageSpec,
  renderPdfToImages,
  saveOrganizedPdf,
  splitPdfByIndices,
  unlockPasswordPdfFile,
} from '../utils/pdfEngine';
import {
  estimatePdfSizeBytes,
  formatBytes,
  getCompressionPreset,
  parsePageRanges,
  sanitizeFilename,
} from '../utils/pdfUtils';
import { ExportDialog, type ExportDialogSource } from './common/ExportDialog';
import { type DropzoneFileItem, FileDropzone } from './common/FileDropzone';
import { TxtToPdfPanel } from './pdf/TxtToPdfPanel';
import { SignPdfView } from './SignPdfView';

interface PdfToolsViewProps {
  t: TranslationDict;
  initialTab?: PdfToolTab;
  signatures: SavedSignature[];
  onSaveSignature: (sig: SavedSignature) => Promise<void>;
  onDeleteSignature: (id: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

const TOOL_TABS: PdfToolTab[] = [
  'images-to-pdf',
  'pdf-to-images',
  'merge',
  'split',
  'extract',
  'organize',
  'edit-sign',
  'compress',
  'unlock',
  'txt-to-pdf',
];

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/data:([^;]+)/);
  const mime = mimeMatch?.[1] || fallbackMime;
  const bin = atob(parts[1] || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

interface ImageQueueItem {
  id: string;
  file: File;
  previewUrl: string;
}

export function PdfToolsView({
  t,
  initialTab,
  signatures,
  onSaveSignature,
  onDeleteSignature,
  onNotify,
}: PdfToolsViewProps) {
  const [activeTab, setActiveTab] = useState<PdfToolTab>(initialTab ?? 'images-to-pdf');

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [progressMsg, setProgressMsg] = useState('');
  const [exportSource, setExportSource] = useState<ExportDialogSource | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  // Images -> PDF
  const [imgQueue, setImgQueue] = useState<ImageQueueItem[]>([]);
  const [imgCompression, setImgCompression] = useState<PdfCompression>('medium');
  const [imgPageNums, setImgPageNums] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [imgHeicWarning, setImgHeicWarning] = useState(false);

  // PDF -> Images
  const [p2iFile, setP2iFile] = useState<File | null>(null);
  const [p2iPages, setP2iPages] = useState<number>(0);
  const [p2iFormat, setP2iFormat] = useState<'image/png' | 'image/jpeg'>('image/png');
  const [p2iScale, setP2iScale] = useState(1.8);
  const [p2iResults, setP2iResults] = useState<
    Array<{ pageNumber: number; dataUrl: string; width: number; height: number }>
  >([]);
  const [p2iError, setP2iError] = useState<string | null>(null);

  // Merge PDFs
  const [mergeList, setMergeList] = useState<Array<{ id: string; file: File; pages: number }>>([]);
  const [mergeError, setMergeError] = useState<string | null>(null);

  // Split PDF
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitTotal, setSplitTotal] = useState(0);
  const [splitRange, setSplitRange] = useState('1');
  const [splitError, setSplitError] = useState<string | null>(null);

  // Organize PDF
  const [orgFile, setOrgFile] = useState<File | null>(null);
  const [orgSpecs, setOrgSpecs] = useState<OrganizePageSpec[]>([]);
  const [orgWatermark, setOrgWatermark] = useState('');
  const [orgStamp, setOrgStamp] = useState('');
  const [orgNumbers, setOrgNumbers] = useState(false);
  const [orgSign, setOrgSign] = useState(false);
  const [orgError, setOrgError] = useState<string | null>(null);

  // Compress PDF
  const [compFile, setCompFile] = useState<File | null>(null);
  const [compPages, setCompPages] = useState(0);
  const [compLevel, setCompLevel] = useState<PdfCompression>('medium');
  const [compResult, setCompResult] = useState<{ orig: number; next: number } | null>(null);
  const [compError, setCompError] = useState<string | null>(null);

  // Extract PDF
  const [extFile, setExtFile] = useState<File | null>(null);
  const [extTotal, setExtTotal] = useState(0);
  const [extRange, setExtRange] = useState('1');
  const [extError, setExtError] = useState<string | null>(null);

  // Unlock PDF
  const [unlockFile, setUnlockFile] = useState<File | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Clean up object URLs for Images->PDF thumbnails on unmount
  useEffect(() => {
    return () => {
      imgQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openFileExport = (
    blob: Blob,
    fileName: string,
    mimeType: string,
    fileLabel: 'PDF' | 'ZIP' | 'IMAGE',
    extras?: { dimensionsText?: string; previewUrl?: string },
  ) => {
    setExportSource({
      kind: 'file',
      blob,
      fileName,
      mimeType,
      fileLabel,
      dimensionsText: extras?.dimensionsText,
      previewUrl: extras?.previewUrl,
    });
    setExportOpen(true);
  };

  const moveItem = <T,>(arr: T[], idx: number, delta: -1 | 1): T[] => {
    const target = idx + delta;
    if (target < 0 || target >= arr.length) return arr;
    const next = [...arr];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    return next;
  };

  const formatPdfRejectMessage = (validation: Awaited<ReturnType<typeof validatePdfFiles>>): string | null => {
    const parts: string[] = [];
    if (validation.empty.length > 0) parts.push(t.validation.pdfEmpty);
    if (validation.tooLarge.length > 0) {
      parts.push(
        formatTranslation(t.validation.pdfTooLarge, {
          count: validation.tooLarge.length,
          max: MAX_PDF_FILE_MB,
        }),
      );
    }
    if (validation.invalidSignature.length > 0 || validation.unsupported.length > 0) {
      parts.push(t.validation.invalidPdfSignature);
    }
    if (validation.duplicates.length > 0 && parts.length === 0) {
      parts.push(
        formatTranslation(t.common.duplicateImagesSkipped, {
          count: validation.duplicates.length,
        }),
      );
    }
    return parts.length > 0 ? parts.join(' ') : null;
  };

  const handleSelectImagesToPdf = async (files: File[]) => {
    setImgError(null);
    setImgHeicWarning(false);
    const validation = await validateImageFilesWithSignatures(files, {
      existing: imgQueue.map((item) => item.file),
    });

    if (validation.heic.length > 0) {
      setImgHeicWarning(true);
      onNotify('warning', t.validation.heicTitle);
    }
    if (validation.invalidSignature.length > 0) {
      setImgError(t.validation.invalidImageSignature);
      onNotify('error', t.validation.invalidImageSignature);
    }
    if (validation.unsupported.length > 0) {
      const msg = formatTranslation(t.common.unsupportedImagesSkipped, {
        count: validation.unsupported.length,
      });
      setImgError((prev) => (prev ? `${prev} ${msg}` : msg));
      onNotify('error', msg);
    }
    if (validation.tooLarge.length > 0) {
      const msg = formatTranslation(t.common.tooLargeImagesSkipped, {
        count: validation.tooLarge.length,
        max: MAX_IMAGE_FILE_MB,
      });
      setImgError((prev) => (prev ? `${prev} ${msg}` : msg));
      onNotify('warning', msg);
    }
    if (validation.duplicates.length > 0) {
      onNotify(
        'info',
        formatTranslation(t.common.duplicateImagesSkipped, {
          count: validation.duplicates.length,
        }),
      );
    }

    if (validation.accepted.length > 0) {
      const additions: ImageQueueItem[] = validation.accepted.map((file, idx) => ({
        id: `${file.name}-${file.size}-${Date.now()}-${idx}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      setImgQueue((prev) => [...prev, ...additions]);
    }
  };

  const removeImageQueueItem = (id: string) => {
    setImgQueue((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const clearImageQueue = () => {
    imgQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setImgQueue([]);
    setImgError(null);
    setImgHeicWarning(false);
  };

  const runImagesToPdf = async () => {
    if (imgQueue.length === 0) return;
    setBusy(true);
    setProgress({ current: 0, total: imgQueue.length });
    try {
      const preset = getCompressionPreset(imgCompression);
      const bytes = await convertImageFilesToPdfBytes(
        imgQueue.map((q) => q.file),
        {
          ...DEFAULT_PDF_SETTINGS,
          compression: imgCompression,
          quality: preset.quality,
          dpi: preset.dpi,
          includePageNumbers: imgPageNums,
        },
        (cur, tot) => {
          setProgress({ current: cur, total: tot });
          setProgressMsg(`${cur}/${tot}`);
        },
      );
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      openFileExport(blob, 'ching-jang-images.pdf', 'application/pdf', 'PDF');
      onNotify('success', t.pdfTools.success);
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
      setProgress(null);
      setProgressMsg('');
    }
  };

  const handleSelectP2iFile = async (files: File[]) => {
    setP2iError(null);
    const validation = await validatePdfFiles(files.slice(0, 1));
    const msg = formatPdfRejectMessage(validation);
    if (msg) {
      setP2iError(msg);
      onNotify('error', msg);
    }
    const f = validation.accepted[0];
    if (!f) return;
    setBusy(true);
    try {
      const pages = await getPdfPageCount(f);
      setP2iFile(f);
      setP2iPages(pages);
      setP2iResults([]);
    } catch {
      setP2iError(t.pdfTools.failed);
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const runPdfToImages = async () => {
    if (!p2iFile) return;
    setBusy(true);
    setP2iResults([]);
    setProgress({ current: 0, total: Math.max(1, p2iPages) });
    try {
      const buf = await p2iFile.arrayBuffer();
      const rendered = await renderPdfToImages(buf, {
        format: p2iFormat,
        quality: 0.92,
        scale: p2iScale,
        onProgress: (cur, tot) => {
          setProgress({ current: cur, total: tot });
          setProgressMsg(`${t.pdfTools.pdfToImages.rendering} ${cur}/${tot}`);
        },
      });
      setP2iResults(rendered);
      onNotify('success', `${rendered.length} ${t.common.pages}`);
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
      setProgress(null);
      setProgressMsg('');
    }
  };

  const handleExportAllP2iZip = async () => {
    if (p2iResults.length === 0) return;
    setBusy(true);
    try {
      const ext = p2iFormat === 'image/png' ? 'png' : 'jpg';
      const blob = await buildImagesZipBlob(p2iResults, ext);
      const base = p2iFile ? sanitizeFilename(p2iFile.name.replace(/\.pdf$/i, '')) : 'pdf';
      openFileExport(blob, `${base}-pages.zip`, 'application/zip', 'ZIP');
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const handleAddMergeFiles = async (files: File[]) => {
    setMergeError(null);
    const validation = await validatePdfFiles(files, {
      existing: mergeList.map((m) => m.file),
    });
    const msg = formatPdfRejectMessage(validation);
    if (msg) {
      setMergeError(msg);
      onNotify(validation.duplicates.length > 0 && validation.invalidSignature.length === 0 && validation.tooLarge.length === 0 ? 'info' : 'error', msg);
    }
    if (validation.accepted.length === 0) return;

    setBusy(true);
    setProgress({ current: 0, total: validation.accepted.length });
    try {
      const additions: Array<{ id: string; file: File; pages: number }> = [];
      for (let i = 0; i < validation.accepted.length; i++) {
        const file = validation.accepted[i];
        setProgress({ current: i + 1, total: validation.accepted.length });
        const count = await getPdfPageCount(file);
        additions.push({ id: `${file.name}-${file.size}-${Date.now()}-${i}`, file, pages: count });
      }
      setMergeList((prev) => [...prev, ...additions]);
    } catch {
      setMergeError(t.pdfTools.failed);
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const runMerge = async () => {
    if (mergeList.length < 2) {
      onNotify('warning', t.pdfTools.merge.needTwo);
      return;
    }
    setBusy(true);
    try {
      const bytes = await mergePdfFiles(mergeList.map((m) => m.file));
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      openFileExport(blob, 'merged-document.pdf', 'application/pdf', 'PDF');
      onNotify('success', t.pdfTools.success);
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectSplitFile = async (files: File[]) => {
    setSplitError(null);
    const validation = await validatePdfFiles(files.slice(0, 1));
    const msg = formatPdfRejectMessage(validation);
    if (msg) {
      setSplitError(msg);
      onNotify('error', msg);
    }
    const f = validation.accepted[0];
    if (!f) return;
    setBusy(true);
    try {
      const count = await getPdfPageCount(f);
      setSplitFile(f);
      setSplitTotal(count);
      setSplitRange(count > 1 ? `1-${Math.min(2, count)}` : '1');
    } catch {
      setSplitError(t.pdfTools.failed);
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const runSplitRange = async () => {
    if (!splitFile || splitTotal <= 0) return;
    const indices = parsePageRanges(splitRange, splitTotal);
    if (indices.length === 0) {
      onNotify('warning', t.pdfTools.split.invalidRange);
      return;
    }
    setBusy(true);
    try {
      const bytes = await splitPdfByIndices(splitFile, indices);
      const base = sanitizeFilename(splitFile.name.replace(/\.pdf$/i, ''));
      openFileExport(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${base}-extracted.pdf`,
        'application/pdf',
        'PDF',
      );
      onNotify('success', t.pdfTools.success);
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const runSplitEach = async () => {
    if (!splitFile) return;
    setBusy(true);
    try {
      const blob = await buildSplitPdfEachPageZipBlob(splitFile);
      const base = sanitizeFilename(splitFile.name.replace(/\.pdf$/i, ''));
      openFileExport(blob, `${base}-split-pages.zip`, 'application/zip', 'ZIP');
      onNotify('success', t.pdfTools.success);
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadOrganizePdf = async (files: File[]) => {
    setOrgError(null);
    const validation = await validatePdfFiles(files.slice(0, 1));
    const msg = formatPdfRejectMessage(validation);
    if (msg) {
      setOrgError(msg);
      onNotify('error', msg);
    }
    const file = validation.accepted[0];
    if (!file) return;
    setBusy(true);
    try {
      const specs = await loadPdfForOrganizing(file);
      setOrgFile(file);
      setOrgSpecs(specs);
    } catch {
      setOrgError(t.pdfTools.failed);
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const runSaveOrganized = async () => {
    if (!orgFile || orgSpecs.length === 0) return;
    setBusy(true);
    try {
      const sigUrl = orgSign && signatures[0] ? signatures[0].dataUrl : undefined;
      const bytes = await saveOrganizedPdf(orgFile, orgSpecs, {
        watermarkText: orgWatermark,
        stampText: orgStamp,
        addPageNumbers: orgNumbers,
        signatureDataUrl: sigUrl,
      });
      const base = sanitizeFilename(orgFile.name.replace(/\.pdf$/i, ''));
      openFileExport(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${base}-edited.pdf`,
        'application/pdf',
        'PDF',
      );
      onNotify('success', t.pdfTools.success);
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectCompFile = async (files: File[]) => {
    setCompError(null);
    const validation = await validatePdfFiles(files.slice(0, 1));
    const msg = formatPdfRejectMessage(validation);
    if (msg) {
      setCompError(msg);
      onNotify('error', msg);
    }
    const f = validation.accepted[0];
    if (!f) return;
    setBusy(true);
    try {
      const cnt = await getPdfPageCount(f);
      setCompFile(f);
      setCompPages(cnt);
      setCompResult(null);
    } catch {
      setCompError(t.pdfTools.failed);
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const runCompress = async () => {
    if (!compFile) return;
    setBusy(true);
    setCompResult(null);
    setProgress({ current: 0, total: Math.max(1, compPages) });
    try {
      const res = await compressPdfFile(compFile, compLevel, (cur, tot) => {
        setProgress({ current: cur, total: tot });
        setProgressMsg(`${cur}/${tot}`);
      });
      setCompResult({ orig: res.originalBytes, next: res.compressedBytes });
      const base = sanitizeFilename(compFile.name.replace(/\.pdf$/i, ''));
      openFileExport(
        new Blob([res.bytes as BlobPart], { type: 'application/pdf' }),
        `${base}-compressed.pdf`,
        'application/pdf',
        'PDF',
      );
      onNotify(
        res.keptOriginal ? 'warning' : 'success',
        res.keptOriginal ? t.pdfTools.compress.keptOriginalWarning : t.pdfTools.success,
      );
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
      setProgress(null);
      setProgressMsg('');
    }
  };

  const handleSelectExtractFile = async (files: File[]) => {
    setExtError(null);
    const validation = await validatePdfFiles(files.slice(0, 1));
    const msg = formatPdfRejectMessage(validation);
    if (msg) {
      setExtError(msg);
      onNotify('error', msg);
    }
    const f = validation.accepted[0];
    if (!f) return;
    setBusy(true);
    try {
      const count = await getPdfPageCount(f);
      setExtFile(f);
      setExtTotal(count);
      setExtRange(count > 1 ? `1-${Math.min(2, count)}` : '1');
    } catch {
      setExtError(t.pdfTools.failed);
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const runExtractRange = async () => {
    if (!extFile || extTotal <= 0) return;
    const indices = parsePageRanges(extRange, extTotal);
    if (indices.length === 0) {
      onNotify('warning', t.pdfTools.split.invalidRange);
      return;
    }
    setBusy(true);
    try {
      const bytes = await splitPdfByIndices(extFile, indices);
      const base = sanitizeFilename(extFile.name.replace(/\.pdf$/i, ''));
      openFileExport(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${base}-pages.pdf`,
        'application/pdf',
        'PDF',
      );
      onNotify('success', t.pdfTools.success);
    } catch {
      onNotify('error', t.pdfTools.failed);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectUnlockFile = async (files: File[]) => {
    setUnlockError(null);
    const validation = await validatePdfFiles(files.slice(0, 1));
    const msg = formatPdfRejectMessage(validation);
    if (msg) {
      setUnlockError(msg);
      onNotify('error', msg);
    }
    const f = validation.accepted[0];
    if (!f) return;
    setUnlockFile(f);
    setUnlockPassword('');
  };

  const runUnlockPdf = async () => {
    if (!unlockFile) return;
    if (!unlockPassword.trim()) {
      onNotify('warning', t.pdfTools.unlock.passwordRequired);
      return;
    }
    setBusy(true);
    try {
      const bytes = await unlockPasswordPdfFile(unlockFile, unlockPassword, (cur, tot) => {
        setProgress({ current: cur, total: tot });
        setProgressMsg(`${cur}/${tot}`);
      });
      const base = sanitizeFilename(unlockFile.name.replace(/\.pdf$/i, ''));
      openFileExport(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${base}-unlocked.pdf`,
        'application/pdf',
        'PDF',
      );
      setUnlockPassword('');
      onNotify('success', t.pdfTools.unlock.success);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'PasswordException') {
        onNotify('error', t.pdfTools.unlock.wrongPassword);
      } else {
        onNotify('error', t.pdfTools.failed);
      }
    } finally {
      setBusy(false);
      setProgress(null);
      setProgressMsg('');
    }
  };

  const presetComp = getCompressionPreset(compLevel);
  const estCompBytes = compFile
    ? estimatePdfSizeBytes(Math.max(1, compPages), presetComp.quality, presetComp.dpi, compFile.size)
    : 0;

  const singlePdfItem = (file: File | null, pages?: number): DropzoneFileItem[] =>
    file
      ? [
          {
            id: `${file.name}-${file.size}`,
            name: file.name,
            size: file.size,
            type: file.type || 'application/pdf',
            meta: pages && pages > 0 ? `${pages} ${t.common.pages}` : undefined,
          },
        ]
      : [];

  return (
    <div className="flex-1 overflow-y-auto cj-scroll">
      <div
        className={`mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 ${
          activeTab === 'edit-sign' ? 'max-w-[1440px]' : 'max-w-5xl'
        }`}
      >
        <h1 className="cj-page-title font-bold text-slate-950 dark:text-white">
          {t.pdfTools.title}
        </h1>
        <p className="cj-page-subtitle mt-1 text-slate-600 dark:text-slate-400">
          {t.pdfTools.subtitle}
        </p>

        {/* Tool Tab Bar */}
        <div
          role="tablist"
          aria-label={t.pdfTools.title}
          className="mt-6 flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto lg:flex-wrap lg:overflow-x-visible cj-scroll"
        >
          {TOOL_TABS.map((tab) => (
            <button
              key={tab}
              role="tab"
              aria-selected={activeTab === tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`min-h-11 px-3.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.pdfTools.tabs[tab]}
            </button>
          ))}
        </div>

        {/* Active Tool Panel */}
        {activeTab === 'edit-sign' ? (
          <div className="mt-6 h-[calc(100dvh-13rem)] min-h-[480px] sm:min-h-[600px]">
            <SignPdfView
              t={t}
              signatures={signatures}
              onSaveSignature={onSaveSignature}
              onDeleteSignature={onDeleteSignature}
              onNotify={onNotify}
              embedded
            />
          </div>
        ) : (
          <div className="mt-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6">
            {/* IMAGES TO PDF */}
            {activeTab === 'images-to-pdf' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.imagesToPdf.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.imagesToPdf.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={SCAN_IMAGE_ACCEPT}
                  multiple
                  loading={busy}
                  progress={progress}
                  progressLabel={progressMsg || undefined}
                  error={imgError}
                  heicWarning={imgHeicWarning}
                  maxSizeMb={MAX_IMAGE_FILE_MB}
                  title={t.dropzone.dropImages}
                  subtitle={t.dropzone.acceptedImages}
                  buttonLabel={t.pdfTools.imagesToPdf.addImages}
                  onFilesSelected={handleSelectImagesToPdf}
                  onClearAll={imgQueue.length > 0 ? clearImageQueue : undefined}
                  onDismissError={() => setImgError(null)}
                />

                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={imgCompression}
                    onChange={(e) => setImgCompression(e.target.value as PdfCompression)}
                    className="min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="low">{t.pdfExport.compLow}</option>
                    <option value="medium">{t.pdfExport.compMedium}</option>
                    <option value="high">{t.pdfExport.compHigh}</option>
                  </select>

                  <label className="inline-flex min-h-11 items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer px-1">
                    <input
                      type="checkbox"
                      checked={imgPageNums}
                      onChange={(e) => setImgPageNums(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 h-4 w-4"
                    />
                    <span>{t.pdfExport.pageNumbers}</span>
                  </label>
                </div>

                {imgQueue.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">
                        {formatTranslation(t.dropzone.selectedCount, { count: imgQueue.length })}
                      </span>
                      <button
                        type="button"
                        onClick={clearImageQueue}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t.dropzone.clearAll}</span>
                      </button>
                    </div>
                    <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                      {imgQueue.map((item, i) => (
                        <li key={item.id} className="px-3 py-2.5 flex items-center justify-between gap-2.5">
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="font-mono tabular-nums text-xs text-slate-400 w-5 shrink-0">
                              {i + 1}
                            </span>
                            <img
                              src={item.previewUrl}
                              alt={item.file.name}
                              className="h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-slate-50 dark:bg-slate-800 cj-canvas-bg shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm text-slate-800 dark:text-slate-100 truncate">
                                {item.file.name}
                              </p>
                              <p className="text-[11px] text-slate-400 tabular-nums">
                                {formatBytes(item.file.size)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() => setImgQueue((arr) => moveItem(arr, i, -1))}
                              aria-label={t.pdfTools.imagesToPdf.moveUp}
                              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <ArrowUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={i === imgQueue.length - 1}
                              onClick={() => setImgQueue((arr) => moveItem(arr, i, 1))}
                              aria-label={t.pdfTools.imagesToPdf.moveDown}
                              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <ArrowDown className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeImageQueueItem(item.id)}
                              aria-label={t.common.delete}
                              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={imgQueue.length === 0 || busy}
                    onClick={runImagesToPdf}
                    className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span>{busy && progressMsg ? progressMsg : t.pdfTools.imagesToPdf.convert}</span>
                  </button>
                </div>
              </div>
            )}

            {/* PDF TO IMAGES */}
            {activeTab === 'pdf-to-images' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.pdfToImages.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.pdfToImages.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={PDF_ACCEPT}
                  multiple={false}
                  loading={busy}
                  progress={progress}
                  progressLabel={progressMsg || undefined}
                  error={p2iError}
                  maxSizeMb={MAX_PDF_FILE_MB}
                  title={t.dropzone.dropPdf}
                  subtitle={t.dropzone.acceptedPdf}
                  buttonLabel={p2iFile ? t.dropzone.replaceFile : t.pdfTools.pdfToImages.choosePdf}
                  files={singlePdfItem(p2iFile, p2iPages)}
                  onFilesSelected={handleSelectP2iFile}
                  onRemoveFile={() => {
                    setP2iFile(null);
                    setP2iPages(0);
                    setP2iResults([]);
                  }}
                  onDismissError={() => setP2iError(null)}
                />

                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={p2iFormat}
                    onChange={(e) => setP2iFormat(e.target.value as 'image/png' | 'image/jpeg')}
                    className="min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="image/png">PNG</option>
                    <option value="image/jpeg">JPG</option>
                  </select>

                  <select
                    value={p2iScale}
                    onChange={(e) => setP2iScale(Number(e.target.value))}
                    className="min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={1.2}>1.2× (Fast)</option>
                    <option value={1.8}>1.8× (Balanced)</option>
                    <option value={2.5}>2.5× (High DPI)</option>
                  </select>

                  <button
                    type="button"
                    disabled={!p2iFile || busy}
                    onClick={runPdfToImages}
                    className="inline-flex min-h-11 items-center gap-2 px-5 py-2 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                  >
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{busy && progressMsg ? progressMsg : t.pdfTools.pdfToImages.render}</span>
                  </button>
                </div>

                {p2iResults.length > 0 && (
                  <div className="space-y-4">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleExportAllP2iZip}
                        className="inline-flex min-h-11 items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t.pdfTools.pdfToImages.downloadAll}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                      {p2iResults.map((img) => {
                        const ext = p2iFormat === 'image/png' ? 'png' : 'jpg';
                        const base = p2iFile
                          ? sanitizeFilename(p2iFile.name.replace(/\.pdf$/i, ''))
                          : 'pdf';
                        return (
                          <div
                            key={img.pageNumber}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-800"
                          >
                            <img
                              src={img.dataUrl}
                              alt={`Page ${img.pageNumber}`}
                              className="w-full aspect-[3/4] object-contain bg-white"
                            />
                            <div className="px-2.5 py-2 flex items-center justify-between text-xs border-t border-slate-200 dark:border-slate-700">
                              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                #{img.pageNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  openFileExport(
                                    dataUrlToBlob(img.dataUrl, p2iFormat),
                                    `${base}-page-${img.pageNumber}.${ext}`,
                                    p2iFormat,
                                    'IMAGE',
                                    {
                                      dimensionsText: `${img.width} × ${img.height} px`,
                                      previewUrl: img.dataUrl,
                                    },
                                  )
                                }
                                className="min-h-8 px-2 font-medium text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {t.common.export}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* MERGE PDFs */}
            {activeTab === 'merge' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.merge.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.merge.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={PDF_ACCEPT}
                  multiple
                  loading={busy}
                  progress={progress}
                  error={mergeError}
                  maxSizeMb={MAX_PDF_FILE_MB}
                  title={t.dropzone.dropPdfs}
                  subtitle={t.dropzone.acceptedPdf}
                  buttonLabel={t.pdfTools.merge.addPdfs}
                  onFilesSelected={handleAddMergeFiles}
                  onClearAll={mergeList.length > 0 ? () => setMergeList([]) : undefined}
                  onDismissError={() => setMergeError(null)}
                />

                {mergeList.length > 0 && (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                    {mergeList.map((item, i) => (
                      <li key={item.id} className="px-3 py-2.5 flex items-center justify-between gap-2.5">
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span className="font-mono tabular-nums text-xs text-slate-400 w-5 shrink-0">
                            {i + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm text-slate-800 dark:text-slate-100 truncate">
                              {item.file.name}
                            </p>
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              {item.pages} {t.common.pages} · {formatBytes(item.file.size)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => setMergeList((arr) => moveItem(arr, i, -1))}
                            aria-label={t.pdfTools.imagesToPdf.moveUp}
                            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={i === mergeList.length - 1}
                            onClick={() => setMergeList((arr) => moveItem(arr, i, 1))}
                            aria-label={t.pdfTools.imagesToPdf.moveDown}
                            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setMergeList((arr) => arr.filter((_, idx) => idx !== i))}
                            aria-label={t.common.delete}
                            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {mergeList.reduce((s, m) => s + m.pages, 0)} {t.pdfTools.merge.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={mergeList.length < 2 || busy}
                    onClick={runMerge}
                    className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span>{t.pdfTools.merge.mergeBtn}</span>
                  </button>
                </div>
              </div>
            )}

            {/* SPLIT PDF */}
            {activeTab === 'split' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.split.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.split.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={PDF_ACCEPT}
                  multiple={false}
                  loading={busy}
                  error={splitError}
                  maxSizeMb={MAX_PDF_FILE_MB}
                  title={t.dropzone.dropPdf}
                  subtitle={t.dropzone.acceptedPdf}
                  buttonLabel={splitFile ? t.dropzone.replaceFile : t.pdfTools.split.choosePdf}
                  files={singlePdfItem(splitFile, splitTotal)}
                  onFilesSelected={handleSelectSplitFile}
                  onRemoveFile={() => {
                    setSplitFile(null);
                    setSplitTotal(0);
                  }}
                  onDismissError={() => setSplitError(null)}
                />

                {splitFile && (
                  <div className="space-y-4 pt-2">
                    <div className="max-w-sm">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        {t.pdfTools.split.rangeLabel}
                      </label>
                      <input
                        type="text"
                        value={splitRange}
                        onChange={(e) => setSplitRange(e.target.value)}
                        placeholder={t.pdfTools.split.rangePlaceholder}
                        className="w-full min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={runSplitRange}
                        className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                      >
                        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>{t.pdfTools.split.splitBtn}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={runSplitEach}
                        className="inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Download className="w-4 h-4" />
                        <span>{t.pdfTools.split.extractEach}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ORGANIZE / EDIT / WATERMARK / SIGN PDF */}
            {activeTab === 'organize' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.organize.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.organize.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={PDF_ACCEPT}
                  multiple={false}
                  loading={busy}
                  error={orgError}
                  maxSizeMb={MAX_PDF_FILE_MB}
                  title={t.dropzone.dropPdf}
                  subtitle={t.dropzone.acceptedPdf}
                  buttonLabel={orgFile ? t.dropzone.replaceFile : t.pdfTools.organize.choosePdf}
                  files={singlePdfItem(orgFile, orgSpecs.length)}
                  onFilesSelected={handleLoadOrganizePdf}
                  onRemoveFile={() => {
                    setOrgFile(null);
                    setOrgSpecs([]);
                  }}
                  onDismissError={() => setOrgError(null)}
                />

                {orgSpecs.length > 0 && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          {t.pdfTools.organize.watermarkLabel}
                        </label>
                        <input
                          type="text"
                          value={orgWatermark}
                          onChange={(e) => setOrgWatermark(e.target.value)}
                          placeholder={t.pdfExport.watermarkPlaceholder}
                          className="w-full min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          {t.pdfTools.organize.stampTextLabel}
                        </label>
                        <input
                          type="text"
                          value={orgStamp}
                          onChange={(e) => setOrgStamp(e.target.value)}
                          placeholder={t.pdfTools.organize.stampTextPlaceholder}
                          className="w-full min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-5 text-sm">
                      <label className="inline-flex min-h-10 items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={orgNumbers}
                          onChange={(e) => setOrgNumbers(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 h-4 w-4"
                        />
                        <span>{t.pdfTools.organize.addPageNumbers}</span>
                      </label>
                      <label className="inline-flex min-h-10 items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={orgSign}
                          disabled={signatures.length === 0}
                          onChange={(e) => setOrgSign(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 h-4 w-4 disabled:opacity-40"
                        />
                        <span>{t.pdfTools.organize.applySignature}</span>
                      </label>
                      {signatures.length === 0 && (
                        <span className="text-xs text-slate-400 self-center">
                          {t.pdfTools.organize.noSigSaved}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                      {orgSpecs.map((spec, idx) => (
                        <div
                          key={spec.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-800"
                        >
                          <div className="aspect-[3/4] bg-white flex items-center justify-center p-2 overflow-hidden">
                            <img
                              src={spec.thumbnailDataUrl}
                              alt={`Page ${idx + 1}`}
                              style={{ transform: `rotate(${spec.rotation}deg)` }}
                              className="max-w-full max-h-full object-contain transition-transform"
                            />
                          </div>
                          <div className="px-1.5 py-1.5 flex items-center justify-between border-t border-slate-200 dark:border-slate-700">
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 pl-1">
                              {idx + 1}
                            </span>
                            <div className="flex items-center">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => setOrgSpecs((arr) => moveItem(arr, idx, -1))}
                                aria-label={t.pdfTools.imagesToPdf.moveUp}
                                className="flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-white"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setOrgSpecs((arr) =>
                                    arr.map((s) =>
                                      s.id === spec.id
                                        ? { ...s, rotation: (s.rotation + 90) % 360 }
                                        : s,
                                    ),
                                  )
                                }
                                aria-label={t.pdfTools.organize.rotateBtn}
                                className="flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-700 dark:hover:text-white"
                              >
                                <RotateCw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setOrgSpecs((arr) => {
                                    const copy = [...arr];
                                    copy.splice(idx + 1, 0, {
                                      ...spec,
                                      id: `${spec.id}_dup_${Date.now()}`,
                                    });
                                    return copy;
                                  })
                                }
                                aria-label={t.pdfTools.organize.dupBtn}
                                className="flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-700 dark:hover:text-white"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={orgSpecs.length <= 1}
                                onClick={() => setOrgSpecs((arr) => arr.filter((s) => s.id !== spec.id))}
                                aria-label={t.pdfTools.organize.delBtn}
                                className="flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={runSaveOrganized}
                        className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                      >
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                        <span>{t.pdfTools.organize.saveBtn}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* COMPRESS PDF */}
            {activeTab === 'compress' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.compress.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.compress.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={PDF_ACCEPT}
                  multiple={false}
                  loading={busy}
                  progress={progress}
                  progressLabel={progressMsg || undefined}
                  error={compError}
                  maxSizeMb={MAX_PDF_FILE_MB}
                  title={t.dropzone.dropPdf}
                  subtitle={t.dropzone.acceptedPdf}
                  buttonLabel={compFile ? t.dropzone.replaceFile : t.pdfTools.compress.choosePdf}
                  files={singlePdfItem(compFile, compPages)}
                  onFilesSelected={handleSelectCompFile}
                  onRemoveFile={() => {
                    setCompFile(null);
                    setCompPages(0);
                    setCompResult(null);
                  }}
                  onDismissError={() => setCompError(null)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 max-w-xl">
                  {(['low', 'medium', 'high'] as PdfCompression[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setCompLevel(lvl)}
                      className={`min-h-11 px-3 py-2.5 text-xs font-medium rounded-lg border transition-colors ${
                        compLevel === lvl
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {lvl === 'low'
                        ? t.pdfExport.compLow
                        : lvl === 'medium'
                          ? t.pdfExport.compMedium
                          : t.pdfExport.compHigh}
                    </button>
                  ))}
                </div>

                <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-3.5 py-2.5 max-w-2xl leading-relaxed">
                  {t.pdfTools.compress.warning}
                </p>

                {compFile && (
                  <div className="pt-2 flex flex-wrap items-center gap-6 text-sm border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <span className="block text-xs text-slate-500">
                        {t.pdfTools.compress.originalSize}
                      </span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatBytes(compFile.size)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-slate-500">
                        {t.pdfTools.compress.estimatedSize}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                        ~{formatBytes(estCompBytes)}
                      </span>
                    </div>
                    {compResult && (
                      <div>
                        <span className="block text-xs text-slate-500">
                          {t.pdfTools.compress.actualSize}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatBytes(compResult.next)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    disabled={!compFile || busy}
                    onClick={runCompress}
                    className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span>{busy && progressMsg ? progressMsg : t.pdfTools.compress.compressBtn}</span>
                  </button>
                </div>
              </div>
            )}

            {/* EXTRACT PAGES */}
            {activeTab === 'extract' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.extract.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.extract.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={PDF_ACCEPT}
                  multiple={false}
                  loading={busy}
                  error={extError}
                  maxSizeMb={MAX_PDF_FILE_MB}
                  title={t.dropzone.dropPdf}
                  subtitle={t.dropzone.acceptedPdf}
                  buttonLabel={extFile ? t.dropzone.replaceFile : t.pdfTools.split.choosePdf}
                  files={singlePdfItem(extFile, extTotal)}
                  onFilesSelected={handleSelectExtractFile}
                  onRemoveFile={() => {
                    setExtFile(null);
                    setExtTotal(0);
                  }}
                  onDismissError={() => setExtError(null)}
                />

                {extFile && (
                  <div className="space-y-4 pt-2">
                    <div className="max-w-sm">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        {t.pdfTools.split.rangeLabel}
                      </label>
                      <input
                        type="text"
                        value={extRange}
                        onChange={(e) => setExtRange(e.target.value)}
                        placeholder={t.pdfTools.split.rangePlaceholder}
                        className="w-full min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={runExtractRange}
                      className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Scissors className="w-4 h-4" />}
                      <span>{t.pdfTools.extract.extractBtn}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* UNLOCK PDF + HONEST PROTECT LIMITATION */}
            {activeTab === 'unlock' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {t.pdfTools.unlock.title}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.pdfTools.unlock.desc}
                  </p>
                </div>

                <FileDropzone
                  t={t}
                  accept={PDF_ACCEPT}
                  multiple={false}
                  loading={busy}
                  progress={progress}
                  progressLabel={progressMsg || undefined}
                  error={unlockError}
                  maxSizeMb={MAX_PDF_FILE_MB}
                  title={t.dropzone.dropPdf}
                  subtitle={t.dropzone.acceptedPdf}
                  buttonLabel={unlockFile ? t.dropzone.replaceFile : t.pdfTools.unlock.choosePdf}
                  files={singlePdfItem(unlockFile)}
                  onFilesSelected={handleSelectUnlockFile}
                  onRemoveFile={() => {
                    setUnlockFile(null);
                    setUnlockPassword('');
                  }}
                  onDismissError={() => setUnlockError(null)}
                />

                {unlockFile && (
                  <div className="max-w-sm space-y-3 pt-1">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        {t.pdfTools.unlock.passwordLabel}
                      </label>
                      <input
                        type="password"
                        value={unlockPassword}
                        onChange={(e) => setUnlockPassword(e.target.value)}
                        placeholder={t.pdfTools.unlock.passwordPlaceholder}
                        className="w-full min-h-11 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={runUnlockPdf}
                      className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45"
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LockOpen className="w-4 h-4" />}
                      <span>{busy && progressMsg ? progressMsg : t.pdfTools.unlock.unlockBtn}</span>
                    </button>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 flex gap-2.5 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{t.pdfTools.unlock.encryptLimitNote}</span>
                </div>
              </div>
            )}

            {/* TXT TO PDF (Mixed Khmer + English Unicode) */}
            {activeTab === 'txt-to-pdf' && <TxtToPdfPanel t={t} onNotify={onNotify} />}
          </div>
        )}
      </div>

      <ExportDialog
        open={exportOpen}
        t={t}
        source={exportSource}
        onClose={() => setExportOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
