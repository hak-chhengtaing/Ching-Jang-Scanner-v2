import { useMemo } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronRight,
  Crop,
  Download,
  FileArchive,
  FilePenLine,
  Globe,
  Grid2x2,
  ImageDown,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Share2,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { TranslationDict } from '../../i18n/translations';
import {
  DEFAULT_CLEAN_OPTIONS,
  type AppLanguage,
  type CropQuad,
  type DocumentCleanOptions,
  type FilterPreset,
  type ImageAdjustments,
  type PageEditState,
  type ReviewExportFormat,
  type ReviewExportResolution,
  type ReviewExportSettings,
  type ReviewScanItem,
} from '../../types/scanner';
import { REVIEW_ENHANCE_PRESETS, REVIEW_FILTERS } from '../../utils/cameraUtils';
import { detectBrowserImageFormatSupport } from '../../utils/imageConverter';
import { planScanExport } from '../../utils/imageExport';
import { SheetShell } from '../scanner/CameraSheets';
import { FilterPicker } from '../scanner/FilterPicker';

/* -------------------------------------------------------------------------- */
/*                                  Help                                      */
/* -------------------------------------------------------------------------- */

export function ReviewHelpSheet({
  t,
  language,
  onChangeLanguage,
  onClose,
}: {
  t: TranslationDict;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  onClose: () => void;
}) {
  const tips = [
    t.scanner.review.helpTip1,
    t.scanner.review.helpTip2,
    t.scanner.review.helpTip3,
    t.scanner.review.helpTip4,
  ];
  return (
    <SheetShell title={t.scanner.review.helpTitle} closeLabel={t.common.close} onClose={onClose}>
      <div className="mb-4 flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/5 p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <span className="flex items-center gap-2 text-sm font-medium">
          <Globe className="h-4 w-4 shrink-0 text-slate-300" />
          <span>{t.lang.label}</span>
        </span>
        <div
          className="inline-flex w-full rounded-lg bg-white/10 p-0.5 sm:w-auto sm:shrink-0"
          role="group"
          aria-label={t.lang.label}
        >
          <button
            type="button"
            aria-pressed={language === 'en'}
            onClick={() => onChangeLanguage('en')}
            className={`min-h-10 flex-1 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors sm:flex-none ${
              language === 'en' ? 'bg-blue-500 text-white shadow' : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            English
          </button>
          <button
            type="button"
            aria-pressed={language === 'km'}
            onClick={() => onChangeLanguage('km')}
            className={`min-h-10 flex-1 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors sm:flex-none ${
              language === 'km' ? 'bg-blue-500 text-white shadow' : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            ភាសាខ្មែរ
          </button>
        </div>
      </div>
      <ul className="space-y-3">
        {tips.map((tip, idx) => (
          <li
            key={idx}
            className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 p-3"
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
              <Sparkles className="h-4 w-4" />
            </span>
            <p className="text-sm leading-relaxed text-slate-100">{tip}</p>
          </li>
        ))}
      </ul>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                           Enhance & Filters                                */
/* -------------------------------------------------------------------------- */

interface FilterSheetProps {
  t: TranslationDict;
  kind: 'enhance' | 'filters';
  sourceDataUrl: string;
  cropQuad: CropQuad;
  rotation: number;
  cropApplied: boolean;
  selected: FilterPreset;
  onSelect: (preset: FilterPreset) => void;
  onClose: () => void;
}

export function ReviewFilterSheet({
  t,
  kind,
  sourceDataUrl,
  cropQuad,
  rotation,
  cropApplied,
  selected,
  onSelect,
  onClose,
}: FilterSheetProps) {
  const title =
    kind === 'enhance' ? t.scanner.review.tools.enhance : t.scanner.review.filtersTitle;
  const hint = kind === 'enhance' ? t.scanner.review.enhanceHint : t.scanner.review.filtersHint;
  return (
    <SheetShell title={title} closeLabel={t.common.close} onClose={onClose}>
      <FilterPicker
        t={t}
        sourceDataUrl={sourceDataUrl}
        cropQuad={cropQuad}
        rotation={rotation}
        cropApplied={cropApplied}
        selected={selected}
        onSelect={onSelect}
        presets={kind === 'enhance' ? REVIEW_ENHANCE_PRESETS : REVIEW_FILTERS}
        columns={4}
        layout="grid"
      />
      <p className="mt-3 text-center text-xs leading-relaxed text-slate-400">{hint}</p>
      <button
        type="button"
        onClick={onClose}
        className="mt-4 min-h-12 w-full rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
      >
        {t.common.done}
      </button>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Clean Document                                */
/* -------------------------------------------------------------------------- */

interface ToggleRowProps {
  label: string;
  hint?: string;
  checked: boolean;
  onToggle: () => void;
}

function ToggleRow({ label, hint, checked, onToggle }: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-white">{label}</p>
        {hint && <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
          checked ? 'bg-blue-500' : 'bg-white/20'
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : ''
          }`}
        />
      </button>
    </div>
  );
}

export function CleanSheet({
  t,
  clean,
  onChange,
  onClose,
}: {
  t: TranslationDict;
  clean: DocumentCleanOptions;
  onChange: (next: DocumentCleanOptions) => void;
  onClose: () => void;
}) {
  const patch = (partial: Partial<DocumentCleanOptions>) => onChange({ ...clean, ...partial });
  const copy = t.scanner.review.clean;
  const anyActive = clean.denoise || clean.reduceShadows || clean.whitenPaper || clean.textClarity;

  return (
    <SheetShell title={copy.title} closeLabel={t.common.close} onClose={onClose}>
      <p className="mb-3 text-xs leading-relaxed text-slate-400">{copy.hint}</p>
      <div className="space-y-2.5">
        <ToggleRow
          label={copy.removeNoise}
          hint={copy.removeNoiseHint}
          checked={clean.denoise}
          onToggle={() => patch({ denoise: !clean.denoise })}
        />
        <ToggleRow
          label={copy.reduceShadows}
          hint={copy.reduceShadowsHint}
          checked={clean.reduceShadows}
          onToggle={() => patch({ reduceShadows: !clean.reduceShadows })}
        />
        <ToggleRow
          label={copy.whitenPaper}
          hint={copy.whitenPaperHint}
          checked={clean.whitenPaper}
          onToggle={() => patch({ whitenPaper: !clean.whitenPaper })}
        />
        <ToggleRow
          label={copy.textClarity}
          hint={copy.textClarityHint}
          checked={clean.textClarity}
          onToggle={() => patch({ textClarity: !clean.textClarity })}
        />
        <ToggleRow
          label={copy.preserveInk}
          hint={copy.preserveInkHint}
          checked={clean.preserveInk}
          onToggle={() => patch({ preserveInk: !clean.preserveInk })}
        />
      </div>

      <label className={`mt-4 block rounded-2xl border border-white/10 bg-white/5 p-3 ${anyActive ? '' : 'opacity-60'}`}>
        <span className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
          <span>{copy.strength}</span>
          <span className="font-mono tabular-nums text-white">{Math.round(clean.strength)}%</span>
        </span>
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={clean.strength}
          disabled={!anyActive}
          onChange={(e) => patch({ strength: Number(e.target.value) })}
          className="cj-cam-slider w-full"
          aria-label={copy.strength}
        />
      </label>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_CLEAN_OPTIONS })}
          className="min-h-12 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
        >
          {copy.reset}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="min-h-12 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
        >
          {t.common.done}
        </button>
      </div>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 Adjust                                    */
/* -------------------------------------------------------------------------- */

type NumericAdjustmentKey =
  | 'brightness'
  | 'contrast'
  | 'sharpness'
  | 'saturation'
  | 'exposure'
  | 'highlights'
  | 'shadows'
  | 'gamma';

const ADJUST_CONTROLS: Array<{
  key: NumericAdjustmentKey;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'brightness', min: -100, max: 100, step: 1 },
  { key: 'contrast', min: -100, max: 100, step: 1 },
  { key: 'sharpness', min: 0, max: 100, step: 1 },
  { key: 'saturation', min: -100, max: 100, step: 1 },
  { key: 'exposure', min: -100, max: 100, step: 1 },
  { key: 'highlights', min: -100, max: 100, step: 1 },
  { key: 'shadows', min: -100, max: 100, step: 1 },
  { key: 'gamma', min: 0.4, max: 2.5, step: 0.05 },
];

interface AdjustSheetProps {
  t: TranslationDict;
  adjustments: ImageAdjustments;
  onChange: (key: NumericAdjustmentKey, value: number) => void;
  onReset: () => void;
  onClose: () => void;
}

export function AdjustSheet({ t, adjustments, onChange, onReset, onClose }: AdjustSheetProps) {
  const copy = t.scanner.review.adjust;
  return (
    <SheetShell title={copy.title} closeLabel={t.common.close} onClose={onClose}>
      <p className="mb-3 text-xs leading-relaxed text-slate-400">{copy.hint}</p>
      <div className="space-y-3">
        {ADJUST_CONTROLS.map(({ key, min, max, step }) => {
          const value = Number(adjustments[key] ?? 0);
          const display =
            key === 'gamma'
              ? value.toFixed(2)
              : `${value > 0 ? '+' : ''}${Math.round(value)}`;
          return (
            <label key={key} className="block rounded-2xl border border-white/10 bg-white/5 p-3">
              <span className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
                <span>{t.editor.adjustments[key]}</span>
                <span className="font-mono tabular-nums text-white">{display}</span>
              </span>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={(e) => onChange(key, Number(e.target.value))}
                className="cj-cam-slider w-full"
                aria-label={t.editor.adjustments[key]}
              />
            </label>
          );
        })}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onReset}
          className="min-h-12 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
        >
          {copy.reset}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="min-h-12 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
        >
          {t.common.done}
        </button>
      </div>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 Rotate                                    */
/* -------------------------------------------------------------------------- */

export function RotateSheet({
  t,
  rotation,
  onRotate,
  onSetRotation,
  onClose,
}: {
  t: TranslationDict;
  rotation: number;
  onRotate: (delta: -90 | 90) => void;
  onSetRotation: (value: number) => void;
  onClose: () => void;
}) {
  const copy = t.scanner.review.rotateSheet;
  const normalized = ((rotation % 360) + 360) % 360;
  return (
    <SheetShell title={copy.title} closeLabel={t.common.close} onClose={onClose}>
      <div className="mb-3 flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-3 py-2.5">
        <span className="text-xs text-slate-300">{t.scanner.review.tools.rotate}</span>
        <span className="font-mono text-sm tabular-nums text-white">{normalized}°</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onRotate(-90)}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
        >
          <RotateCcw className="h-4 w-4" />
          <span>{copy.left}</span>
        </button>
        <button
          type="button"
          onClick={() => onRotate(90)}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
        >
          <RotateCw className="h-4 w-4" />
          <span>{copy.right}</span>
        </button>
        <button
          type="button"
          onClick={() => onSetRotation(90)}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
        >
          <RotateCw className="h-4 w-4" />
          <span>{copy.quarter}</span>
        </button>
        <button
          type="button"
          onClick={() => onSetRotation(180)}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{copy.half}</span>
        </button>
      </div>
      <button
        type="button"
        onClick={() => onSetRotation(0)}
        className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
      >
        <RotateCcw className="h-4 w-4" />
        <span>{copy.reset}</span>
      </button>
      <button
        type="button"
        onClick={onClose}
        className="mt-3 min-h-12 w-full rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
      >
        {t.common.done}
      </button>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                                  More                                     */
/* -------------------------------------------------------------------------- */

export function MoreSheet({
  t,
  canEditInEditor,
  onAddAnotherScan,
  onPreviewAll,
  onDownloadAll,
  onOpenEditor,
  onDiscardCurrent,
  onClose,
}: {
  t: TranslationDict;
  canEditInEditor: boolean;
  onAddAnotherScan: () => void;
  onPreviewAll: () => void;
  onDownloadAll: () => void;
  onOpenEditor: () => void;
  onDiscardCurrent: () => void;
  onClose: () => void;
}) {
  const copy = t.scanner.review;
  const row =
    'flex min-h-12 w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-left text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400';
  return (
    <SheetShell title={copy.moreTitle} closeLabel={t.common.close} onClose={onClose}>
      <div className="space-y-2">
        <button type="button" onClick={onAddAnotherScan} className={row}>
          <Camera className="h-4 w-4 shrink-0 text-blue-300" />
          <span className="min-w-0 flex-1">{copy.addAnotherScan}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
        <button type="button" onClick={onPreviewAll} className={row}>
          <Grid2x2 className="h-4 w-4 shrink-0 text-blue-300" />
          <span className="min-w-0 flex-1">{copy.previewAll}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
        <button type="button" onClick={onDownloadAll} className={row}>
          <FileArchive className="h-4 w-4 shrink-0 text-blue-300" />
          <span className="min-w-0 flex-1">{t.scanner.save.downloadAllZip}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
        {canEditInEditor && (
          <button type="button" onClick={onOpenEditor} className={row}>
            <FilePenLine className="h-4 w-4 shrink-0 text-blue-300" />
            <span className="min-w-0 flex-1">{copy.openEditor}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
          </button>
        )}
        <button
          type="button"
          onClick={onDiscardCurrent}
          className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2.5 text-left text-sm font-medium text-red-100 transition-colors hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
        >
          <Trash2 className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1">{copy.discardCurrent}</span>
        </button>
      </div>
      <p className="mt-4 text-center text-xs leading-relaxed text-slate-400">
        {t.scanner.save.directSaveNote}
      </p>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Crop options                                 */
/* -------------------------------------------------------------------------- */

export function CropOptionsSheet({
  t,
  detecting,
  onAutoCrop,
  onManualCrop,
  onRectangleCrop,
  onFullImage,
  onClose,
}: {
  t: TranslationDict;
  detecting: boolean;
  onAutoCrop: () => void;
  onManualCrop: () => void;
  onRectangleCrop: () => void;
  onFullImage: () => void;
  onClose: () => void;
}) {
  const copy = t.scanner.review.crop;
  const optionClass =
    'flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-2 py-3 text-center text-xs font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50';
  return (
    <SheetShell title={copy.title} closeLabel={t.common.close} onClose={onClose}>
      <p className="mb-3 text-xs leading-relaxed text-slate-400">{copy.hint}</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onAutoCrop} disabled={detecting} className={optionClass}>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
            <Sparkles className="h-4 w-4" />
          </span>
          <span>{detecting ? copy.detecting : copy.autoCrop}</span>
        </button>
        <button type="button" onClick={onManualCrop} className={optionClass}>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
            <Crop className="h-4 w-4" />
          </span>
          <span>{copy.manualCrop}</span>
        </button>
        <button type="button" onClick={onRectangleCrop} className={optionClass}>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
            <Square className="h-4 w-4" />
          </span>
          <span>{copy.rectangle}</span>
        </button>
        <button type="button" onClick={onFullImage} className={optionClass}>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
            <RefreshCw className="h-4 w-4" />
          </span>
          <span>{copy.fullImage}</span>
        </button>
      </div>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                            Preview all images                             */
/* -------------------------------------------------------------------------- */

interface AllImagesSheetProps {
  t: TranslationDict;
  items: Array<{ id: string; thumbUrl: string; number: number }>;
  selectedId: string;
  busy: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onDownload: (id: string) => void;
  onAddAnotherScan: () => void;
  onDownloadAll: () => void;
  onOpenEditor: () => void;
  onClose: () => void;
}

export function AllImagesSheet({
  t,
  items,
  selectedId,
  busy,
  onSelect,
  onDelete,
  onDownload,
  onAddAnotherScan,
  onDownloadAll,
  onOpenEditor,
  onClose,
}: AllImagesSheetProps) {
  const copy = t.scanner.review;
  return (
    <SheetShell title={copy.allImagesTitle} closeLabel={t.common.close} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((item) => {
          const active = item.id === selectedId;
          return (
            <div
              key={item.id}
              className={`relative overflow-hidden rounded-xl border-2 bg-slate-800 transition-colors ${
                active ? 'border-blue-400' : 'border-white/10'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                aria-label={`${copy.selectImage} ${item.number}`}
                aria-pressed={active}
                className="block w-full text-left focus-visible:outline-none"
              >
                <div className="aspect-[3/4] bg-slate-800">
                  <img
                    src={item.thumbUrl}
                    alt={`${copy.imageLabel} ${item.number}`}
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                </div>
              </button>
              <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-slate-950/80 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-white">
                {item.number}
              </span>
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-slate-950/90 to-transparent p-1.5">
                <button
                  type="button"
                  onClick={() => onDownload(item.id)}
                  disabled={busy}
                  aria-label={`${copy.downloadImage} ${item.number}`}
                  title={copy.downloadImage}
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/70 text-white transition-colors hover:bg-blue-600 disabled:opacity-40"
                >
                  <ImageDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  disabled={busy}
                  aria-label={`${copy.deleteImage} ${item.number}`}
                  title={copy.deleteImage}
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/70 text-white transition-colors hover:bg-red-600 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 space-y-2">
        <button
          type="button"
          onClick={onAddAnotherScan}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-blue-400/50 bg-blue-500/10 px-4 text-sm font-semibold text-blue-50 transition-colors hover:bg-blue-500/20"
        >
          <Plus className="h-4 w-4" />
          <span>{copy.addAnotherScan}</span>
        </button>
        <button
          type="button"
          onClick={onDownloadAll}
          disabled={busy}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-50"
        >
          <FileArchive className="h-4 w-4" />
          <span>{t.scanner.save.downloadAllZip}</span>
        </button>
        <button
          type="button"
          onClick={onOpenEditor}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10"
        >
          <FilePenLine className="h-4 w-4" />
          <span>{copy.openEditor}</span>
        </button>
      </div>
    </SheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                                  Export                                   */
/* -------------------------------------------------------------------------- */

export interface ExportSuccessInfo {
  title: string;
  note: string;
  detail?: string;
}

interface ExportSheetProps {
  t: TranslationDict;
  item: Pick<ReviewScanItem, 'originalWidth' | 'originalHeight'>;
  edits: PageEditState;
  settings: ReviewExportSettings;
  onChangeSettings: (next: ReviewExportSettings) => void;
  totalImages: number;
  busy: boolean;
  progressText: string | null;
  success: ExportSuccessInfo | null;
  error: string | null;
  shareSupported: boolean;
  onSave: () => void;
  onShare: () => void;
  onDownloadAll: () => void;
  onClose: () => void;
}

const FORMAT_OPTIONS: Array<{ value: ReviewExportFormat; labelKey: 'jpg' | 'png' | 'webp' }> = [
  { value: 'image/jpeg', labelKey: 'jpg' },
  { value: 'image/png', labelKey: 'png' },
  { value: 'image/webp', labelKey: 'webp' },
];

const RESOLUTION_OPTIONS: Array<{ value: ReviewExportResolution; labelKey: 'resolutionOriginal' | 'resolutionHigh' | 'resolutionStandard' }> = [
  { value: 'original', labelKey: 'resolutionOriginal' },
  { value: 'high', labelKey: 'resolutionHigh' },
  { value: 'standard', labelKey: 'resolutionStandard' },
];

type QualityPreset = 'high' | 'standard' | 'custom';

function qualityPresetOf(quality: number): QualityPreset {
  if (quality >= 0.9) return 'high';
  if (Math.abs(quality - 0.82) < 0.04) return 'standard';
  return 'custom';
}

export function ExportSheet({
  t,
  item,
  edits,
  settings,
  onChangeSettings,
  totalImages,
  busy,
  progressText,
  success,
  error,
  shareSupported,
  onSave,
  onShare,
  onDownloadAll,
  onClose,
}: ExportSheetProps) {
  const copy = t.scanner.save;
  const support = useMemo(() => detectBrowserImageFormatSupport(), []);
  const plan = useMemo(
    () => planScanExport(item, edits, settings.resolution),
    [item, edits, settings.resolution],
  );
  const isPng = settings.format === 'image/png';
  const qualityPreset = qualityPresetOf(settings.quality);

  const setFormat = (format: ReviewExportFormat) => {
    if (format === 'image/webp' && !support.webp) return;
    onChangeSettings({ ...settings, format });
  };
  const setQualityPreset = (preset: QualityPreset) => {
    if (preset === 'high') onChangeSettings({ ...settings, quality: 0.94 });
    else if (preset === 'standard') onChangeSettings({ ...settings, quality: 0.82 });
    else onChangeSettings({ ...settings, quality: 0.72 });
  };

  const formatNote =
    settings.format === 'image/png'
      ? copy.pngLossless
      : settings.format === 'image/webp'
        ? copy.webpNote
        : copy.jpgNote;
  const qualityLabel =
    qualityPreset === 'high'
      ? copy.qualityHigh
      : qualityPreset === 'standard'
        ? copy.qualityStandard
        : copy.qualityCustom;

  return (
    <SheetShell title={copy.title} closeLabel={t.common.close} onClose={onClose}>
      <p className="mb-3 text-xs leading-relaxed text-slate-400">{copy.subtitle}</p>

      {success && (
        <div
          role="status"
          className="mb-4 flex items-start gap-3 rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-3"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-emerald-50">{success.title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-emerald-100">{success.note}</p>
            {success.detail && (
              <p className="mt-1 break-all font-mono text-[11px] text-emerald-200/90">
                {success.detail}
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs font-medium leading-relaxed text-amber-100"
        >
          {error}
        </div>
      )}

      {/* Format */}
      <section className="mb-4">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          {copy.format}
        </h3>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={copy.format}>
          {FORMAT_OPTIONS.map(({ value, labelKey }) => {
            const unsupported = value === 'image/webp' && !support.webp;
            const active = settings.format === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                disabled={unsupported}
                onClick={() => setFormat(value)}
                className={`min-h-12 rounded-xl border px-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                  active
                    ? 'border-blue-400 bg-blue-600 text-white'
                    : 'border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {copy[labelKey]}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
          {settings.format === 'image/webp' && !support.webp ? copy.webpUnsupported : formatNote}
        </p>
      </section>

      {/* Resolution */}
      <section className="mb-4">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          {copy.resolution}
        </h3>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={copy.resolution}>
          {RESOLUTION_OPTIONS.map(({ value, labelKey }) => {
            const active = settings.resolution === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeSettings({ ...settings, resolution: value })}
                className={`min-h-12 rounded-xl border px-2 text-[11px] font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                  active
                    ? 'border-blue-400 bg-blue-600 text-white'
                    : 'border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'
                }`}
              >
                {copy[labelKey]}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-slate-300">
          <span className="text-slate-400">{copy.outputDims}: </span>
          <span className="font-mono tabular-nums text-white">
            {plan.outputWidth} × {plan.outputHeight} px
          </span>
          {edits.cropApplied && (
            <span className="ml-2 text-[11px] text-slate-400">
              ({item.originalWidth} × {item.originalHeight} px {t.scanner.review.original.toLowerCase()})
            </span>
          )}
        </p>
      </section>

      {/* Quality */}
      {!isPng && (
        <section className="mb-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            {copy.quality}
          </h3>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={copy.quality}>
            {(['high', 'standard', 'custom'] as QualityPreset[]).map((preset) => {
              const active = qualityPreset === preset;
              const label =
                preset === 'high'
                  ? copy.qualityHigh
                  : preset === 'standard'
                    ? copy.qualityStandard
                    : copy.qualityCustom;
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setQualityPreset(preset)}
                  className={`min-h-12 rounded-xl border px-2 text-[11px] font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    active
                      ? 'border-blue-400 bg-blue-600 text-white'
                      : 'border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {qualityPreset === 'custom' && (
            <label className="mt-3 block rounded-2xl border border-white/10 bg-white/5 p-3">
              <span className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
                <span>{copy.qualityValue}</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(settings.quality * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={0.4}
                max={1}
                step={0.01}
                value={settings.quality}
                onChange={(e) => onChangeSettings({ ...settings, quality: Number(e.target.value) })}
                className="cj-cam-slider w-full"
                aria-label={copy.qualityValue}
              />
            </label>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            {qualityLabel} · {Math.round(settings.quality * 100)}%
          </p>
        </section>
      )}

      {busy && progressText && (
        <div
          role="status"
          className="mb-3 flex items-center justify-center gap-2 rounded-xl border border-blue-400/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-100"
        >
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-blue-200 border-t-transparent" />
          <span>{progressText}</span>
        </div>
      )}

      <div className="space-y-2">
        <button
          type="button"
          onClick={onSave}
          disabled={busy}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          <span>
            {busy && !progressText ? copy.exporting : `${copy.saveImage} (${copy[jpgKeyFor(settings.format)]})`}
          </span>
        </button>

        <button
          type="button"
          onClick={onShare}
          disabled={busy}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-50"
        >
          <Share2 className="h-4 w-4" />
          <span>{copy.shareImage}</span>
        </button>

        {totalImages > 1 && (
          <button
            type="button"
            onClick={onDownloadAll}
            disabled={busy}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            <FileArchive className="h-4 w-4" />
            <span>
              {copy.downloadAllZip} ({totalImages})
            </span>
          </button>
        )}
      </div>

      <p className="mt-3 text-center text-[11px] leading-relaxed text-slate-400">
        {shareSupported ? copy.directSaveNote : copy.shareFallbackNote}
      </p>
    </SheetShell>
  );
}

function jpgKeyFor(format: ReviewExportFormat): 'jpg' | 'png' | 'webp' {
  if (format === 'image/png') return 'png';
  if (format === 'image/webp') return 'webp';
  return 'jpg';
}
