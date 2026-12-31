import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { TranslationDict } from '../../i18n/translations';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_EDIT_STATE,
  type CropQuad,
  type FilterPreset,
} from '../../types/scanner';
import { CAMERA_FILTERS, buildFilterThumbnail } from '../../utils/cameraUtils';

interface FilterPickerProps {
  t: TranslationDict;
  sourceDataUrl: string;
  cropQuad: CropQuad;
  rotation: number;
  cropApplied: boolean;
  selected: FilterPreset;
  onSelect: (preset: FilterPreset) => void;
  layout?: 'strip' | 'grid';
  /** Optional preset list; defaults to the compact camera filter set. */
  presets?: readonly FilterPreset[];
  columns?: 4 | 5;
}

/** Filter chips with real processed thumbnails of the current page. */
export function FilterPicker({
  t,
  sourceDataUrl,
  cropQuad,
  rotation,
  cropApplied,
  selected,
  onSelect,
  layout = 'strip',
  presets,
  columns = 5,
}: FilterPickerProps) {
  const [thumbs, setThumbs] = useState<Partial<Record<FilterPreset, string>>>({});
  const quadKey = `${cropQuad.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join('|')}`;
  const presetKey = (presets ?? CAMERA_FILTERS).join(',');
  const activePresets = presets ?? CAMERA_FILTERS;

  useEffect(() => {
    let cancelled = false;
    setThumbs({});
    const list = presetKey ? (presetKey.split(',') as FilterPreset[]) : CAMERA_FILTERS;

    const baseEdits = {
      ...DEFAULT_EDIT_STATE,
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      annotations: [],
      rotation,
      cropQuad: cropQuad.map((p) => ({ ...p })) as CropQuad,
      cropApplied,
    };

    (async () => {
      for (const preset of list) {
        if (cancelled) return;
        try {
          const url = await buildFilterThumbnail(
            sourceDataUrl,
            { ...baseEdits, filter: preset },
            168,
          );
          if (cancelled) return;
          setThumbs((prev) => ({ ...prev, [preset]: url }));
        } catch {
          // Thumbnails are best-effort; the filter still applies without one.
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
    })();

    return () => {
      cancelled = true;
    };
    // cropQuad is tracked through quadKey; presets through presetKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceDataUrl, quadKey, rotation, cropApplied, presetKey]);

  const items = activePresets.map((preset) => {
    const active = selected === preset;
    const thumb = thumbs[preset];
    return (
      <button
        key={preset}
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(preset)}
        className={`group flex w-full min-w-0 flex-col items-center gap-1.5 rounded-2xl p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 sm:p-1.5 ${
          active ? 'bg-white/10' : 'hover:bg-white/5'
        }`}
      >
        <span
          className={`cj-filter-thumb relative block h-12 w-12 overflow-hidden rounded-xl border-2 bg-slate-800 transition-colors sm:h-16 sm:w-16 ${
            active ? 'border-blue-400' : 'border-white/15 group-hover:border-white/35'
          }`}
        >
          {thumb ? (
            <img src={thumb} alt="" className="h-full w-full object-cover" draggable={false} />
          ) : (
            <span className="block h-full w-full animate-pulse bg-slate-700/70" />
          )}
          {active && (
            <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white shadow">
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
          )}
        </span>
        <span
          className={`w-full text-center text-[10.5px] font-medium leading-tight sm:text-[11px] ${
            active ? 'text-white' : 'text-white/70'
          }`}
        >
          {t.editor.filters[preset]}
        </span>
      </button>
    );
  });

  return (
    <div
      className={`grid w-full ${
        columns === 4 ? 'grid-cols-4' : 'grid-cols-5'
      } justify-items-center gap-x-0.5 sm:gap-x-1 ${
        layout === 'grid' ? 'gap-y-2' : 'items-start'
      }`}
    >
      {items}
    </div>
  );
}
