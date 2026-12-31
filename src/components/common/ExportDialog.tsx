import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Info,
  Loader2,
  Share2,
  X,
} from 'lucide-react';
import type { TranslationDict } from '../../i18n/translations';
import {
  DEFAULT_REVIEW_EXPORT_SETTINGS,
  type PageEditState,
  type ReviewExportFormat,
  type ReviewExportResolution,
  type ReviewExportSettings,
} from '../../types/scanner';
import {
  canShareFiles,
  detectMobileBrowserPlatform,
  downloadBlobFile,
  estimateExportImageBytes,
  sanitizeExportFileName,
  sharePreparedFile,
  stripFileExtension,
} from '../../utils/exportEngine';
import { detectBrowserImageFormatSupport } from '../../utils/imageConverter';
import {
  buildScanFilename,
  extensionForFormat,
  isExportFormatSupported,
  planScanExport,
  renderScanToBlob,
} from '../../utils/imageExport';
import { formatBytes } from '../../utils/pdfUtils';

export interface ExportDialogImageSource {
  kind: 'image';
  originalDataUrl: string;
  previewDataUrl?: string;
  originalWidth: number;
  originalHeight: number;
  edits: PageEditState;
  pageIndex?: number;
  includePageNumber?: boolean;
  fileNameBase?: string;
  allowOriginalToggle?: boolean;
  sourceBytes?: number;
}

export interface ExportDialogFileSource {
  kind: 'file';
  blob: Blob;
  fileName: string;
  mimeType: string;
  fileLabel?: 'PDF' | 'ZIP' | 'TXT' | 'IMAGE' | 'JSON';
  dimensionsText?: string;
  previewUrl?: string;
}

export type ExportDialogSource = ExportDialogImageSource | ExportDialogFileSource;

export interface ExportDialogProps {
  open: boolean;
  t: TranslationDict;
  source: ExportDialogSource | null;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

const IMAGE_FORMAT_OPTIONS: Array<{
  value: ReviewExportFormat;
  label: string;
  alias?: string;
}> = [
  { value: 'image/jpeg', label: 'JPG', alias: 'JPEG' },
  { value: 'image/png', label: 'PNG' },
  { value: 'image/webp', label: 'WebP' },
];

const RESOLUTION_OPTIONS: Array<{
  value: ReviewExportResolution;
  labelKey: 'resolutionOriginal' | 'resolutionHigh' | 'resolutionStandard';
}> = [
  { value: 'original', labelKey: 'resolutionOriginal' },
  { value: 'high', labelKey: 'resolutionHigh' },
  { value: 'standard', labelKey: 'resolutionStandard' },
];

function getInitialBaseName(source: ExportDialogSource | null): string {
  if (!source) return 'ching-jang-export';
  if (source.kind === 'file') {
    return stripFileExtension(source.fileName) || 'ching-jang-export';
  }
  const base = source.fileNameBase ? stripFileExtension(source.fileNameBase) : '';
  if (base) {
    if (source.includePageNumber && typeof source.pageIndex === 'number') {
      return `${base}-page-${source.pageIndex + 1}`;
    }
    return base;
  }
  return `ching-jang-scan-${String((source.pageIndex ?? 0) + 1).padStart(2, '0')}`;
}

/**
 * Universal Mobile Save & Export Dialog.
 *
 * Key iOS Safari / Chrome safeguard:
 * For Share operations, the output `File` is prepared in advance so clicking
 * "Share / Save to Files" invokes `navigator.share({ files })` directly inside
 * the synchronous user interaction (no setTimeout or delayed canvas render).
 */
export function ExportDialog({
  open,
  t,
  source,
  onClose,
  onNotify,
}: ExportDialogProps) {
  const d = t.exportDialog;
  const saveCopy = t.scanner.save;

  const [settings, setSettings] = useState<ReviewExportSettings>({
    ...DEFAULT_REVIEW_EXPORT_SETTINGS,
  });
  const [jpegBgColor, setJpegBgColor] = useState('#ffffff');
  const [sourceMode, setSourceMode] = useState<'edited' | 'original'>('edited');
  const [baseName, setBaseName] = useState('ching-jang-export');
  const [preparing, setPreparing] = useState(false);
  const [preparedImageFile, setPreparedImageFile] = useState<{
    key: string;
    file: File;
    width: number;
    height: number;
    bytes: number;
    previewUrl: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);

  const formatSupport = useMemo(() => detectBrowserImageFormatSupport(), []);
  const platform = useMemo(() => detectMobileBrowserPlatform(), []);

  // Capture focus & restore on close
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      dialogRef.current?.querySelector<HTMLElement>('input, button')?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  // Reset state whenever dialog opens with a new source
  useEffect(() => {
    if (!open || !source) return;
    setBaseName(getInitialBaseName(source));
    setSourceMode('edited');
    setStatusMsg(null);
    setPreparedImageFile(null);
    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
    return () => {
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
        previewObjectUrlRef.current = null;
      }
    };
  }, [open, source]);

  // Keyboard focus trap + Escape close
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !preparing) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, preparing, onClose]);

  const currentRenderKey =
    source?.kind === 'image'
      ? `${sourceMode}|${settings.format}|${settings.resolution}|${Math.round(settings.quality * 100)}|${jpegBgColor}|${baseName}`
      : '';

  // Debounced pre-preparation of the exported image File so Share calls
  // navigator.share() synchronously inside the user's tap gesture (fixes iOS NotAllowedError).
  useEffect(() => {
    if (!open || !source || source.kind !== 'image') return;
    if (!isExportFormatSupported(settings.format)) return;

    let cancelled = false;
    setPreparing(true);
    const timer = window.setTimeout(async () => {
      try {
        const out = await renderScanToBlob(
          {
            originalDataUrl: source.originalDataUrl,
            originalWidth: source.originalWidth,
            originalHeight: source.originalHeight,
          },
          source.edits,
          settings,
          {
            includeAnnotations: sourceMode === 'edited',
            sourceMode,
            jpegBackgroundColor: jpegBgColor,
          },
        );
        if (cancelled) return;
        const fileName = buildScanFilename(
          source.pageIndex ?? 0,
          out.ext,
          baseName,
          {
            customFileName: baseName,
            includePageNumber: source.includePageNumber ?? false,
          },
        );
        const file = new File([out.blob], fileName, { type: out.mime });
        const nextPreviewUrl = URL.createObjectURL(out.blob);
        if (previewObjectUrlRef.current) {
          URL.revokeObjectURL(previewObjectUrlRef.current);
        }
        previewObjectUrlRef.current = nextPreviewUrl;
        setPreparedImageFile({
          key: currentRenderKey,
          file,
          width: out.width,
          height: out.height,
          bytes: out.bytes,
          previewUrl: nextPreviewUrl,
        });
      } catch {
        if (!cancelled) {
          setPreparedImageFile(null);
          setStatusMsg({ tone: 'error', title: d.exportFailed });
        }
      } finally {
        if (!cancelled) setPreparing(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, source, settings, sourceMode, jpegBgColor, baseName, currentRenderKey, d.exportFailed]);

  const activeFileMime =
    source?.kind === 'file' ? source.mimeType : settings.format;
  const activeShareSupported = useMemo(
    () => canShareFiles(activeFileMime, source?.kind === 'file' ? source.fileName : 'export.png'),
    [activeFileMime, source],
  );

  const imagePlan = useMemo(() => {
    if (!source || source.kind !== 'image') return null;
    const effectiveEdits =
      sourceMode === 'original'
        ? { ...source.edits, cropApplied: false, rotation: 0, straighten: 0 }
        : source.edits;
    return planScanExport(
      {
        originalWidth: source.originalWidth,
        originalHeight: source.originalHeight,
      },
      effectiveEdits,
      settings.resolution,
    );
  }, [source, sourceMode, settings.resolution]);

  if (!open || !source) return null;

  const isImage = source.kind === 'image';
  const activeFormatSupported = isImage ? isExportFormatSupported(settings.format) : true;
  const isOpaqueJpeg = isImage && settings.format === 'image/jpeg';

  const resolvedFileExt = isImage
    ? extensionForFormat(settings.format)
    : source.fileName.includes('.')
      ? source.fileName.split('.').pop()?.toLowerCase() || 'bin'
      : 'bin';

  const resolvedOutputName = sanitizeExportFileName(
    `${baseName.trim() || 'ching-jang-export'}.${resolvedFileExt}`,
  );

  const estimatedBytes =
    isImage && preparedImageFile && preparedImageFile.key === currentRenderKey
      ? preparedImageFile.bytes
      : isImage && imagePlan
        ? estimateExportImageBytes(
            imagePlan.outputWidth,
            imagePlan.outputHeight,
            settings.format,
            settings.quality,
            source.sourceBytes,
            source.originalWidth * source.originalHeight,
          )
        : source.kind === 'file'
          ? source.blob.size
          : 0;

  const platformGuide = (() => {
    switch (platform) {
      case 'ios-safari':
        return { title: d.guideIosSafariTitle, body: d.guideIosSafariBody };
      case 'ios-chrome':
        return { title: d.guideIosChromeTitle, body: d.guideIosChromeBody };
      case 'ipad':
        return { title: d.guideIpadTitle, body: d.guideIpadBody };
      case 'android':
        return { title: d.guideAndroidTitle, body: d.guideAndroidBody };
      default:
        return { title: d.guideDesktopTitle, body: d.guideDesktopBody };
    }
  })();

  const handleDownload = (actionLabel?: string) => {
    setStatusMsg(null);
    try {
      if (source.kind === 'file') {
        const finalName = downloadBlobFile(source.blob, resolvedOutputName);
        setStatusMsg({
          tone: 'success',
          title: actionLabel || d.saveSuccessTitle,
          detail: `${finalName} · ${formatBytes(source.blob.size)}`,
        });
        onNotify('success', `${d.saveSuccessTitle}: ${finalName}`);
        return;
      }

      if (!preparedImageFile) {
        setStatusMsg({ tone: 'info', title: d.preparing });
        return;
      }
      const finalName = downloadBlobFile(preparedImageFile.file, resolvedOutputName);
      setStatusMsg({
        tone: 'success',
        title: actionLabel || d.saveSuccessTitle,
        detail: `${finalName} · ${preparedImageFile.width} × ${preparedImageFile.height} px · ${formatBytes(preparedImageFile.bytes)}`,
      });
      onNotify('success', `${d.saveSuccessTitle}: ${finalName}`);
    } catch {
      setStatusMsg({ tone: 'error', title: d.exportFailed });
      onNotify('error', d.exportFailed);
    }
  };

  // Synchronous gesture entry point for Web Share API (no setTimeout / no canvas render!)
  const handleShare = () => {
    setStatusMsg(null);
    let fileToShare: File | null = null;
    if (source.kind === 'file') {
      fileToShare = new File([source.blob], resolvedOutputName, { type: source.mimeType });
    } else if (preparedImageFile && preparedImageFile.key === currentRenderKey) {
      fileToShare = new File([preparedImageFile.file], resolvedOutputName, {
        type: preparedImageFile.file.type,
      });
    }

    if (!fileToShare) {
      setStatusMsg({ tone: 'info', title: d.preparing });
      return;
    }

    void sharePreparedFile(fileToShare, resolvedOutputName)
      .then((outcome) => {
        if (outcome === 'shared') {
          setStatusMsg({
            tone: 'success',
            title: d.shareSuccess,
            detail: resolvedOutputName,
          });
          onNotify('success', d.shareSuccess);
        } else if (outcome === 'cancelled') {
          // Never report success when user cancels sharing
          setStatusMsg({ tone: 'info', title: d.shareCancelled });
        } else {
          setStatusMsg({ tone: 'info', title: d.shareUnsupported });
          onNotify('info', d.shareUnsupported);
        }
      })
      .catch(() => {
        setStatusMsg({ tone: 'error', title: d.exportFailed });
        onNotify('error', d.exportFailed);
      });
  };

  const presetButton = (active: boolean) =>
    `min-h-11 rounded-xl border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
      active
        ? 'border-blue-600 bg-blue-600 text-white'
        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
    }`;

  const previewSrc =
    source.kind === 'image'
      ? preparedImageFile?.previewUrl || source.previewDataUrl || source.originalDataUrl
      : source.previewUrl;

  const downloadLabel = isImage
    ? d.downloadBtn
    : source.fileLabel === 'PDF'
      ? d.downloadPdfBtn
      : source.fileLabel === 'ZIP'
        ? d.downloadZipBtn
        : source.fileLabel === 'TXT'
          ? d.downloadTxtBtn
          : d.downloadBtn;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cj-export-dialog-title"
      onClick={() => !preparing && onClose()}
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92vh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="cj-export-dialog-title"
              className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {isImage ? d.title : d.titleFile}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{d.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto cj-scroll px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {/* Status banner */}
          {statusMsg && (
            <div
              role={statusMsg.tone === 'error' ? 'alert' : 'status'}
              aria-live="polite"
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                statusMsg.tone === 'success'
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                  : statusMsg.tone === 'error'
                    ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200'
                    : 'border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
              }`}
            >
              {statusMsg.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : statusMsg.tone === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <Info className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="font-semibold">{statusMsg.title}</p>
                {statusMsg.detail && (
                  <p className="mt-0.5 break-all font-mono text-[11px] opacity-90">
                    {statusMsg.detail}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Preview + Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5">
            <div className="sm:col-span-5 flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 cj-canvas-bg h-36 sm:h-40 overflow-hidden relative">
              {previewSrc ? (
                <img
                  src={previewSrc}
                  alt={d.previewLabel}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <FileText className="h-9 w-9 text-blue-600 dark:text-blue-400" />
                  <span className="text-xs font-semibold uppercase tracking-wide">
                    {resolvedFileExt}
                  </span>
                </div>
              )}
              {preparing && (
                <div className="absolute inset-0 bg-slate-950/25 flex items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-white" />
                </div>
              )}
            </div>

            <div className="sm:col-span-7 space-y-2.5">
              <div>
                <label
                  htmlFor="cj-export-filename"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  {d.fileNameLabel}
                </label>
                <div className="flex items-center rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden focus-within:ring-2 focus-within:ring-blue-600">
                  <input
                    id="cj-export-filename"
                    type="text"
                    value={baseName}
                    onChange={(e) => {
                      setBaseName(e.target.value);
                      setStatusMsg(null);
                    }}
                    placeholder={d.fileNamePlaceholder}
                    className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                  <span className="shrink-0 border-l border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                    .{resolvedFileExt}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                <span>
                  {isImage ? d.estimatedSize : d.actualSize}:{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {isImage ? '~' : ''}
                    {formatBytes(estimatedBytes)}
                  </strong>
                </span>
                {(isImage && imagePlan) ? (
                  <span>
                    {d.dimensions}:{' '}
                    <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {imagePlan.outputWidth} × {imagePlan.outputHeight} px
                    </strong>
                  </span>
                ) : source.kind === 'file' && source.dimensionsText ? (
                  <span>
                    {d.dimensions}:{' '}
                    <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {source.dimensionsText}
                    </strong>
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Image-specific Controls */}
          {isImage && (
            <>
              {/* Source: Edited vs Original */}
              {(source.allowOriginalToggle ?? true) && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
                    {d.modeLabel}
                  </h3>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label={d.modeLabel}>
                    <button
                      type="button"
                      aria-pressed={sourceMode === 'edited'}
                      onClick={() => setSourceMode('edited')}
                      className={presetButton(sourceMode === 'edited')}
                    >
                      {d.modeEdited}
                    </button>
                    <button
                      type="button"
                      aria-pressed={sourceMode === 'original'}
                      onClick={() => setSourceMode('original')}
                      className={presetButton(sourceMode === 'original')}
                    >
                      {d.modeOriginal}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {sourceMode === 'original' ? d.modeOriginalNote : d.modeEditedNote}
                  </p>
                </section>
              )}

              {/* Format */}
              <section>
                <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {d.formatLabel}
                </h3>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label={d.formatLabel}>
                  {IMAGE_FORMAT_OPTIONS.map(({ value, label, alias }) => {
                    const unsupported = value === 'image/webp' && !formatSupport.webp;
                    const active = settings.format === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        disabled={unsupported}
                        onClick={() => {
                          setSettings((s) => ({ ...s, format: value }));
                          setStatusMsg(null);
                        }}
                        className={`${presetButton(active)} text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed`}
                      >
                        {label}
                        {alias ? <span className="ml-1 text-[10px] opacity-75">/{alias}</span> : null}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {settings.format === 'image/webp' && !formatSupport.webp
                    ? d.webpFallbackWarn
                    : isOpaqueJpeg
                      ? d.jpgOpaqueNote
                      : d.transparencyPreserved}
                </p>

                {isOpaqueJpeg && (
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-600 dark:text-slate-400">
                      {d.jpegBgLabel}
                    </span>
                    <div className="flex items-center gap-2">
                      {['#ffffff', '#f8fafc', '#000000'].map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setJpegBgColor(c)}
                          aria-label={`${d.jpegBgLabel} ${c}`}
                          className={`h-7 w-7 rounded-full border-2 ${
                            jpegBgColor === c ? 'border-blue-600 scale-110' : 'border-slate-300'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                      <input
                        type="color"
                        value={jpegBgColor}
                        onChange={(e) => setJpegBgColor(e.target.value)}
                        aria-label={d.jpegBgLabel}
                        className="h-8 w-8 rounded border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* Resolution */}
              <section>
                <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {saveCopy.resolution}
                </h3>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label={saveCopy.resolution}>
                  {RESOLUTION_OPTIONS.map(({ value, labelKey }) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={settings.resolution === value}
                      onClick={() => {
                        setSettings((s) => ({ ...s, resolution: value }));
                        setStatusMsg(null);
                      }}
                      className={`${presetButton(settings.resolution === value)} text-[11px] leading-tight`}
                    >
                      {saveCopy[labelKey]}
                    </button>
                  ))}
                </div>
              </section>

              {/* Quality slider for lossy formats */}
              {settings.format !== 'image/png' && (
                <section>
                  <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>{saveCopy.qualityValue}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {Math.round(settings.quality * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1}
                    step={0.01}
                    value={settings.quality}
                    onChange={(e) => {
                      setSettings((s) => ({ ...s, quality: Number(e.target.value) }));
                      setStatusMsg(null);
                    }}
                    aria-label={saveCopy.qualityValue}
                    className="w-full cj-slider"
                  />
                </section>
              )}
            </>
          )}

          {/* Platform-specific mobile save instructions */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            <p className="font-semibold text-slate-800 dark:text-slate-100">
              {platformGuide.title}
            </p>
            <p className="mt-0.5">{platformGuide.body}</p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-6 py-4 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleDownload(d.saveSuccessTitle)}
              disabled={!activeFormatSupported || (isImage && preparing)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              {isImage && preparing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>{isImage ? d.saveBtn : downloadLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              disabled={!activeFormatSupported || (isImage && preparing)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" />
              <span>{d.shareBtn}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {isImage ? (
              <button
                type="button"
                onClick={() => handleDownload()}
                disabled={!activeFormatSupported || preparing}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{d.downloadBtn} ({resolvedFileExt.toUpperCase()})</span>
              </button>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeShareSupported ? d.readyToShare : d.shareUnsupported}
              </span>
            )}

            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {d.cancelBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
