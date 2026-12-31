import type { TranslationDict } from '../../i18n/translations';
import {
  type PageNumberAlign,
  type PageNumberFormat,
  type PageNumberStyle,
  type PageNumberVPos,
  type PdfPageNumberConfig,
  resolvePageNumberLabel,
} from '../../utils/pageNumberUtils';

interface PageNumberPanelProps {
  t: TranslationDict;
  config: PdfPageNumberConfig;
  totalPages: number;
  activePageNum: number;
  onJumpToPage: (pageNum: number) => void;
  onChange: (updater: (prev: PdfPageNumberConfig) => PdfPageNumberConfig) => void;
}

const QUICK_NUMS = [1, 2, 3, 4, 5];

export function PageNumberPanel({
  t,
  config,
  totalPages,
  activePageNum,
  onJumpToPage,
  onChange,
}: PageNumberPanelProps) {
  const pnT = t.signPdf.pageNumbers;

  const previewStrip = Array.from({ length: Math.min(totalPages, 16) }, (_, idx) => {
    const p = idx + 1;
    return {
      pdfPage: p,
      label: resolvePageNumberLabel(p, totalPages, config),
    };
  });

  return (
    <div className="space-y-4">
      {/* Enable toggle */}
      <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          {pnT.enable}
        </span>
        <input
          type="checkbox"
          checked={config.enabled}
          onChange={(e) => onChange((prev) => ({ ...prev, enabled: e.target.checked }))}
          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
        />
      </label>

      {/* Start numbering on PDF page (independent setting #1 — default 3) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="pn-start-pdf-page"
            className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
          >
            {pnT.startPdfPage}
          </label>
          <input
            id="pn-start-pdf-page"
            type="number"
            min={1}
            max={Math.max(1, totalPages)}
            value={config.startPdfPage}
            onChange={(e) => {
              const v = Math.max(1, Math.min(Math.max(1, totalPages), Number(e.target.value) || 1));
              onChange((prev) => ({ ...prev, startPdfPage: v, enabled: true }));
            }}
            className="w-16 px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-right"
          />
        </div>
        <div className="grid grid-cols-5 gap-1">
          {QUICK_NUMS.map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => onChange((prev) => ({ ...prev, startPdfPage: num, enabled: true }))}
              className={`py-1.5 text-xs font-mono rounded border transition-colors ${
                config.startPdfPage === num
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {num}
            </button>
          ))}
        </div>
      </div>

      {/* Starting displayed page number (independent setting #2 — default 1) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="pn-start-display-num"
            className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
          >
            {pnT.startDisplayNumber}
          </label>
          <input
            id="pn-start-display-num"
            type="number"
            min={0}
            max={9999}
            value={config.startDisplayNumber}
            onChange={(e) => {
              const v = Math.max(0, Number(e.target.value) || 0);
              onChange((prev) => ({ ...prev, startDisplayNumber: v, enabled: true }));
            }}
            className="w-16 px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-right"
          />
        </div>
        <div className="grid grid-cols-5 gap-1">
          {QUICK_NUMS.map((num) => (
            <button
              key={num}
              type="button"
              onClick={() =>
                onChange((prev) => ({ ...prev, startDisplayNumber: num, enabled: true }))
              }
              className={`py-1.5 text-xs font-mono rounded border transition-colors ${
                config.startDisplayNumber === num
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {num}
            </button>
          ))}
        </div>
      </div>

      {/* Live Page-by-Page Mapping Preview */}
      <div className="p-2.5 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/50 space-y-1.5">
        <span className="block text-[11px] font-semibold text-blue-900 dark:text-blue-200">
          {pnT.livePreviewTitle}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {previewStrip.map(({ pdfPage, label }) => (
            <button
              key={pdfPage}
              type="button"
              onClick={() => onJumpToPage(pdfPage)}
              className={`px-2 py-1 rounded text-[11px] font-mono tabular-nums border transition-colors ${
                activePageNum === pdfPage
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : label
                    ? 'border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-400'
              }`}
            >
              P{pdfPage}: {label ?? '—'}
            </button>
          ))}
          {totalPages > 16 && (
            <span className="text-[11px] text-slate-500 self-center">+{totalPages - 16}</span>
          )}
        </div>
      </div>

      {/* End page & Skip Cover */}
      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 items-center">
        <div>
          <label
            htmlFor="pn-end-pdf-page"
            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
          >
            {pnT.endPdfPage}
          </label>
          <input
            id="pn-end-pdf-page"
            type="number"
            min={1}
            max={Math.max(1, totalPages)}
            placeholder={String(totalPages)}
            value={config.endPdfPage ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              onChange((prev) => ({
                ...prev,
                endPdfPage: raw === '' ? null : Math.max(1, Number(raw) || totalPages),
              }));
            }}
            className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-4 cursor-pointer">
          <input
            type="checkbox"
            checked={config.skipCoverPage}
            onChange={(e) => onChange((prev) => ({ ...prev, skipCoverPage: e.target.checked }))}
            className="rounded border-slate-300 text-blue-600"
          />
          <span>{pnT.skipCover}</span>
        </label>
      </div>

      {/* Format, Prefix, Suffix */}
      <div className="space-y-2.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {pnT.formatLabel}
          </label>
          <select
            value={config.format}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, format: e.target.value as PageNumberFormat }))
            }
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="number">1, 2, 3</option>
            <option value="page-n">Page 1, Page 2</option>
            <option value="n-of-total">1 / N</option>
            <option value="roman-lower">i, ii, iii</option>
            <option value="roman-upper">I, II, III</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              {pnT.prefixLabel}
            </label>
            <input
              type="text"
              value={config.prefix}
              onChange={(e) => onChange((prev) => ({ ...prev, prefix: e.target.value }))}
              placeholder="- "
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              {pnT.suffixLabel}
            </label>
            <input
              type="text"
              value={config.suffix}
              onChange={(e) => onChange((prev) => ({ ...prev, suffix: e.target.value }))}
              placeholder=" -"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
      </div>

      {/* Position & Alignment */}
      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div>
          <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {pnT.vPosLabel}
          </span>
          <div className="grid grid-cols-2 gap-1">
            {(['top', 'bottom'] as PageNumberVPos[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, vPos: v }))}
                className={`py-1.5 text-[11px] font-medium rounded border ${
                  config.vPos === v
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {v === 'top' ? pnT.top : pnT.bottom}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {pnT.alignLabel}
          </span>
          <div className="grid grid-cols-3 gap-1">
            {(['left', 'center', 'right'] as PageNumberAlign[]).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, align: a }))}
                className={`py-1.5 text-[11px] font-medium rounded border ${
                  config.align === a
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {a === 'left' ? pnT.left : a === 'center' ? pnT.center : pnT.right}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Style, Size, Color */}
      <div className="grid grid-cols-3 gap-2 items-end">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {pnT.styleLabel}
          </label>
          <select
            value={config.fontStyle}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, fontStyle: e.target.value as PageNumberStyle }))
            }
            className="w-full px-1.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="normal">{pnT.styleNormal}</option>
            <option value="bold">{pnT.styleBold}</option>
            <option value="italic">{pnT.styleItalic}</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {pnT.fontSize}
          </label>
          <input
            type="number"
            min={7}
            max={28}
            value={config.fontSize}
            onChange={(e) =>
              onChange((prev) => ({
                ...prev,
                fontSize: Math.max(7, Math.min(28, Number(e.target.value) || 10)),
              }))
            }
            className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {pnT.colorLabel}
          </label>
          <input
            type="color"
            value={config.color}
            aria-label={pnT.colorLabel}
            onChange={(e) => onChange((prev) => ({ ...prev, color: e.target.value }))}
            className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer"
          />
        </div>
      </div>

      {/* Margins X / Y */}
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>{pnT.marginX}</span>
            <span className="font-mono tabular-nums">{config.marginX}pt</span>
          </div>
          <input
            type="range"
            min={8}
            max={120}
            step={1}
            value={config.marginX}
            aria-label={pnT.marginX}
            onChange={(e) => onChange((prev) => ({ ...prev, marginX: Number(e.target.value) }))}
            className="w-full cj-slider"
          />
        </div>
        <div>
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>{pnT.marginY}</span>
            <span className="font-mono tabular-nums">{config.marginY}pt</span>
          </div>
          <input
            type="range"
            min={6}
            max={100}
            step={1}
            value={config.marginY}
            aria-label={pnT.marginY}
            onChange={(e) => onChange((prev) => ({ ...prev, marginY: Number(e.target.value) }))}
            className="w-full cj-slider"
          />
        </div>
      </div>
    </div>
  );
}
