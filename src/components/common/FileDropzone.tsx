import {
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileJson,
  FileText,
  ImagePlus,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatTranslation, type TranslationDict } from '../../i18n/translations';
import { formatBytes } from '../../utils/pdfUtils';

export interface DropzoneFileItem {
  id: string;
  name: string;
  size: number;
  type?: string;
  previewUrl?: string;
  meta?: string;
}

export interface FileDropzoneProps {
  t: TranslationDict;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  loading?: boolean;
  progress?: { current: number; total: number } | null;
  progressLabel?: string;
  error?: string | null;
  success?: string | null;
  heicWarning?: boolean;
  title?: string;
  subtitle?: string;
  buttonLabel?: string;
  maxSizeMb?: number;
  variant?: 'default' | 'compact' | 'inline';
  files?: DropzoneFileItem[];
  showReplaceOnSingle?: boolean;
  ariaLabel?: string;
  className?: string;
  onFilesSelected: (files: File[]) => void;
  onRemoveFile?: (id: string) => void;
  onClearAll?: () => void;
  onDismissError?: () => void;
}

function fileBadgeLabel(item: DropzoneFileItem): string {
  const ext = item.name.includes('.') ? item.name.split('.').pop()?.toUpperCase() : '';
  if (ext && ext.length <= 5) return ext;
  if (item.type?.includes('pdf')) return 'PDF';
  if (item.type?.includes('json')) return 'JSON';
  if (item.type?.includes('text')) return 'TXT';
  if (item.type?.includes('image')) return item.type.split('/')[1]?.toUpperCase() || 'IMG';
  return 'FILE';
}

function isImageItem(item: DropzoneFileItem): boolean {
  if (item.previewUrl) return true;
  if (item.type?.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|bmp|avif|tiff?)$/i.test(item.name);
}

/**
 * Universal reusable File Upload Dropzone used across every upload location in
 * Ching Jang Scanner. Each tool configures its own `accept`, validation, and
 * processing handlers while sharing a consistent desktop + mobile UX.
 */
export function FileDropzone({
  t,
  accept,
  multiple = false,
  disabled = false,
  loading = false,
  progress = null,
  progressLabel,
  error = null,
  success = null,
  heicWarning = false,
  title,
  subtitle,
  buttonLabel,
  maxSizeMb,
  variant = 'default',
  files = [],
  showReplaceOnSingle = true,
  ariaLabel,
  className = '',
  onFilesSelected,
  onRemoveFile,
  onClearAll,
  onDismissError,
}: FileDropzoneProps) {
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const statusId = useId();

  const effectiveDisabled = disabled || loading;

  const openPicker = () => {
    if (effectiveDisabled) return;
    inputRef.current?.click();
  };

  // Reset drag state if cursor leaves window
  useEffect(() => {
    const reset = () => {
      dragDepthRef.current = 0;
      setDragging(false);
    };
    window.addEventListener('dragend', reset);
    return () => window.removeEventListener('dragend', reset);
  }, []);

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (effectiveDisabled) return;
    dragDepthRef.current += 1;
    setDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (effectiveDisabled) return;
    e.dataTransfer.dropEffect = 'copy';
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragging(false);
    if (effectiveDisabled) return;
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length === 0) return;
    onFilesSelected(multiple ? dropped : [dropped[0]]);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPicker();
    }
  };

  const resolvedBtnLabel =
    buttonLabel ??
    (!multiple && files.length > 0 && showReplaceOnSingle
      ? t.dropzone.replaceFile
      : multiple
        ? t.dropzone.browse
        : t.dropzone.browseSingle);

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.max(4, Math.round((progress.current / progress.total) * 100)))
      : null;

  const isInline = variant === 'inline';
  const isCompact = variant === 'compact';

  const hiddenInput = (
    <input
      ref={inputRef}
      id={inputId}
      type="file"
      accept={accept}
      multiple={multiple}
      disabled={effectiveDisabled}
      aria-label={ariaLabel || title || resolvedBtnLabel}
      className="hidden"
      onChange={(e) => {
        const picked = Array.from(e.target.files || []);
        if (picked.length > 0) {
          onFilesSelected(multiple ? picked : [picked[0]]);
        }
        e.target.value = '';
      }}
    />
  );

  const renderIcon = (item: DropzoneFileItem) => {
    if (item.previewUrl) {
      return (
        <img
          src={item.previewUrl}
          alt={item.name}
          className="h-full w-full object-contain"
        />
      );
    }
    if (item.name.toLowerCase().endsWith('.json')) {
      return <FileJson className="h-5 w-5 text-amber-600 dark:text-amber-400" />;
    }
    if (isImageItem(item)) {
      return <ImagePlus className="h-5 w-5 text-blue-600 dark:text-blue-400" />;
    }
    return <FileText className="h-5 w-5 text-blue-600 dark:text-blue-400" />;
  };

  return (
    <div className={`w-full space-y-2.5 ${className}`}>
      {hiddenInput}

      <div
        role="button"
        tabIndex={effectiveDisabled ? -1 : 0}
        aria-disabled={effectiveDisabled}
        aria-describedby={statusId}
        onClick={openPicker}
        onKeyDown={handleKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`group relative rounded-2xl border-2 border-dashed transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 ${
          effectiveDisabled
            ? 'cursor-not-allowed opacity-60 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50'
            : dragging
              ? 'cursor-copy border-blue-600 bg-blue-50/90 dark:bg-blue-950/40'
              : 'cursor-pointer border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500/70 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
        } ${
          isInline
            ? 'px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5'
            : isCompact
              ? 'px-4 py-4 text-center'
              : 'px-5 py-7 sm:py-9 text-center'
        }`}
      >
        {isInline ? (
          <>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0 text-left">
                <p className="truncate text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100">
                  {dragging ? t.dropzone.dragging : title || t.dropzone.dropHere}
                </p>
                {(subtitle || maxSizeMb) && (
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {subtitle || (maxSizeMb ? formatTranslation(t.dropzone.maxSize, { max: maxSizeMb }) : '')}
                  </p>
                )}
              </div>
            </div>
            <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white transition-colors group-hover:bg-blue-700">
              {!multiple && files.length > 0 && showReplaceOnSingle ? (
                <RefreshCw className="h-3.5 w-3.5" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{resolvedBtnLabel}</span>
            </span>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center">
            <span
              className={`flex items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 ${
                isCompact ? 'h-10 w-10' : 'h-12 w-12 sm:h-14 sm:w-14'
              }`}
            >
              {loading ? (
                <Loader2 className={`${isCompact ? 'h-5 w-5' : 'h-6 w-6'} animate-spin`} />
              ) : (
                <Upload className={isCompact ? 'h-5 w-5' : 'h-6 w-6'} />
              )}
            </span>

            <p
              className={`mt-3 font-semibold text-slate-900 dark:text-slate-100 ${
                isCompact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
              }`}
            >
              {dragging ? t.dropzone.dragging : title || t.dropzone.dropHere}
            </p>

            {(subtitle || maxSizeMb) && (
              <p className="mt-1 max-w-md text-[11px] sm:text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {subtitle}
                {subtitle && maxSizeMb ? ' · ' : ''}
                {maxSizeMb ? formatTranslation(t.dropzone.maxSize, { max: maxSizeMb }) : ''}
              </p>
            )}

            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs sm:text-sm font-semibold text-white transition-colors group-hover:bg-blue-700">
                {!multiple && files.length > 0 && showReplaceOnSingle ? (
                  <RefreshCw className="h-4 w-4" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                <span>{resolvedBtnLabel}</span>
              </span>

              {files.length > 0 && onClearAll && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClearAll();
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                  <span>{t.dropzone.clearAll}</span>
                </button>
              )}
            </div>

            {!isCompact && (
              <p className="mt-2.5 text-[11px] text-slate-400 dark:text-slate-500 sm:hidden">
                {t.dropzone.mobileHint}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Live status / progress / error / success region */}
      <div id={statusId} aria-live="polite" className="space-y-2">
        {loading && (
          <div className="space-y-1.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-800 dark:text-blue-200">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  {progressLabel ||
                    (progress && progress.total > 0
                      ? formatTranslation(t.common.processingFileProgress, {
                          current: progress.current,
                          total: progress.total,
                        })
                      : t.dropzone.processing)}
                </span>
              </span>
              {progressPct !== null && (
                <span className="font-mono tabular-nums">{progressPct}%</span>
              )}
            </div>
            {progressPct !== null && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-blue-900/60">
                <div
                  className="h-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="leading-relaxed break-words">{error}</span>
            </div>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                aria-label={t.common.close}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-red-100 dark:hover:bg-red-900/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {heicWarning && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-3 text-xs text-amber-900 dark:text-amber-200 space-y-1"
          >
            <p className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{t.validation.heicTitle}</span>
            </p>
            <p className="leading-relaxed">{t.validation.heicBody}</p>
            <p className="leading-relaxed text-amber-800 dark:text-amber-300">
              {t.validation.heicIosTip}
            </p>
          </div>
        )}

        {success && !loading && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{success}</span>
          </div>
        )}
      </div>

      {/* Selected file preview list */}
      {files.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {files.length > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-medium tabular-nums">
                {formatTranslation(t.dropzone.selectedCount, { count: files.length })}
              </span>
              {onClearAll && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t.dropzone.clearAll}</span>
                </button>
              )}
            </div>
          )}
          <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-60 overflow-y-auto cj-scroll">
            {files.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cj-canvas-bg">
                  {renderIcon(item)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.name}
                  </p>
                  <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {fileBadgeLabel(item)} · {formatBytes(item.size)}
                    {item.meta ? ` · ${item.meta}` : ''}
                  </p>
                </div>
                {onRemoveFile && (
                  <button
                    type="button"
                    onClick={() => onRemoveFile(item.id)}
                    aria-label={`${t.dropzone.removeFile}: ${item.name}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
