import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  Check,
  Focus,
  Globe,
  Hand,
  Info,
  Lightbulb,
  ScanEye,
  ScanLine,
  Sun,
  SwitchCamera,
  Trash2,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import type { CameraRange, FlashMode } from '../../hooks/useCameraStream';
import type { TranslationDict } from '../../i18n/translations';
import type { AppLanguage, CropQuad, FilterPreset, ScannedPage } from '../../types/scanner';
import { FilterPicker } from './FilterPicker';

const FLASH_ORDER: FlashMode[] = ['auto', 'on', 'off'];

interface SheetShellProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}

/** Bottom-sheet container shared by all camera panels. */
export function SheetShell({ title, closeLabel, onClose, children }: SheetShellProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      className="absolute inset-0 z-40 flex items-end justify-center bg-slate-950/65 backdrop-blur-[2px]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[84dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-700/70 bg-slate-900 pb-[env(safe-area-inset-bottom,0px)] text-white shadow-2xl sm:mb-6 sm:max-w-lg sm:rounded-3xl"
      >
        <div className="px-5 pt-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
          <div className="flex items-center justify-between gap-3 pb-3">
            <h2 className="min-w-0 truncate text-base font-semibold">{title}</h2>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="cj-cam-btn h-10 w-10 shrink-0"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
        <div className="cj-scroll min-h-0 flex-1 overflow-y-auto border-t border-white/10 px-5 py-4">
          {children}
        </div>
      </div>
    </div>
  );
}

export function CameraHelpSheet({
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
    { icon: Lightbulb, text: t.scanner.helpTip1 },
    { icon: Sun, text: t.scanner.helpTip2 },
    { icon: ScanLine, text: t.scanner.helpTip3 },
    { icon: Hand, text: t.scanner.helpTip4 },
  ];

  return (
    <SheetShell title={t.scanner.helpTitle} closeLabel={t.common.close} onClose={onClose}>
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
        {tips.map(({ icon: Icon, text }, idx) => (
          <li
            key={idx}
            className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 p-3"
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
              <Icon className="h-4 w-4" />
            </span>
            <p className="text-sm leading-relaxed text-slate-100">{text}</p>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex items-start gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-3 text-emerald-50">
        <ScanEye className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
        <p className="text-sm leading-relaxed">{t.scanner.helpAutoCapture}</p>
      </div>
    </SheetShell>
  );
}

interface CameraFiltersSheetProps {
  t: TranslationDict;
  onClose: () => void;
  sourceDataUrl: string | null;
  cropQuad: CropQuad;
  rotation: number;
  cropApplied: boolean;
  selected: FilterPreset;
  onSelect: (preset: FilterPreset) => void;
}

export function CameraFiltersSheet({
  t,
  onClose,
  sourceDataUrl,
  cropQuad,
  rotation,
  cropApplied,
  selected,
  onSelect,
}: CameraFiltersSheetProps) {
  return (
    <SheetShell title={t.scanner.filtersTitle} closeLabel={t.common.close} onClose={onClose}>
      {sourceDataUrl ? (
        <FilterPicker
          t={t}
          sourceDataUrl={sourceDataUrl}
          cropQuad={cropQuad}
          rotation={rotation}
          cropApplied={cropApplied}
          selected={selected}
          onSelect={onSelect}
          layout="grid"
        />
      ) : (
        <div className="flex h-28 items-center justify-center gap-2 text-sm text-slate-300">
          <ScanLine className="h-4 w-4 animate-pulse" />
          <span>{t.common.loading}</span>
        </div>
      )}
      <p className="mt-4 text-center text-xs leading-relaxed text-slate-400">
        {t.scanner.filtersHint}
      </p>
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

interface CameraOptionsSheetProps {
  t: TranslationDict;
  onClose: () => void;
  torchSupported: boolean;
  flashMode: FlashMode;
  onChangeFlashMode: (mode: FlashMode) => void;
  autoCapture: boolean;
  onToggleAutoCapture: () => void;
  zoomRange: CameraRange | null;
  zoomValue: number;
  onChangeZoom: (value: number) => void;
  exposureRange: CameraRange | null;
  exposureValue: number;
  onChangeExposure: (value: number) => void;
  photoResolution: { width: number; height: number } | null;
  canSwitchCamera: boolean;
  onSwitchCamera: () => void;
}

export function CameraOptionsSheet({
  t,
  onClose,
  torchSupported,
  flashMode,
  onChangeFlashMode,
  autoCapture,
  onToggleAutoCapture,
  zoomRange,
  zoomValue,
  onChangeZoom,
  exposureRange,
  exposureValue,
  onChangeExposure,
  photoResolution,
  canSwitchCamera,
  onSwitchCamera,
}: CameraOptionsSheetProps) {
  const exposureText = `${exposureValue > 0 ? '+' : ''}${
    Number.isInteger(exposureValue) ? exposureValue : exposureValue.toFixed(1)
  }`;

  return (
    <SheetShell title={t.scanner.cameraOptionsTitle} closeLabel={t.common.close} onClose={onClose}>
      <div className="space-y-4">
        {torchSupported && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              {t.scanner.flash}
            </h3>
            <div
              className="inline-flex w-full rounded-xl bg-white/5 p-1"
              role="group"
              aria-label={t.scanner.flashModeLabel}
            >
              {FLASH_ORDER.map((mode) => {
                const active = flashMode === mode;
                const Icon = mode === 'off' ? ZapOff : Zap;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeFlashMode(mode)}
                    className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors ${
                      active ? 'bg-blue-500 text-white shadow' : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{t.scanner.flashModes[mode]}</span>
                  </button>
                );
              })}
            </div>
            {flashMode === 'auto' && (
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {t.scanner.autoFlashHint}
              </p>
            )}
          </section>
        )}

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">{t.scanner.autoCaptureLabel}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
              {t.scanner.autoCaptureHint}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoCapture}
            aria-label={t.scanner.autoCaptureLabel}
            onClick={onToggleAutoCapture}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              autoCapture ? 'bg-blue-500' : 'bg-white/20'
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
                autoCapture ? 'translate-x-5' : ''
              }`}
            />
          </button>
        </div>

        {zoomRange && (
          <label className="block">
            <span className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
              <span>{t.scanner.zoom}</span>
              <span className="font-mono tabular-nums text-white">{zoomValue.toFixed(1)}×</span>
            </span>
            <input
              type="range"
              min={zoomRange.min}
              max={zoomRange.max}
              step={zoomRange.step}
              value={zoomValue}
              onChange={(e) => onChangeZoom(Number(e.target.value))}
              className="cj-cam-slider w-full"
              aria-label={t.scanner.zoom}
            />
          </label>
        )}

        {exposureRange && (
          <label className="block">
            <span className="mb-2 flex items-center justify-between text-xs font-medium text-slate-300">
              <span>{t.scanner.exposure}</span>
              <span className="font-mono tabular-nums text-white">{exposureText}</span>
            </span>
            <input
              type="range"
              min={exposureRange.min}
              max={exposureRange.max}
              step={exposureRange.step}
              value={exposureValue}
              onChange={(e) => onChangeExposure(Number(e.target.value))}
              className="cj-cam-slider w-full"
              aria-label={t.scanner.exposure}
            />
          </label>
        )}

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Focus className="h-4 w-4 shrink-0" />
          <span>{t.scanner.tapToFocus}</span>
        </div>

        {photoResolution && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-2.5 text-xs">
            <span className="text-slate-300">{t.scanner.photoSize}</span>
            <span className="font-mono tabular-nums text-white">
              {photoResolution.width} × {photoResolution.height} px
            </span>
          </div>
        )}

        {canSwitchCamera && (
          <button
            type="button"
            onClick={() => {
              onSwitchCamera();
              onClose();
            }}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10"
          >
            <SwitchCamera className="h-4 w-4" />
            <span>{t.scanner.switchCamera}</span>
          </button>
        )}
      </div>
    </SheetShell>
  );
}

interface CameraPagesSheetProps {
  t: TranslationDict;
  pages: ScannedPage[];
  onClose: () => void;
  onRemovePage: (id: string) => void;
  onClearPages: () => void;
  onFinish: () => void;
}

export function CameraPagesSheet({
  t,
  pages,
  onClose,
  onRemovePage,
  onClearPages,
  onFinish,
}: CameraPagesSheetProps) {
  return (
    <SheetShell title={t.scanner.pagesSheet.title} closeLabel={t.common.close} onClose={onClose}>
      {pages.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-400">{t.scanner.pagesSheet.empty}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {pages.map((page, idx) => (
              <div
                key={page.id}
                className="relative overflow-hidden rounded-xl border border-white/10 bg-slate-800"
              >
                <div className="aspect-[3/4]">
                  <img
                    src={page.thumbnailDataUrl}
                    alt={`${t.scanner.review.pageLabel} ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                </div>
                <span className="absolute left-2 top-2 rounded-md bg-slate-950/75 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-white">
                  {idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => onRemovePage(page.id)}
                  aria-label={`${t.scanner.removeFromQueue} ${idx + 1}`}
                  className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/70 text-white transition-colors hover:bg-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClearPages}
              className="min-h-11 rounded-xl px-3 text-sm font-medium text-red-300 transition-colors hover:bg-red-500/10"
            >
              {t.scanner.pagesSheet.clearAll}
            </button>
          </div>
        </>
      )}

      <button
        type="button"
        disabled={pages.length === 0}
        onClick={onFinish}
        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Check className="h-4 w-4" />
        <span>
          {t.scanner.pagesSheet.openEditor} ({pages.length})
        </span>
      </button>
    </SheetShell>
  );
}

interface ConfirmSheetProps {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmSheet({
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmSheetProps) {
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCancelRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-5 backdrop-blur-sm"
      role="presentation"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900 p-5 text-white shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
            <Info className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{message}</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 rounded-xl bg-red-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-red-500"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
