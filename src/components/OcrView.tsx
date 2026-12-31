import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Eye,
  Loader2,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Share2,
  Square,
  Trash2,
} from 'lucide-react';
import { formatTranslation, type TranslationDict } from '../i18n/translations';
import type { OcrLanguage, ScanDocument } from '../types/scanner';
import { generateId, processUploadedImageFile } from '../utils/canvasEngine';
import { createOcrSession, type OcrProgress, type OcrSession } from '../utils/ocrEngine';
import {
  DEFAULT_OCR_PREPROCESS,
  type OcrPreprocessMode,
  type OcrPreprocessOptions,
  prepareOcrWorkingImage,
} from '../utils/ocrPreprocessing';
import { sanitizeFilename } from '../utils/pdfUtils';
import {
  MAX_IMAGE_FILE_BYTES,
  MAX_IMAGE_FILE_MB,
  SCAN_IMAGE_ACCEPT,
  validateImageFilesWithSignatures,
} from '../utils/uploadValidation';
import { ExportDialog } from './common/ExportDialog';
import { type DropzoneFileItem, FileDropzone } from './common/FileDropzone';

interface OcrQueueItem {
  id: string;
  name: string;
  size: number;
  mime: string;
  dataUrl: string;
  thumbnailUrl: string;
}

interface OcrViewProps {
  t: TranslationDict;
  documents: ScanDocument[];
  onSaveOcrToPage: (docId: string, pageId: string, text: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

export function OcrView({ t, documents, onSaveOcrToPage, onNotify }: OcrViewProps) {
  const [sourceMode, setSourceMode] = useState<'library' | 'upload'>(
    documents.length > 0 ? 'library' : 'upload',
  );
  const [selectedDocId, setSelectedDocId] = useState<string>(documents[0]?.id ?? '');
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [allPagesMode, setAllPagesMode] = useState(false);

  // Multi-image upload queue
  const [uploadQueue, setUploadQueue] = useState<OcrQueueItem[]>([]);
  const [activeUploadIdx, setActiveUploadIdx] = useState(0);
  const [validating, setValidating] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [heicWarning, setHeicWarning] = useState(false);

  const [language, setLanguage] = useState<OcrLanguage>('eng');
  const [modelCacheStatus, setModelCacheStatus] = useState<'cached' | 'online' | 'unknown'>('unknown');

  // Optional preprocessing & orientation
  const [preprocess, setPreprocess] = useState<OcrPreprocessOptions>({ ...DEFAULT_OCR_PREPROCESS });
  const [processedPreviewUrl, setProcessedPreviewUrl] = useState<string | null>(null);
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);
  const [resizedNotice, setResizedNotice] = useState<string | null>(null);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState('');
  const [pageProgress, setPageProgress] = useState<{ current: number; total: number } | null>(null);
  const [txtExportOpen, setTxtExportOpen] = useState(false);

  const cancelRequestedRef = useRef(false);
  const sessionRef = useRef<OcrSession | null>(null);

  const activeDoc = documents.find((d) => d.id === selectedDocId) ?? documents[0];
  const activePage = activeDoc?.pages[selectedPageIdx] ?? activeDoc?.pages[0];
  const activeUpload = uploadQueue[activeUploadIdx] ?? uploadQueue[0];

  const activePreviewUrl =
    sourceMode === 'upload' ? activeUpload?.dataUrl ?? null : activePage?.originalDataUrl ?? null;

  // Cleanup running worker on unmount
  useEffect(() => {
    return () => {
      cancelRequestedRef.current = true;
      const session = sessionRef.current;
      sessionRef.current = null;
      if (session) void session.terminate();
    };
  }, []);

  // Best-effort offline cache check for Tesseract language models
  useEffect(() => {
    let active = true;
    const check = async () => {
      if (typeof window === 'undefined' || !('caches' in window)) {
        if (active) setModelCacheStatus('unknown');
        return;
      }
      try {
        const names = await caches.keys();
        const langs = language === 'eng+khm' ? ['eng', 'khm'] : [language];
        const urls: string[] = [];
        for (const name of names) {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          keys.forEach((req) => urls.push(req.url.toLowerCase()));
        }
        const allCached = langs.every((l) => urls.some((u) => u.includes(`${l}.traineddata`)));
        if (active) setModelCacheStatus(allCached ? 'cached' : 'online');
      } catch {
        if (active) setModelCacheStatus('unknown');
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, [language]);

  // Live preview of OCR preprocessing / rotation (does not touch originals)
  useEffect(() => {
    if (!activePreviewUrl) {
      setProcessedPreviewUrl(null);
      setResizedNotice(null);
      return;
    }
    const isDefault =
      preprocess.mode === 'none' &&
      preprocess.brightness === 0 &&
      preprocess.contrast === 0 &&
      preprocess.rotationDeg === 0;
    if (isDefault) {
      setProcessedPreviewUrl(null);
      setResizedNotice(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void prepareOcrWorkingImage(activePreviewUrl, { ...preprocess, maxEdge: 1400 })
        .then((res) => {
          if (cancelled) return;
          setProcessedPreviewUrl(res.dataUrl);
          setResizedNotice(
            res.originalWidth > preprocess.maxEdge || res.originalHeight > preprocess.maxEdge
              ? formatTranslation(t.ocrPreprocess.resizedNotice, {
                  w: preprocess.maxEdge,
                  h: preprocess.maxEdge,
                })
              : null,
          );
        })
        .catch(() => {
          if (!cancelled) setProcessedPreviewUrl(null);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePreviewUrl, preprocess, t.ocrPreprocess.resizedNotice]);

  const handleUploadFiles = async (files: File[]) => {
    setValidating(true);
    setUploadError(null);
    setHeicWarning(false);
    try {
      const validation = await validateImageFilesWithSignatures(files, {
        existing: uploadQueue.map((item) => ({ name: item.name, size: item.size })),
        maxBytes: MAX_IMAGE_FILE_BYTES,
      });

      if (validation.heic.length > 0) setHeicWarning(true);
      const msgs: string[] = [];
      if (validation.unsupported.length > 0) {
        msgs.push(
          formatTranslation(t.common.unsupportedImagesSkipped, {
            count: validation.unsupported.length,
          }),
        );
      }
      if (validation.invalidSignature.length > 0) {
        msgs.push(t.validation.invalidImageSignature);
      }
      if (validation.tooLarge.length > 0) {
        msgs.push(
          formatTranslation(t.common.tooLargeImagesSkipped, {
            count: validation.tooLarge.length,
            max: MAX_IMAGE_FILE_MB,
          }),
        );
      }
      if (validation.empty.length > 0) {
        msgs.push(
          formatTranslation(t.common.emptyImagesSkipped, {
            count: validation.empty.length,
          }),
        );
      }
      if (validation.duplicates.length > 0) {
        msgs.push(
          formatTranslation(t.common.duplicateImagesSkipped, {
            count: validation.duplicates.length,
          }),
        );
      }
      if (msgs.length > 0) {
        setUploadError(msgs.join(' '));
      }

      const added: OcrQueueItem[] = [];
      for (const file of validation.accepted) {
        try {
          const processed = await processUploadedImageFile(file);
          if (processed.wasResized) {
            onNotify(
              'info',
              formatTranslation(t.validation.resizedToCanvasLimit, {
                w: processed.width,
                h: processed.height,
                ow: processed.originalWidth,
                oh: processed.originalHeight,
              }),
            );
          }
          added.push({
            id: generateId('ocrimg'),
            name: file.name,
            size: file.size,
            mime: processed.mime,
            dataUrl: processed.originalDataUrl,
            thumbnailUrl: processed.thumbnailDataUrl,
          });
        } catch {
          setUploadError(t.dashboard.invalidFile);
        }
      }
      if (added.length > 0) {
        setUploadQueue((prev) => [...prev, ...added]);
        setErrorMsg(null);
      }
    } finally {
      setValidating(false);
    }
  };

  const moveQueueItem = (index: number, delta: -1 | 1) => {
    setUploadQueue((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
    if (activeUploadIdx === index) {
      setActiveUploadIdx(Math.max(0, Math.min(uploadQueue.length - 1, index + delta)));
    }
  };

  const handleCancelOcr = () => {
    cancelRequestedRef.current = true;
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) void session.terminate();
  };

  const handleRunOcr = async () => {
    setErrorMsg(null);
    const targets: Array<{ url: string; num: number }> = [];

    if (sourceMode === 'upload') {
      if (uploadQueue.length === 0) {
        setErrorMsg(t.ocr.noImageError);
        return;
      }
      uploadQueue.forEach((item, idx) => targets.push({ url: item.dataUrl, num: idx + 1 }));
    } else {
      if (!activeDoc || activeDoc.pages.length === 0) {
        setErrorMsg(t.ocr.noImageError);
        return;
      }
      if (allPagesMode) {
        activeDoc.pages.forEach((p, idx) => targets.push({ url: p.originalDataUrl, num: idx + 1 }));
      } else if (activePage) {
        targets.push({ url: activePage.originalDataUrl, num: selectedPageIdx + 1 });
      }
    }

    setRunning(true);
    cancelRequestedRef.current = false;
    setPageProgress(targets.length > 1 ? { current: 0, total: targets.length } : null);
    try {
      const session = await createOcrSession(language, (p) => setProgress(p));
      sessionRef.current = session;
      const parts: string[] = [];
      let anyResized = false;

      for (const target of targets) {
        if (cancelRequestedRef.current) break;
        setPageProgress({ current: target.num, total: targets.length });
        const working = await prepareOcrWorkingImage(target.url, preprocess);
        if (working.resized) anyResized = true;

        const res = await session.recognize(working.dataUrl, (p) => setProgress(p));
        if (targets.length > 1) {
          parts.push(`--- ${t.ocr.pageHeader} ${target.num} ---\n${res.text}`);
        } else {
          parts.push(res.text);
        }
        if (parts.length > 0) setExtractedText(parts.join('\n\n').trim());
      }

      if (anyResized) {
        onNotify(
          'info',
          formatTranslation(t.ocrPreprocess.resizedNotice, {
            w: preprocess.maxEdge,
            h: preprocess.maxEdge,
          }),
        );
      }

      if (cancelRequestedRef.current) {
        onNotify('info', t.ocr.cancelled);
      } else {
        setExtractedText(parts.join('\n\n').trim());
      }
    } catch (err) {
      if (!cancelRequestedRef.current) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('KHMER_OCR_LOAD_ERROR') || language === 'khm' || language === 'eng+khm') {
          setErrorMsg(t.ocr.khmerLoadError);
        } else {
          setErrorMsg(t.ocr.genericError);
        }
      } else {
        onNotify('info', t.ocr.cancelled);
      }
    } finally {
      const session = sessionRef.current;
      sessionRef.current = null;
      if (session) await session.terminate();
      setRunning(false);
      setProgress(null);
      setPageProgress(null);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(extractedText);
      onNotify('success', t.common.copied);
    } catch {
      onNotify('warning', t.common.error);
    }
  };

  const txtBlob = useMemo(
    () => new Blob([extractedText], { type: 'text/plain;charset=utf-8' }),
    [extractedText],
  );
  const txtFileName = useMemo(() => {
    const base = (activeUpload?.name || activeDoc?.name || 'ocr-text').replace(/\.[^.]+$/, '');
    return `${sanitizeFilename(base, 'ocr-text')}.txt`;
  }, [activeUpload?.name, activeDoc?.name]);

  const dropzoneFiles: DropzoneFileItem[] = uploadQueue.map((item) => ({
    id: item.id,
    name: item.name,
    size: item.size,
    type: item.mime,
    previewUrl: item.thumbnailUrl,
  }));

  const charCount = extractedText.length;
  const wordCount = extractedText.trim() ? extractedText.trim().split(/\s+/).length : 0;

  const displayPreview =
    !showOriginalCompare && processedPreviewUrl ? processedPreviewUrl : activePreviewUrl;

  return (
    <div className="flex-1 overflow-y-auto cj-scroll">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
        <h1 className="cj-page-title font-bold text-slate-950 dark:text-white">
          {t.ocr.title}
        </h1>
        <p className="cj-page-subtitle mt-1 text-slate-600 dark:text-slate-400">{t.ocr.subtitle}</p>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Source & Controls */}
          <div className="lg:col-span-5 space-y-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {t.ocr.sourceSection}
              </span>
              <div className="inline-flex w-full p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setSourceMode('library')}
                  className={`flex-1 min-h-10 text-xs font-medium rounded-lg transition-colors ${
                    sourceMode === 'library'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.ocr.useCurrentDoc}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('upload')}
                  className={`flex-1 min-h-10 text-xs font-medium rounded-lg transition-colors ${
                    sourceMode === 'upload'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.ocr.uploadImage}
                </button>
              </div>
            </div>

            {sourceMode === 'library' ? (
              documents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.ocr.emptyDocs}</p>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      {t.ocr.selectDoc}
                    </label>
                    <select
                      value={activeDoc?.id ?? ''}
                      onChange={(e) => {
                        setSelectedDocId(e.target.value);
                        setSelectedPageIdx(0);
                      }}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      {documents.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.name} ({doc.pages.length})
                        </option>
                      ))}
                    </select>
                  </div>

                  {activeDoc && activeDoc.pages.length > 1 && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label className="inline-flex min-h-10 items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allPagesMode}
                          onChange={(e) => setAllPagesMode(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <span>{t.ocr.allPagesMode}</span>
                      </label>
                      {!allPagesMode && (
                        <select
                          value={selectedPageIdx}
                          onChange={(e) => setSelectedPageIdx(Number(e.target.value))}
                          className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        >
                          {activeDoc.pages.map((_, idx) => (
                            <option key={idx} value={idx}>
                              {t.common.page} {idx + 1}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="space-y-3">
                <FileDropzone
                  t={t}
                  accept={SCAN_IMAGE_ACCEPT}
                  multiple
                  variant="compact"
                  loading={validating}
                  error={uploadError}
                  heicWarning={heicWarning}
                  maxSizeMb={MAX_IMAGE_FILE_MB}
                  title={t.ocr.uploadImage}
                  subtitle="JPG, PNG, WebP"
                  files={dropzoneFiles}
                  onFilesSelected={(f) => void handleUploadFiles(f)}
                  onRemoveFile={(id) => {
                    setUploadQueue((prev) => prev.filter((item) => item.id !== id));
                    setActiveUploadIdx(0);
                  }}
                  onClearAll={() => {
                    setUploadQueue([]);
                    setActiveUploadIdx(0);
                    setUploadError(null);
                    setHeicWarning(false);
                  }}
                  onDismissError={() => setUploadError(null)}
                />

                {/* Reorder controls for multi-page OCR queue */}
                {uploadQueue.length > 1 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-2.5 space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      {t.ocrPreprocess.queueTitle}
                    </p>
                    {uploadQueue.map((item, idx) => (
                      <div
                        key={item.id}
                        className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs cursor-pointer ${
                          idx === activeUploadIdx
                            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                        onClick={() => setActiveUploadIdx(idx)}
                      >
                        <span className="font-mono text-[11px] w-4">{idx + 1}.</span>
                        <span className="truncate flex-1">{item.name}</span>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            moveQueueItem(idx, -1);
                          }}
                          aria-label={t.ocrPreprocess.moveUp}
                          className="flex h-8 w-8 items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === uploadQueue.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            moveQueueItem(idx, 1);
                          }}
                          aria-label={t.ocrPreprocess.moveDown}
                          className="flex h-8 w-8 items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setUploadQueue((prev) => prev.filter((x) => x.id !== item.id));
                          }}
                          aria-label={t.common.delete}
                          className="flex h-8 w-8 items-center justify-center rounded hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Preview with Original/Processed toggle */}
            {displayPreview && (
              <div className="space-y-2">
                <div className="aspect-[3/4] max-h-56 mx-auto rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 cj-canvas-bg">
                  <img
                    src={displayPreview}
                    alt={activeUpload?.name || activeDoc?.name || 'OCR preview'}
                    className="w-full h-full object-contain"
                  />
                </div>
                {processedPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => setShowOriginalCompare((v) => !v)}
                    className="mx-auto flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>
                      {showOriginalCompare
                        ? t.ocrPreprocess.compareProcessed
                        : t.ocrPreprocess.compareOriginal}
                    </span>
                  </button>
                )}
                {resizedNotice && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                    {resizedNotice}
                  </p>
                )}
              </div>
            )}

            {/* Preprocessing & Orientation controls */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t.ocrPreprocess.panelTitle}
              </p>

              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'none', label: t.ocrPreprocess.modeNone },
                    { id: 'grayscale', label: t.ocrPreprocess.modeGrayscale },
                    { id: 'enhanced', label: t.ocrPreprocess.modeEnhanced },
                    { id: 'binarize', label: t.ocrPreprocess.modeBinarize },
                  ] as Array<{ id: OcrPreprocessMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPreprocess((p) => ({ ...p, mode: m.id }))}
                    className={`min-h-10 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                      preprocess.mode === m.id
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>{t.ocrPreprocess.brightness}</span>
                    <span className="font-mono tabular-nums">{preprocess.brightness}</span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    value={preprocess.brightness}
                    onChange={(e) =>
                      setPreprocess((p) => ({ ...p, brightness: Number(e.target.value) }))
                    }
                    className="w-full cj-slider"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>{t.ocrPreprocess.contrast}</span>
                    <span className="font-mono tabular-nums">{preprocess.contrast}</span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={100}
                    value={preprocess.contrast}
                    onChange={(e) =>
                      setPreprocess((p) => ({ ...p, contrast: Number(e.target.value) }))
                    }
                    className="w-full cj-slider"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {t.ocrPreprocess.rotateLabel}: <strong className="font-mono">{preprocess.rotationDeg}°</strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPreprocess((p) => ({
                        ...p,
                        rotationDeg: (((p.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
                      }))
                    }
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPreprocess((p) => ({
                        ...p,
                        rotationDeg: (((p.rotationDeg + 180) % 360) as 0 | 90 | 180 | 270),
                      }))
                    }
                    className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    180°
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreprocess((p) => ({ ...p, rotationDeg: 0 }))}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t.ocrPreprocess.rotateReset}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* OCR Language & model status */}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.ocr.languageLabel}
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as OcrLanguage)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="eng">{t.ocr.langEng}</option>
                <option value="khm">{t.ocr.langKhm}</option>
                <option value="eng+khm">{t.ocr.langBoth}</option>
              </select>

              <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                <strong className="text-slate-700 dark:text-slate-300">
                  {t.ocrPreprocess.modelStatusTitle}:
                </strong>{' '}
                {modelCacheStatus === 'cached'
                  ? t.ocrPreprocess.modelCached
                  : modelCacheStatus === 'online'
                    ? formatTranslation(t.ocrPreprocess.modelOnlineFirst, { lang: language })
                    : t.ocrPreprocess.modelCheckUnavailable}
              </p>

              {(language === 'khm' || language === 'eng+khm') && (
                <p className="mt-2 text-xs leading-relaxed text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-lg p-3">
                  {t.ocr.khmerNotice}
                </p>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                {t.ocrPreprocess.accuracyNote}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={running}
                onClick={() => void handleRunOcr()}
                className="flex-1 inline-flex min-h-12 items-center justify-center gap-2 text-sm font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-55"
              >
                {running ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanText className="w-4 h-4" />
                )}
                <span>{running ? t.ocr.recognizing : t.ocr.startBtn}</span>
              </button>
              {running && (
                <button
                  type="button"
                  onClick={handleCancelOcr}
                  className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>{t.ocr.cancelBtn}</span>
                </button>
              )}
            </div>

            {running && pageProgress && pageProgress.total > 1 && (
              <p aria-live="polite" className="text-xs font-medium tabular-nums text-slate-600 dark:text-slate-400">
                {formatTranslation(t.ocr.pageProgress, {
                  current: pageProgress.current,
                  total: pageProgress.total,
                })}
              </p>
            )}

            {running && progress && (
              <div className="space-y-1.5" aria-live="polite">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    {progress.status === 'init'
                      ? t.ocr.progressInit
                      : progress.status === 'loading'
                        ? t.ocr.progressLoad
                        : t.ocr.progressRecognize}
                  </span>
                  <span className="font-mono tabular-nums">{Math.round(progress.progress)}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(4, progress.progress))}%` }}
                  />
                </div>
                {progress.status === 'loading' && (
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {t.ocr.progressLoadHint}
                  </p>
                )}
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Result Text Editor */}
          <div className="lg:col-span-7 flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t.ocr.resultTitle}
                </h2>
                <p className="text-xs text-slate-400 tabular-nums">
                  {wordCount} {t.ocr.words} · {charCount} {t.ocr.chars}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!extractedText}
                  onClick={() => void handleCopy()}
                  className="inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{t.ocr.copyText}</span>
                </button>
                <button
                  type="button"
                  disabled={!extractedText}
                  onClick={() => setTxtExportOpen(true)}
                  className="inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{t.ocr.downloadTxt}</span>
                </button>
                {sourceMode === 'library' && activeDoc && activePage && !allPagesMode && (
                  <button
                    type="button"
                    disabled={!extractedText}
                    onClick={async () => {
                      await onSaveOcrToPage(activeDoc.id, activePage.id, extractedText);
                      onNotify('success', t.ocr.savedToPage);
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{t.ocr.saveToPage}</span>
                  </button>
                )}
              </div>
            </div>

            <textarea
              value={extractedText}
              onChange={(e) => setExtractedText(e.target.value)}
              placeholder={t.ocr.resultPlaceholder}
              className="mt-4 flex-1 min-h-[360px] w-full p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 resize-y"
            />
          </div>
        </div>
      </div>

      <ExportDialog
        open={txtExportOpen}
        t={t}
        source={{
          kind: 'file',
          blob: txtBlob,
          fileName: txtFileName,
          mimeType: 'text/plain;charset=utf-8',
          fileLabel: 'TXT',
          dimensionsText: `${wordCount} ${t.ocr.words} · ${charCount} ${t.ocr.chars}`,
        }}
        onClose={() => setTxtExportOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
