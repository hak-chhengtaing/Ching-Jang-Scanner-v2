import { useState } from 'react';
import { Bold, Image as ImageIcon, Italic, Move, Type } from 'lucide-react';
import type { TranslationDict } from '../../i18n/translations';
import {
  type PdfWatermarkConfig,
  type WatermarkFontFamily,
  type WatermarkPosition,
  type WatermarkScope,
  getWatermarkPresetCoords,
  resolveWatermarkTargetPages,
} from '../../utils/pageNumberUtils';
import {
  MAX_IMAGE_FILE_MB,
  SCAN_IMAGE_ACCEPT,
  validateImageFilesWithSignatures,
} from '../../utils/uploadValidation';
import { FileDropzone } from '../common/FileDropzone';

interface WatermarkPanelProps {
  t: TranslationDict;
  config: PdfWatermarkConfig;
  totalPages: number;
  onChange: (updater: (prev: PdfWatermarkConfig) => PdfWatermarkConfig) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

const GRID_POSITIONS: Array<{ id: WatermarkPosition; short: string }> = [
  { id: 'top-left', short: 'TL' },
  { id: 'top-center', short: 'TC' },
  { id: 'top-right', short: 'TR' },
  { id: 'center-left', short: 'CL' },
  { id: 'center', short: 'C' },
  { id: 'center-right', short: 'CR' },
  { id: 'bottom-left', short: 'BL' },
  { id: 'bottom-center', short: 'BC' },
  { id: 'bottom-right', short: 'BR' },
];

export function WatermarkPanel({ t, config, totalPages, onChange, onNotify }: WatermarkPanelProps) {
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [heicWarning, setHeicWarning] = useState(false);
  const wmT = t.signPdf.watermark;
  const targetPages = resolveWatermarkTargetPages(totalPages, config);

  const handleImageFilesSelected = async (files: File[]) => {
    setUploadError(null);
    setHeicWarning(false);
    const validation = await validateImageFilesWithSignatures(files.slice(0, 1));
    if (validation.heic.length > 0) {
      setHeicWarning(true);
      onNotify('warning', t.validation.heicTitle);
      return;
    }
    if (validation.invalidSignature.length > 0) {
      setUploadError(t.validation.invalidImageSignature);
      onNotify('error', t.validation.invalidImageSignature);
      return;
    }
    if (validation.unsupported.length > 0 || validation.tooLarge.length > 0 || validation.accepted.length === 0) {
      setUploadError(t.dashboard.invalidFile);
      onNotify('error', t.dashboard.invalidFile);
      return;
    }
    const file = validation.accepted[0];
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        onChange((prev) => ({
          ...prev,
          enabled: true,
          kind: 'image',
          imageDataUrl: dataUrl,
          imageAspectRatio: aspect,
        }));
      };
      img.onerror = () => onNotify('error', t.common.error);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const applyPresetPosition = (pos: WatermarkPosition) => {
    const coords = getWatermarkPresetCoords(pos);
    onChange((prev) => ({
      ...prev,
      position: pos,
      x: coords.x,
      y: coords.y,
      rotation: coords.rotation !== undefined ? coords.rotation : prev.rotation,
    }));
  };

  const toggleSelectedPage = (pageNum: number) => {
    onChange((prev) => {
      const has = prev.selectedPages.includes(pageNum);
      const next = has
        ? prev.selectedPages.filter((p) => p !== pageNum)
        : [...prev.selectedPages, pageNum].sort((a, b) => a - b);
      return { ...prev, selectedPages: next };
    });
  };

  return (
    <div className="space-y-4">

      {/* Enable Toggle */}
      <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          {wmT.enable}
        </span>
        <input
          type="checkbox"
          checked={config.enabled}
          onChange={(e) => onChange((prev) => ({ ...prev, enabled: e.target.checked }))}
          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
        />
      </label>

      {/* Kind Switcher: Text / Image */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
        {(
          [
            { id: 'text', icon: Type, label: wmT.kindText },
            { id: 'image', icon: ImageIcon, label: wmT.kindImage },
          ] as const
        ).map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, kind: id, enabled: true }))}
            className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors ${
              config.kind === id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Text Watermark Controls */}
      {config.kind === 'text' ? (
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              {wmT.textLabel}
            </label>
            <input
              type="text"
              value={config.text}
              onChange={(e) => onChange((prev) => ({ ...prev, text: e.target.value, enabled: true }))}
              placeholder={wmT.textPlaceholder}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                {wmT.fontLabel}
              </label>
              <select
                value={config.fontFamily}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, fontFamily: e.target.value as WatermarkFontFamily }))
                }
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="helvetica">Helvetica</option>
                <option value="times">Times Roman</option>
                <option value="courier">Courier</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                {wmT.colorLabel}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={config.color}
                  aria-label={wmT.colorLabel}
                  onChange={(e) => onChange((prev) => ({ ...prev, color: e.target.value }))}
                  className="w-8 h-7 rounded border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer"
                />
                <button
                  type="button"
                  aria-label={wmT.bold}
                  onClick={() => onChange((prev) => ({ ...prev, bold: !prev.bold }))}
                  className={`p-1.5 rounded border ${
                    config.bold
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={wmT.italic}
                  onClick={() => onChange((prev) => ({ ...prev, italic: !prev.italic }))}
                  className={`p-1.5 rounded border ${
                    config.italic
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
              <span>{wmT.fontSize}</span>
              <span className="font-mono tabular-nums">{config.fontSize}pt</span>
            </div>
            <input
              type="range"
              min={12}
              max={110}
              step={1}
              value={config.fontSize}
              onChange={(e) => onChange((prev) => ({ ...prev, fontSize: Number(e.target.value) }))}
              className="w-full cj-slider"
            />
          </div>
        </div>
      ) : (
        /* Image Watermark Controls */
        <div className="space-y-3">
          {config.imageDataUrl && (
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white cj-canvas-bg p-3 flex flex-col items-center gap-2">
              <img
                src={config.imageDataUrl}
                alt="Watermark preview"
                className="max-h-24 object-contain"
              />
            </div>
          )}
          <FileDropzone
            t={t}
            variant="compact"
            accept={SCAN_IMAGE_ACCEPT}
            multiple={false}
            error={uploadError}
            heicWarning={heicWarning}
            maxSizeMb={MAX_IMAGE_FILE_MB}
            title={config.imageDataUrl ? wmT.changeImage : wmT.uploadImage}
            buttonLabel={config.imageDataUrl ? wmT.changeImage : wmT.uploadImage}
            ariaLabel={wmT.uploadImage}
            onFilesSelected={handleImageFilesSelected}
            onDismissError={() => setUploadError(null)}
          />
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={config.preserveAspect}
              onChange={(e) => onChange((prev) => ({ ...prev, preserveAspect: e.target.checked }))}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>{wmT.preserveAspect}</span>
          </label>
        </div>
      )}

      {/* Positioning: 9-grid + Diagonal + Free Drag */}
      <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
        <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
          {wmT.positionLabel}
        </span>
        <div className="grid grid-cols-3 gap-1">
          {GRID_POSITIONS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-label={wmT.positions[p.id]}
              onClick={() => applyPresetPosition(p.id)}
              className={`py-1.5 text-[11px] font-medium rounded border transition-colors ${
                config.position === p.id
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {wmT.positions[p.id]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => applyPresetPosition('diagonal')}
            className={`py-1.5 text-[11px] font-medium rounded border ${
              config.position === 'diagonal'
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {wmT.positions.diagonal}
          </button>
          <button
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, position: 'custom', enabled: true }))}
            className={`inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded border ${
              config.position === 'custom'
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Move className="w-3 h-3" />
            <span>{wmT.positions.custom}</span>
          </button>
        </div>

        {/* X / Y fine positioning */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>X</span>
              <span className="font-mono tabular-nums">{Math.round(config.x * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.95}
              step={0.01}
              value={config.x}
              aria-label={t.common.watermarkXPosition}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, x: Number(e.target.value), position: 'custom' }))
              }
              className="w-full cj-slider"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Y</span>
              <span className="font-mono tabular-nums">{Math.round(config.y * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.95}
              step={0.01}
              value={config.y}
              aria-label={t.common.watermarkYPosition}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, y: Number(e.target.value), position: 'custom' }))
              }
              className="w-full cj-slider"
            />
          </div>
        </div>
      </div>

      {/* Scale, Opacity, Rotation */}
      <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>{wmT.scaleLabel}</span>
            <span className="font-mono tabular-nums">{Math.round(config.scale * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.25}
            max={2.4}
            step={0.05}
            value={config.scale}
            aria-label={wmT.scaleLabel}
            onChange={(e) => onChange((prev) => ({ ...prev, scale: Number(e.target.value) }))}
            className="w-full cj-slider"
          />
        </div>
        <div>
          <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>{wmT.opacityLabel}</span>
            <span className="font-mono tabular-nums">{Math.round(config.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.01}
            value={config.opacity}
            aria-label={wmT.opacityLabel}
            onChange={(e) => onChange((prev) => ({ ...prev, opacity: Number(e.target.value) }))}
            className="w-full cj-slider"
          />
        </div>
        <div>
          <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>{wmT.rotationLabel}</span>
            <span className="font-mono tabular-nums">{config.rotation}°</span>
          </div>
          <input
            type="range"
            min={-180}
            max={180}
            step={1}
            value={config.rotation}
            aria-label={wmT.rotationLabel}
            onChange={(e) => onChange((prev) => ({ ...prev, rotation: Number(e.target.value) }))}
            className="w-full cj-slider"
          />
        </div>
      </div>

      {/* Page Scope */}
      <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
        <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
          {wmT.applyToLabel}
        </span>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          {(
            [
              { id: 'all', label: wmT.scopeAll },
              { id: 'selected', label: wmT.scopeSelected },
              { id: 'range', label: wmT.scopeRange },
            ] as Array<{ id: WatermarkScope; label: string }>
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onChange((prev) => ({ ...prev, scope: s.id }))}
              className={`py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                config.scope === s.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {config.scope === 'selected' && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => {
              const active = config.selectedPages.includes(pNum);
              return (
                <button
                  key={pNum}
                  type="button"
                  onClick={() => toggleSelectedPage(pNum)}
                  className={`min-w-8 h-7 px-2 text-xs font-mono rounded border transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {pNum}
                </button>
              );
            })}
          </div>
        )}

        {config.scope === 'range' && (
          <input
            type="text"
            value={config.rangeText}
            onChange={(e) => onChange((prev) => ({ ...prev, rangeText: e.target.value }))}
            placeholder={wmT.rangePlaceholder}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
          />
        )}

        {config.enabled && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {wmT.activePagesHint}:{' '}
            <strong className="font-mono text-slate-700 dark:text-slate-200">
              {targetPages.length > 0 ? targetPages.join(', ') : '—'}
            </strong>
          </p>
        )}
      </div>
    </div>
  );
}
