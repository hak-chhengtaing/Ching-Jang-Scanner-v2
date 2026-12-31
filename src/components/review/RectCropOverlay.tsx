import { useMemo, useRef, useState } from 'react';
import { Move } from 'lucide-react';
import type { TranslationDict } from '../../i18n/translations';
import type { CropQuad, Point2D } from '../../types/scanner';
import { clamp } from '../../utils/geometry';

interface RectCropOverlayProps {
  t: TranslationDict;
  quad: CropQuad;
  onChange: (quad: CropQuad) => void;
  /** Displayed frame pixel size (after rotation). */
  frameWidth: number;
  frameHeight: number;
  /** Locked width/height ratio in display pixels, or null for free crop. */
  aspectRatio: number | null;
}

interface NormalizedRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type DragMode = 'corner' | 'edge' | 'center';

interface DragState {
  mode: DragMode;
  index: number;
  startPt: Point2D;
  startRect: NormalizedRect;
}

const CORNER_ANCHORS: Point2D[] = [
  { x: 1, y: 1 }, // TL anchored to BR
  { x: 0, y: 1 }, // TR anchored to BL
  { x: 0, y: 0 }, // BR anchored to TL
  { x: 1, y: 0 }, // BL anchored to TR
];
const CORNER_DIRS: Point2D[] = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 1 },
  { x: -1, y: 1 },
];

function rectFromQuad(quad: CropQuad): NormalizedRect {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  return {
    x0: clamp(Math.min(...xs), 0, 1),
    y0: clamp(Math.min(...ys), 0, 1),
    x1: clamp(Math.max(...xs), 0, 1),
    y1: clamp(Math.max(...ys), 0, 1),
  };
}

export function quadFromRect(rect: NormalizedRect): CropQuad {
  return [
    { x: rect.x0, y: rect.y0 },
    { x: rect.x1, y: rect.y0 },
    { x: rect.x1, y: rect.y1 },
    { x: rect.x0, y: rect.y1 },
  ];
}

function makeRect(x0: number, y0: number, x1: number, y1: number): NormalizedRect {
  return {
    x0: clamp(Math.min(x0, x1), 0, 1),
    y0: clamp(Math.min(y0, y1), 0, 1),
    x1: clamp(Math.max(x0, x1), 0, 1),
    y1: clamp(Math.max(y0, y1), 0, 1),
  };
}

/**
 * Straight-edge crop editor on Review Scan. Provides four corner handles, four
 * middle-edge handles and a draggable center, with optional original-aspect lock.
 */
export function RectCropOverlay({
  t,
  quad,
  onChange,
  frameWidth,
  frameHeight,
  aspectRatio,
}: RectCropOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState<{ mode: DragMode; index: number } | null>(null);

  const minW = Math.max(0.05, 48 / Math.max(1, frameWidth));
  const minH = Math.max(0.05, 48 / Math.max(1, frameHeight));

  // Aspect ratio in normalized width/height units: wNorm = k * hNorm.
  const k = aspectRatio ? (aspectRatio * frameHeight) / Math.max(1, frameWidth) : null;

  const rect = useMemo(() => rectFromQuad(quad), [quad]);
  const center: Point2D = { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 };
  const mids: Point2D[] = [
    { x: center.x, y: rect.y0 },
    { x: rect.x1, y: center.y },
    { x: center.x, y: rect.y1 },
    { x: rect.x0, y: center.y },
  ];
  const edgeLabels = [
    t.scanner.review.edgeTop,
    t.scanner.review.edgeRight,
    t.scanner.review.edgeBottom,
    t.scanner.review.edgeLeft,
  ];

  const pointFromClient = (clientX: number, clientY: number): Point2D => {
    const box = overlayRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return {
      x: clamp((clientX - box.left) / Math.max(1, box.width), 0, 1),
      y: clamp((clientY - box.top) / Math.max(1, box.height), 0, 1),
    };
  };

  const computeCorner = (start: NormalizedRect, corner: number, pt: Point2D): NormalizedRect => {
    const anchor = CORNER_ANCHORS[corner];
    const dir = CORNER_DIRS[corner];
    const rawW = Math.abs(pt.x - anchor.x);
    const rawH = Math.abs(pt.y - anchor.y);
    const maxW = dir.x > 0 ? 1 - anchor.x : anchor.x;
    const maxH = dir.y > 0 ? 1 - anchor.y : anchor.y;

    if (k) {
      const maxAllowedH = Math.max(0.01, Math.min(maxH, maxW / k));
      const minAllowedH = Math.max(
        0.001,
        Math.min(maxAllowedH, Math.max(minH, Math.min(maxW, minW) / k)),
      );
      let h = Math.max(rawH, rawW / k);
      h = clamp(h, minAllowedH, maxAllowedH);
      let w = Math.min(maxW, k * h);
      h = clamp(Math.min(maxAllowedH, w / k), 0.001, maxAllowedH);
      w = Math.min(maxW, k * h);
      return makeRect(
        anchor.x,
        anchor.y,
        anchor.x + dir.x * w,
        anchor.y + dir.y * h,
      );
    }

    const w = clamp(rawW, Math.min(minW, maxW), maxW);
    const h = clamp(rawH, Math.min(minH, maxH), maxH);
    return makeRect(anchor.x, anchor.y, anchor.x + dir.x * w, anchor.y + dir.y * h);
  };

  const computeEdge = (start: NormalizedRect, edge: number, pt: Point2D): NormalizedRect => {
    if (!k) {
      if (edge === 0) return makeRect(start.x0, clamp(pt.y, 0, start.y1 - minH), start.x1, start.y1);
      if (edge === 1) return makeRect(start.x0, start.y0, clamp(pt.x, start.x0 + minW, 1), start.y1);
      if (edge === 2) return makeRect(start.x0, start.y0, start.x1, clamp(pt.y, start.y0 + minH, 1));
      return makeRect(clamp(pt.x, 0, start.x1 - minW), start.y0, start.x1, start.y1);
    }

    if (edge === 0 || edge === 2) {
      const anchorY = edge === 0 ? start.y1 : start.y0;
      const dirY = edge === 0 ? -1 : 1;
      const centerX = (start.x0 + start.x1) / 2;
      const maxW = Math.max(0.02, 2 * Math.min(centerX, 1 - centerX));
      const maxH = Math.max(0.02, Math.min(dirY < 0 ? anchorY : 1 - anchorY, maxW / k));
      const floorH = Math.max(0.001, Math.min(maxH, Math.max(minH, Math.min(maxW, minW) / k)));
      let h = clamp(Math.max(Math.abs(pt.y - anchorY), minH), floorH, maxH);
      let w = k * h;
      if (w > maxW) {
        w = maxW;
        h = w / k;
      }
      const y = anchorY + dirY * h;
      return makeRect(centerX - w / 2, anchorY, centerX + w / 2, y);
    }

    const anchorX = edge === 1 ? start.x0 : start.x1;
    const dirX = edge === 1 ? 1 : -1;
    const centerY = (start.y0 + start.y1) / 2;
    const maxH = Math.max(0.02, 2 * Math.min(centerY, 1 - centerY));
    const maxW = Math.max(0.02, Math.min(dirX > 0 ? 1 - anchorX : anchorX, maxH * k));
    const floorH = Math.max(0.001, Math.min(maxH, Math.max(minH, Math.min(maxW, minW) / k)));
    let h = clamp(Math.abs(pt.x - anchorX) / Math.max(0.0001, k), floorH, maxH);
    h = clamp(Math.max(h, minH), floorH, maxH);
    let w = Math.min(maxW, k * h);
    h = w / k;
    const x = anchorX + dirX * w;
    return makeRect(anchorX, centerY - h / 2, x, centerY + h / 2);
  };

  const computeCenter = (start: NormalizedRect, pt: Point2D): NormalizedRect => {
    const dx = pt.x - dragRef.current!.startPt.x;
    const dy = pt.y - dragRef.current!.startPt.y;
    const w = start.x1 - start.x0;
    const h = start.y1 - start.y0;
    const x0 = clamp(start.x0 + dx, 0, 1 - w);
    const y0 = clamp(start.y0 + dy, 0, 1 - h);
    return { x0, y0, x1: x0 + w, y1: y0 + h };
  };

  const beginDrag = (event: React.PointerEvent<HTMLElement>, mode: DragMode, index: number) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events may not support pointer capture
    }
    dragRef.current = {
      mode,
      index,
      startPt: pointFromClient(event.clientX, event.clientY),
      startRect: { ...rect },
    };
    setDragging({ mode, index });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    const pt = pointFromClient(event.clientX, event.clientY);
    let next: NormalizedRect;
    if (drag.mode === 'corner') next = computeCorner(drag.startRect, drag.index, pt);
    else if (drag.mode === 'edge') next = computeEdge(drag.startRect, drag.index, pt);
    else next = computeCenter(drag.startRect, pt);

    if (next.x1 - next.x0 < 0.02 || next.y1 - next.y0 < 0.02) return;
    onChange(quadFromRect(next));
  };

  const endDrag = (event: React.PointerEvent<HTMLElement>) => {
    dragRef.current = null;
    setDragging(null);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release failures
    }
  };

  const rectPath = `M ${rect.x0 * 100} ${rect.y0 * 100} H ${rect.x1 * 100} V ${rect.y1 * 100} H ${rect.x0 * 100} Z`;
  const maskPath = `M 0 0 H 100 V 100 H 0 Z ${rectPath}`;
  const handleProps = (mode: DragMode, index: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => beginDrag(e, mode, index),
    onPointerMove: handlePointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  });

  return (
    <div ref={overlayRef} className="absolute inset-0 touch-none select-none">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <path d={maskPath} fill="rgba(2, 6, 23, 0.58)" fillRule="evenodd" />
        <path
          d={rectPath}
          fill="rgba(37, 99, 235, 0.08)"
          stroke="#3b82f6"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={`M ${center.x * 100} ${rect.y0 * 100} V ${rect.y1 * 100} M ${rect.x0 * 100} ${center.y * 100} H ${rect.x1 * 100}`}
          fill="none"
          stroke="rgba(255,255,255,0.35)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <button
        type="button"
        aria-label={t.editor.crop.centerHandle}
        title={t.editor.crop.centerHandle}
        className="group absolute flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center justify-center focus:outline-none"
        style={{ left: `${center.x * 100}%`, top: `${center.y * 100}%` }}
        {...handleProps('center', 0)}
      >
        <span
          className={`pointer-events-none flex h-9 w-9 items-center justify-center rounded-full border border-white/90 bg-slate-900/65 text-white shadow-lg transition-all group-focus-visible:ring-2 group-focus-visible:ring-blue-300 ${
            dragging?.mode === 'center' ? 'scale-110 bg-blue-600' : ''
          }`}
        >
          <Move className="h-4 w-4" />
        </span>
      </button>

      {mids.map((mid, idx) => {
        const isHorizontal = idx === 0 || idx === 2;
        return (
          <button
            key={`rect-edge-${idx}`}
            type="button"
            aria-label={edgeLabels[idx]}
            title={edgeLabels[idx]}
            className={`group absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center focus:outline-none ${
              isHorizontal ? 'cursor-ns-resize' : 'cursor-ew-resize'
            }`}
            style={{ left: `${mid.x * 100}%`, top: `${mid.y * 100}%` }}
            {...handleProps('edge', idx)}
          >
            <span
              className={`pointer-events-none block rounded-full border-2 border-blue-600 bg-white shadow-md transition-transform group-hover:scale-110 ${
                isHorizontal ? 'h-2 w-8' : 'h-8 w-2'
              } ${dragging?.mode === 'edge' && dragging.index === idx ? 'scale-110' : ''}`}
            />
          </button>
        );
      })}

      {quad.map((point, idx) => {
        // Always keep handles bound to the visual rect corners.
        const corners: Point2D[] = [
          { x: rect.x0, y: rect.y0 },
          { x: rect.x1, y: rect.y0 },
          { x: rect.x1, y: rect.y1 },
          { x: rect.x0, y: rect.y1 },
        ];
        const corner = corners[idx] ?? point;
        return (
          <button
            key={`rect-corner-${idx}`}
            type="button"
            aria-label={`${t.scanner.review.cornerHandle} ${idx + 1}`}
            title={`${t.scanner.review.cornerHandle} ${idx + 1}`}
            className="group absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center justify-center focus:outline-none"
            style={{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }}
            {...handleProps('corner', idx)}
          >
            <span
              className={`pointer-events-none flex h-6 w-6 items-center justify-center rounded-md border-[2.5px] border-blue-600 bg-white shadow-md transition-transform group-hover:scale-110 group-focus-visible:ring-2 group-focus-visible:ring-blue-300 ${
                dragging?.mode === 'corner' && dragging.index === idx ? 'scale-110' : ''
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}
