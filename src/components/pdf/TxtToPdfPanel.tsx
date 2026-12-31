import { useMemo, useState } from 'react';
import { FileDown, FileText, Loader2, Trash2 } from 'lucide-react';
import { formatTranslation, type TranslationDict } from '../../i18n/translations';
import {
  convertTxtToPdfBytes,
  DEFAULT_TXT_TO_PDF_OPTIONS,
  type TxtPdfAlign,
  type TxtPdfOrientation,
  type TxtPdfPaperSize,
  type TxtToPdfOptions,
} from '../../utils/txtToPdf';
import {
  MAX_TXT_FILE_BYTES,
  MAX_TXT_FILE_MB,
  TXT_ACCEPT,
  validateTxtFile,
} from '../../utils/uploadValidation';
import { sanitizeFilename } from '../../utils/pdfUtils';
import { ExportDialog } from '../common/ExportDialog';
import { type DropzoneFileItem, FileDropzone } from '../common/FileDropzone';

interface TxtToPdfPanelProps {
  t: TranslationDict;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

export function TxtToPdfPanel({ t, onNotify }: TxtToPdfPanelProps) {
  const c = t.txtToPdf;
  const [sourceFile, setSourceFile] = useState<DropzoneFileItem | null>(null);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('khmer-document');
  const [opts, setOpts] = useState<TxtToPdfOptions>({ ...DEFAULT_TXT_TO_PDF_OPTIONS });
  const [validating, setValidating] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportBlob, setExportBlob] = useState<{ blob: Blob; name: string; pages: number } | null>(
    null,
  );
  const [exportOpen, setExportOpen] = useState(false);

  const estimatedPages = useMemo(() => {
    if (!text.trim()) return 0;
    const charsPerLine = opts.orientation === 'landscape' ? 88 : 58;
    const linesPerPage = Math.max(
      10,
      Math.floor((opts.orientation === 'landscape' ? 500 : 720) / (opts.fontSizePt * opts.lineSpacing)),
    );
    const rawLines = text
      .split(/\r?\n/)
      .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
    return Math.max(1, Math.ceil(rawLines / linesPerPage));
  }, [text, opts.orientation, opts.fontSizePt, opts.lineSpacing]);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setValidating(true);
    setError(null);
    try {
      const res = await validateTxtFile(file, MAX_TXT_FILE_BYTES);
      if (!res.ok || typeof res.text !== 'string') {
        const msg =
          res.reason === 'too-large'
            ? formatTranslation(t.validation.txtTooLarge, { max: MAX_TXT_FILE_MB })
            : res.reason === 'empty'
              ? c.emptyError
              : t.validation.txtUnreadable;
        setError(msg);
        onNotify('error', msg);
        return;
      }
      setSourceFile({
        id: `${file.name}-${file.size}-${Date.now()}`,
        name: file.name,
        size: file.size,
        type: file.type || 'text/plain',
      });
      setText(res.text);
      setFileName(sanitizeFilename(file.name.replace(/\.[^.]+$/, ''), 'khmer-document'));
      setExportBlob(null);
    } finally {
      setValidating(false);
    }
  };

  const handleGenerate = async () => {
    if (!text.trim()) {
      setError(c.emptyError);
      onNotify('warning', c.emptyError);
      return;
    }
    setError(null);
    setGenerating(true);
    setProgress({ current: 1, total: Math.max(1, estimatedPages) });
    try {
      const out = await convertTxtToPdfBytes(
        text,
        { ...opts, title: fileName },
        (page, total) => setProgress({ current: page, total }),
      );
      const blob = new Blob([out.bytes as BlobPart], { type: 'application/pdf' });
      const pdfName = `${sanitizeFilename(fileName, 'khmer-document')}.pdf`;
      setExportBlob({ blob, name: pdfName, pages: out.pageCount });
      setExportOpen(true);
      onNotify('success', `${c.success} (${out.pageCount})`);
    } catch {
      setError(c.failed);
      onNotify('error', c.failed);
    } finally {
      setGenerating(false);
      setProgress(null);
    }
  };

  const handleClear = () => {
    setSourceFile(null);
    setText('');
    setExportBlob(null);
    setError(null);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{c.title}</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{c.subtitle}</p>
      </div>

      <FileDropzone
        t={t}
        accept={TXT_ACCEPT}
        multiple={false}
        loading={validating}
        error={error}
        title={c.dropTitle}
        subtitle={c.dropSubtitle}
        maxSizeMb={MAX_TXT_FILE_MB}
        files={sourceFile ? [sourceFile] : []}
        onFilesSelected={(f) => void handleFilesSelected(f)}
        onRemoveFile={() => {
          setSourceFile(null);
          setExportBlob(null);
        }}
        onClearAll={handleClear}
        onDismissError={() => setError(null)}
      />

      <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
        {c.unicodeNotice}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Editable Text Preview */}
        <div className="lg:col-span-7 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="cj-txt-to-pdf-content"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              {c.textLabel}
            </label>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{formatTranslation(c.charCount, { count: text.length })}</span>
              {text && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{c.clearText}</span>
                </button>
              )}
            </div>
          </div>
          <textarea
            id="cj-txt-to-pdf-content"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setExportBlob(null);
            }}
            placeholder={c.textPlaceholder}
            className="min-h-[300px] w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-4 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40 resize-y"
          />
        </div>

        {/* Customization Panel */}
        <div className="lg:col-span-5 space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4">
          <div>
            <label
              htmlFor="cj-txt-pdf-filename"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              {c.fileNameLabel}
            </label>
            <input
              id="cj-txt-pdf-filename"
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {c.paperSize}
              </label>
              <select
                value={opts.paperSize}
                onChange={(e) =>
                  setOpts((s) => ({ ...s, paperSize: e.target.value as TxtPdfPaperSize }))
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="a4">A4</option>
                <option value="letter">Letter</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {c.orientation}
              </label>
              <select
                value={opts.orientation}
                onChange={(e) =>
                  setOpts((s) => ({ ...s, orientation: e.target.value as TxtPdfOrientation }))
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="portrait">{c.portrait}</option>
                <option value="landscape">{c.landscape}</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                <span>{c.fontSize}</span>
                <span className="font-mono tabular-nums">{opts.fontSizePt} pt</span>
              </div>
              <input
                type="range"
                min={10}
                max={24}
                step={1}
                value={opts.fontSizePt}
                onChange={(e) => setOpts((s) => ({ ...s, fontSizePt: Number(e.target.value) }))}
                className="w-full cj-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                <span>{c.margins}</span>
                <span className="font-mono tabular-nums">{opts.marginMm} mm</span>
              </div>
              <input
                type="range"
                min={10}
                max={35}
                step={1}
                value={opts.marginMm}
                onChange={(e) => setOpts((s) => ({ ...s, marginMm: Number(e.target.value) }))}
                className="w-full cj-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                <span>{c.lineSpacing}</span>
                <span className="font-mono tabular-nums">{opts.lineSpacing.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={1.2}
                max={2.2}
                step={0.05}
                value={opts.lineSpacing}
                onChange={(e) => setOpts((s) => ({ ...s, lineSpacing: Number(e.target.value) }))}
                className="w-full cj-slider"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              {c.align}
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'left', label: c.alignLeft },
                  { id: 'center', label: c.alignCenter },
                  { id: 'right', label: c.alignRight },
                  { id: 'justify', label: c.alignJustify },
                ] as Array<{ id: TxtPdfAlign; label: string }>
              ).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setOpts((s) => ({ ...s, align: a.id }))}
                  className={`min-h-11 rounded-lg border text-[11px] font-medium transition-colors ${
                    opts.align === a.id
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 pt-1">
            <span>{c.estimatedPages}</span>
            <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
              ~{estimatedPages}
            </strong>
          </div>

          <button
            type="button"
            disabled={generating || !text.trim()}
            onClick={() => void handleGenerate()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {c.generating} {progress ? `(${progress.current}/${progress.total})` : ''}
                </span>
              </>
            ) : (
              <>
                <FileText className="h-4 w-4" />
                <span>{c.generateBtn}</span>
              </>
            )}
          </button>

          {exportBlob && (
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileDown className="h-4 w-4" />
              <span>
                {c.openExportBtn} ({exportBlob.pages} {t.common.pages})
              </span>
            </button>
          )}
        </div>
      </div>

      <ExportDialog
        open={exportOpen && Boolean(exportBlob)}
        t={t}
        source={
          exportBlob
            ? {
                kind: 'file',
                blob: exportBlob.blob,
                fileName: exportBlob.name,
                mimeType: 'application/pdf',
                fileLabel: 'PDF',
                dimensionsText: `${exportBlob.pages} ${exportBlob.pages === 1 ? t.common.page : t.common.pages}`,
              }
            : null
        }
        onClose={() => setExportOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
