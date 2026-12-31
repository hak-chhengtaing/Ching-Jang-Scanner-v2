import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import {
  DEFAULT_PDF_SETTINGS,
  type PdfCompression,
  type PdfExportSettings,
  type PdfOrientation,
  type PdfPageSize,
} from '../types/scanner';
import {
  estimatePdfSizeBytes,
  formatBytes,
  getCompressionPreset,
} from '../utils/pdfUtils';

interface PdfExportModalProps {
  open: boolean;
  t: TranslationDict;
  documentName: string;
  totalPages: number;
  selectedCount: number;
  sourceTotalBytes?: number;
  exporting: boolean;
  progressText?: string;
  onClose: () => void;
  onExport: (settings: PdfExportSettings) => void;
}

export function PdfExportModal({
  open,
  t,
  documentName,
  totalPages,
  selectedCount,
  sourceTotalBytes,
  exporting,
  progressText,
  onClose,
  onExport,
}: PdfExportModalProps) {
  const [settings, setSettings] = useState<PdfExportSettings>({
    ...DEFAULT_PDF_SETTINGS,
    title: documentName,
    selectedOnly: false,
  });

  const targetPageCount = settings.selectedOnly && selectedCount > 0 ? selectedCount : totalPages;

  const estimatedBytes = useMemo(
    () =>
      estimatePdfSizeBytes(
        targetPageCount,
        settings.quality,
        settings.dpi,
        sourceTotalBytes,
      ),
    [targetPageCount, settings.quality, settings.dpi, sourceTotalBytes],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, exporting, onClose]);

  if (!open) return null;

  const handleCompressionChange = (level: PdfCompression) => {
    const preset = getCompressionPreset(level);
    setSettings((s) => ({
      ...s,
      compression: level,
      quality: preset.quality,
      dpi: preset.dpi,
    }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cj-pdf-export-title"
      onClick={() => !exporting && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 id="cj-pdf-export-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {t.pdfExport.title}
          </h2>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label={t.common.close}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto cj-scroll px-6 py-5 space-y-5">
          {/* Document Title */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              {t.pdfExport.docTitle}
            </label>
            <input
              type="text"
              value={settings.title}
              onChange={(e) => setSettings((s) => ({ ...s, title: e.target.value }))}
              placeholder={documentName}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* Scope if multi-select active */}
          {selectedCount > 0 && selectedCount < totalPages && (
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.pdfExport.scope}
              </span>
              <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, selectedOnly: false }))}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    !settings.selectedOnly
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.pdfExport.allPages} ({totalPages})
                </button>
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, selectedOnly: true }))}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    settings.selectedOnly
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.pdfExport.selectedPagesOnly} ({selectedCount})
                </button>
              </div>
            </div>
          )}

          {/* Size & Orientation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.pdfExport.pageSize}
              </label>
              <select
                value={settings.pageSize}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, pageSize: e.target.value as PdfPageSize }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="a4">A4 (210 × 297 mm)</option>
                <option value="a5">A5 (148 × 210 mm)</option>
                <option value="a3">A3 (297 × 420 mm)</option>
                <option value="letter">Letter (216 × 279 mm)</option>
                <option value="legal">Legal (216 × 356 mm)</option>
                <option value="custom">{t.editor.crop.custom}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.pdfExport.orientation}
              </label>
              <select
                value={settings.orientation}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, orientation: e.target.value as PdfOrientation }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="portrait">{t.pdfExport.portrait}</option>
                <option value="landscape">{t.pdfExport.landscape}</option>
                <option value="auto">{t.pdfExport.autoOrient}</option>
              </select>
            </div>
          </div>

          {settings.pageSize === 'custom' && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.pdfExport.customWidth}
                </label>
                <input
                  type="number"
                  min={40}
                  max={1200}
                  value={settings.customWidthMm}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, customWidthMm: Number(e.target.value) || 210 }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.pdfExport.customHeight}
                </label>
                <input
                  type="number"
                  min={40}
                  max={1200}
                  value={settings.customHeightMm}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, customHeightMm: Number(e.target.value) || 297 }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                />
              </div>
            </div>
          )}

          {/* Compression Level */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              {t.pdfExport.compression}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['low', 'medium', 'high'] as PdfCompression[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => handleCompressionChange(lvl)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                    settings.compression === lvl
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t.pdfExport.compressionNote}
            </p>
          </div>

          {/* Quality, DPI & Margins */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1.5">
                <span>{t.pdfExport.quality}</span>
                <span className="font-mono tabular-nums">{Math.round(settings.quality * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.35}
                max={0.95}
                step={0.01}
                value={settings.quality}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, quality: Number(e.target.value) }))
                }
                className="w-full cj-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1.5">
                <span>{t.pdfExport.margins}</span>
                <span className="font-mono tabular-nums">{settings.marginMm} mm</span>
              </div>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={settings.marginMm}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, marginMm: Number(e.target.value) }))
                }
                className="w-full cj-slider"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.pdfExport.resolution}
              </label>
              <select
                value={settings.dpi}
                onChange={(e) => setSettings((s) => ({ ...s, dpi: Number(e.target.value) }))}
                className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
              >
                <option value={96}>96 DPI</option>
                <option value={150}>150 DPI</option>
                <option value={200}>200 DPI</option>
                <option value={300}>300 DPI</option>
              </select>
            </div>
          </div>

          {/* Background color & Page Numbers */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.includePageNumbers}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, includePageNumbers: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>{t.pdfExport.pageNumbers}</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>{t.pdfExport.bgColor}</span>
              <input
                type="color"
                value={settings.backgroundColor}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, backgroundColor: e.target.value }))
                }
                className="w-8 h-7 rounded cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </label>
          </div>

          {/* Optional Watermark */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.pdfExport.watermark}
              </label>
              <input
                type="text"
                value={settings.watermarkText}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, watermarkText: e.target.value }))
                }
                placeholder={t.pdfExport.watermarkPlaceholder}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1.5">
                <span>{t.pdfExport.watermarkOpacity}</span>
                <span className="font-mono tabular-nums">
                  {Math.round(settings.watermarkOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.5}
                step={0.01}
                value={settings.watermarkOpacity}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, watermarkOpacity: Number(e.target.value) }))
                }
                className="w-full cj-slider"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600 dark:text-slate-400">
            <span>{t.pdfExport.estimatedSize}: </span>
            <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              ~{formatBytes(estimatedBytes)}
            </strong>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">
              {targetPageCount} {targetPageCount === 1 ? t.common.page : t.common.pages}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={onClose}
              className="min-h-11 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => onExport(settings)}
              className="inline-flex min-h-11 items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60"
            >
              {exporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{progressText || t.pdfExport.exporting}</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>{t.pdfExport.exportBtn}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
