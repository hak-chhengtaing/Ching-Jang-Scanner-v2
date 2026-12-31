import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Maximize2,
  Minimize2,
  Redo2,
  Scan,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TranslationDict } from '../../i18n/translations';
import type { PageEditState } from '../../types/scanner';
import { renderEditedPageToCanvas } from '../../utils/canvasEngine';
import { clamp } from '../../utils/geometry';

const PREVIEW_MAX_EDGE = 2048;
const MAX_ZOOM = 6;
const RENDER_DEBOUNCE_MS = 70;

interface ReviewStageProps {
  t: TranslationDict;
  itemId: string;
  originalDataUrl: string;
  edits: PageEditState;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

interface PointerPoint {
  x: number;
  y: number;
}

type GestureState =
  | {
      type: 'pinch';
      startDist: number;
      startZoom: number;
      startMid: PointerPoint;
      startPan: PointerPoint;
    }
  | {
      type: 'pan';
      startPoint: PointerPoint;
      startPan: PointerPoint;
      startZoom: number;
      startTime: number;
      moved: boolean;
    }
  | null;

function distance(a: PointerPoint, b: PointerPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function midpoint(a: PointerPoint, b: PointerPoint): PointerPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Large review preview with pinch/wheel zoom, panning, fit-to-screen,
 * full-screen mode, original/edited comparison, and undo/redo controls.
 */
export function ReviewStage({
  t,
  itemId,
  originalDataUrl,
  edits,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: ReviewStageProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointersRef = useRef<Map<number, PointerPoint>>(new Map());
  const gestureRef = useRef<GestureState>(null);
  const lastTapRef = useRef<{ time: number; point: PointerPoint } | null>(null);

  const [rendering, setRendering] = useState(true);
  const [hasCanvas, setHasCanvas] = useState(false);
  const [compare, setCompare] = useState<'edited' | 'original'>('edited');
  const [fullscreen, setFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<PointerPoint>({ x: 0, y: 0 });

  const editsKey = JSON.stringify(edits);

  const clampPan = useCallback((value: PointerPoint, z: number): PointerPoint => {
    if (z <= 1.01) return { x: 0, y: 0 };
    const rect = viewportRef.current?.getBoundingClientRect();
    const maxX = ((rect?.width ?? 0) * (z - 1)) / 2;
    const maxY = ((rect?.height ?? 0) * (z - 1)) / 2;
    return {
      x: clamp(value.x, -maxX, maxX),
      y: clamp(value.y, -maxY, maxY),
    };
  }, []);

  const zoomTo = useCallback(
    (next: number) => {
      const z = clamp(next, 1, MAX_ZOOM);
      setZoom(z);
      setPan((prev) => clampPan(prev, z));
    },
    [clampPan],
  );

  const fitToScreen = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Reset view when the selected image changes.
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setCompare('edited');
    setFullscreen(false);
    setHasCanvas(false);
  }, [itemId]);

  // Render the non-destructive edit pipeline into the preview canvas.
  useEffect(() => {
    if (compare === 'original') return;
    let cancelled = false;
    setRendering(true);
    const timer = window.setTimeout(async () => {
      try {
        const out = await renderEditedPageToCanvas(originalDataUrl, edits, {
          maxEdge: PREVIEW_MAX_EDGE,
          includeAnnotations: false,
          applyCrop: edits.cropApplied,
        });
        if (cancelled) {
          out.width = 0;
          out.height = 0;
          return;
        }
        const target = canvasRef.current;
        if (!target) {
          out.width = 0;
          out.height = 0;
          return;
        }
        target.width = out.width;
        target.height = out.height;
        const ctx = target.getContext('2d');
        if (ctx) ctx.drawImage(out, 0, 0);
        out.width = 0;
        out.height = 0;
        setHasCanvas(true);
      } catch {
        // Keep the previous preview if rendering fails.
      } finally {
        if (!cancelled) setRendering(false);
      }
    }, RENDER_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // editsKey captures nested edit changes without re-running on unrelated renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originalDataUrl, editsKey, compare]);

  // Ctrl/Cmd + wheel (trackpad pinch) zooms the preview.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setZoom((prev) => {
        const next = clamp(prev * (event.deltaY < 0 ? 1.12 : 0.89), 1, MAX_ZOOM);
        setPan((current) => clampPan(current, next));
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [clampPan]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const el = viewportRef.current;
    if (!el) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort
    }

    const pointers = Array.from(pointersRef.current.values());
    if (pointers.length >= 2) {
      gestureRef.current = {
        type: 'pinch',
        startDist: Math.max(1, distance(pointers[0], pointers[1])),
        startZoom: zoom,
        startMid: midpoint(pointers[0], pointers[1]),
        startPan: pan,
      };
    } else if (pointers.length === 1) {
      gestureRef.current = {
        type: 'pan',
        startPoint: { x: event.clientX, y: event.clientY },
        startPan: pan,
        startZoom: zoom,
        startTime: performance.now(),
        moved: false,
      };
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const gesture = gestureRef.current;
    if (!gesture) return;

    if (gesture.type === 'pinch') {
      const pointers = Array.from(pointersRef.current.values());
      if (pointers.length < 2) return;
      const dist = Math.max(1, distance(pointers[0], pointers[1]));
      const nextZoom = clamp(gesture.startZoom * (dist / gesture.startDist), 1, MAX_ZOOM);
      const mid = midpoint(pointers[0], pointers[1]);
      const nextPan = {
        x: gesture.startPan.x + (mid.x - gesture.startMid.x),
        y: gesture.startPan.y + (mid.y - gesture.startMid.y),
      };
      setZoom(nextZoom);
      setPan(clampPan(nextPan, nextZoom));
      return;
    }

    if (gesture.type === 'pan') {
      if (gesture.startZoom <= 1.01) return;
      const dx = event.clientX - gesture.startPoint.x;
      const dy = event.clientY - gesture.startPoint.y;
      if (Math.hypot(dx, dy) > 4) gesture.moved = true;
      setPan(clampPan({ x: gesture.startPan.x + dx, y: gesture.startPan.y + dy }, zoom));
    }
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    const gesture = gestureRef.current;

    if (gesture?.type === 'pan' && pointersRef.current.size === 0) {
      const quick = performance.now() - gesture.startTime < 260 && !gesture.moved;
      if (quick) {
        const point = { x: event.clientX, y: event.clientY };
        const last = lastTapRef.current;
        const isDouble =
          last != null && performance.now() - last.time < 320 && distance(last.point, point) < 36;
        if (isDouble) {
          lastTapRef.current = null;
          if (zoom > 1.05) fitToScreen();
          else zoomTo(2.5);
        } else {
          lastTapRef.current = { time: performance.now(), point };
        }
      }
    }

    if (pointersRef.current.size < 2 && gesture?.type === 'pinch') {
      gestureRef.current = pointersRef.current.size === 1 ? null : null;
    }
    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
      return;
    }
    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      gestureRef.current = {
        type: 'pan',
        startPoint: { x: remaining.x, y: remaining.y },
        startPan: pan,
        startZoom: zoom,
        startTime: performance.now(),
        moved: true,
      };
    }
  };

  const zoomPercent = Math.round(zoom * 100);
  const showOriginal = compare === 'original';

  return (
    <div
      className={`${
        fullscreen ? 'fixed inset-0 z-[80]' : 'relative'
      } flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-950`}
    >
      <div
        ref={viewportRef}
        className="cj-review-viewport relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden bg-slate-950"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <div
          className="flex h-full w-full items-center justify-center will-change-transform"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          {showOriginal ? (
            <img
              src={originalDataUrl}
              alt={t.scanner.review.original}
              draggable={false}
              className="block h-auto max-h-full w-auto max-w-full select-none rounded-lg bg-white object-contain shadow-2xl"
            />
          ) : (
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={t.scanner.review.title}
              className={`block h-auto max-h-full w-auto max-w-full rounded-lg bg-white object-contain shadow-2xl transition-opacity duration-150 ${
                hasCanvas ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
        </div>

        {rendering && !showOriginal && (
          <span className="pointer-events-none absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/10 bg-slate-950/75 px-3 py-1.5 text-[11px] text-slate-100 backdrop-blur">
            <Loader2 className="h-3 w-3 animate-spin" />
            {t.scanner.review.processing}
          </span>
        )}

        {fullscreen && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center pt-[calc(env(safe-area-inset-top,0px)+10px)]">
            <span className="rounded-full border border-white/10 bg-slate-950/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
              {showOriginal ? t.scanner.review.original : t.scanner.review.edited}
            </span>
          </div>
        )}
      </div>

      {/* Undo / Redo */}
      <div className="pointer-events-auto absolute left-3 top-3 flex items-center gap-1 rounded-full border border-white/10 bg-slate-950/70 p-1 backdrop-blur sm:left-4 sm:top-4">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label={t.common.undo}
          title={t.common.undo}
          className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 disabled:text-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Undo2 className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label={t.common.redo}
          title={t.common.redo}
          className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 disabled:text-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Redo2 className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* Compare + fullscreen */}
      <div className="pointer-events-auto absolute right-3 top-3 flex items-center gap-1.5 sm:right-4 sm:top-4">
        <div
          role="group"
          aria-label={t.scanner.review.imageInfo}
          className="inline-flex rounded-full border border-white/10 bg-slate-950/70 p-1 backdrop-blur"
        >
          <button
            type="button"
            aria-pressed={compare === 'edited'}
            onClick={() => setCompare('edited')}
            className={`min-h-9 rounded-full px-3 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
              compare === 'edited' ? 'bg-blue-600 text-white shadow' : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            {t.scanner.review.edited}
          </button>
          <button
            type="button"
            aria-pressed={compare === 'original'}
            onClick={() => setCompare('original')}
            className={`min-h-9 rounded-full px-3 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
              compare === 'original'
                ? 'bg-blue-600 text-white shadow'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            {t.scanner.review.original}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setFullscreen((v) => !v)}
          aria-label={fullscreen ? t.scanner.review.exitFullscreen : t.scanner.review.fullscreen}
          title={fullscreen ? t.scanner.review.exitFullscreen : t.scanner.review.fullscreen}
          aria-pressed={fullscreen}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-slate-950/70 text-white backdrop-blur transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {fullscreen ? <Minimize2 className="h-[18px] w-[18px]" /> : <Maximize2 className="h-[18px] w-[18px]" />}
        </button>
      </div>

      {/* Zoom controls */}
      <div className="pointer-events-auto absolute bottom-3 right-3 flex flex-col overflow-hidden rounded-full border border-white/10 bg-slate-950/75 backdrop-blur sm:bottom-4 sm:right-4">
        <button
          type="button"
          onClick={() => zoomTo(zoom * 1.35)}
          disabled={zoom >= MAX_ZOOM - 0.01}
          aria-label={t.scanner.review.zoomIn}
          title={t.scanner.review.zoomIn}
          className="flex h-11 w-11 items-center justify-center text-white transition-colors hover:bg-white/10 disabled:text-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <ZoomIn className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          onClick={fitToScreen}
          aria-label={t.scanner.review.fitToScreen}
          title={t.scanner.review.fitToScreen}
          className="flex h-10 w-11 items-center justify-center border-y border-white/10 font-mono text-[10px] tabular-nums text-slate-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          onClick={() => zoomTo(zoom / 1.35)}
          disabled={zoom <= 1.01}
          aria-label={t.scanner.review.zoomOut}
          title={t.scanner.review.zoomOut}
          className="flex h-11 w-11 items-center justify-center text-white transition-colors hover:bg-white/10 disabled:text-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <ZoomOut className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          onClick={fitToScreen}
          aria-label={t.scanner.review.fitToScreen}
          title={t.scanner.review.fitToScreen}
          className="flex h-11 w-11 items-center justify-center border-t border-white/10 text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Scan className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}
