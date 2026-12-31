import { useRef, useState } from 'react';
import { Move } from 'lucide-react';
import type { TranslationDict } from '../../i18n/translations';
import type { CropQuad, Point2D } from '../../types/scanner';
import {
  clamp,
  getQuadCentroid,
  getQuadEdgeMidpoints,
  moveQuadEdge,
  translateQuad,
} from '../../utils/geometry';

interface CropQuadOverlayProps {
  t: TranslationDict;
  quad: CropQuad;
  onChange: (quad: CropQuad) => void;
  frameWidth: number;
  frameHeight: number;
}

type DragMode = 'corner' | 'edge' | 'center';

interface DragState {
  mode: DragMode;
  index: number;
  startPt: Point2D;
  startQuad: CropQuad;
}

const EDGE_PAIRS: ReadonlyArray<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
];

/**
 * Interactive perspective-crop editor used in the camera review step.
 * Supports four corner handles, four edge handles and a draggable center.
 */
export function CropQuadOverlay({
  t,
  quad,
  onChange,
  frameWidth,
  frameHeight,
}: CropQuadOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState<DragMode | null>(null);

  const edgeMids = getQuadEdgeMidpoints(quad);
  const center = getQuadCentroid(quad);
  const edgeLabels = [
    t.scanner.review.edgeTop,
    t.scanner.review.edgeRight,
    t.scanner.review.edgeBottom,
    t.scanner.review.edgeLeft,
  ];

  const quadPath = `M ${quad[0].x * 100} ${quad[0].y * 100} L ${quad[1].x * 100} ${quad[1].y * 100} L ${quad[2].x * 100} ${quad[2].y * 100} L ${quad[3].x * 100} ${quad[3].y * 100} Z`;
  const maskPath = `M 0 0 H 100 V 100 H 0 Z ${quadPath}`;

  const pointFromClient = (clientX: number, clientY: number): Point2D => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((clientY - rect.top) / Math.max(1, rect.height), 0, 1),
    };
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
      startQuad: quad.map((p) => ({ ...p })) as CropQuad,
    };
    setDragging(mode);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    const pt = pointFromClient(event.clientX, event.clientY);
    const dx = pt.x - drag.startPt.x;
    const dy = pt.y - drag.startPt.y;

    if (drag.mode === 'corner') {
      const next = drag.startQuad.map((p) => ({ ...p })) as CropQuad;
      next[drag.index] = pt;
      onChange(next);
      return;
    }
    if (drag.mode === 'edge') {
      onChange(moveQuadEdge(drag.startQuad, drag.index as 0 | 1 | 2 | 3, dx, dy));
      return;
    }
    onChange(translateQuad(drag.startQuad, dx, dy));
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

  return (
    <div
      ref={overlayRef}
      data-testid="camera-crop-overlay"
      className="absolute inset-0 touch-none select-none"
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <path d={maskPath} fill="rgba(2, 6, 23, 0.55)" fillRule="evenodd" />
        <path
          d={quadPath}
          fill="rgba(37, 99, 235, 0.12)"
          stroke="#ffffff"
          strokeWidth="3.4"
          strokeOpacity="0.92"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={quadPath}
          fill="none"
          stroke="#3b82f6"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <button
        type="button"
        aria-label={t.editor.crop.centerHandle}
        title={t.editor.crop.centerHandle}
        className="group absolute flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center justify-center focus:outline-none"
        style={{ left: `${center.x * 100}%`, top: `${center.y * 100}%` }}
        onPointerDown={(e) => beginDrag(e, 'center', 0)}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <span
          className={`pointer-events-none flex h-9 w-9 items-center justify-center rounded-full border border-white/90 bg-slate-900/65 text-white shadow-lg transition-all group-hover:bg-blue-600 group-focus-visible:ring-2 group-focus-visible:ring-blue-300 ${
            dragging === 'center' ? 'scale-110 bg-blue-600' : ''
          }`}
        >
          <Move className="h-4 w-4" />
        </span>
      </button>

      {edgeMids.map((mid, idx) => {
        const [aIdx, bIdx] = EDGE_PAIRS[idx];
        const a = quad[aIdx];
        const b = quad[bIdx];
        const angleDeg =
          (Math.atan2(
            (b.y - a.y) * frameHeight,
            (b.x - a.x) * frameWidth,
          ) *
            180) /
          Math.PI;
        const isHorizontal = idx === 0 || idx === 2;
        return (
          <button
            key={`edge-${idx}`}
            type="button"
            aria-label={edgeLabels[idx]}
            title={edgeLabels[idx]}
            className={`group absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center focus:outline-none ${
              isHorizontal ? 'cursor-ns-resize' : 'cursor-ew-resize'
            }`}
            style={{ left: `${mid.x * 100}%`, top: `${mid.y * 100}%` }}
            onPointerDown={(e) => beginDrag(e, 'edge', idx)}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <span
              className={`pointer-events-none block h-2.5 w-7 rounded-full border-2 border-blue-600 bg-white shadow-md transition-transform group-hover:scale-110 ${
                dragging === 'edge' && dragRef.current?.index === idx ? 'scale-110' : ''
              }`}
              style={{ transform: `rotate(${angleDeg}deg)` }}
            />
          </button>
        );
      })}

      {quad.map((point, idx) => (
        <button
          key={`corner-${idx}`}
          type="button"
          aria-label={`${t.scanner.review.cornerHandle} ${idx + 1}`}
          title={`${t.scanner.review.cornerHandle} ${idx + 1}`}
          className="group absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center justify-center focus:outline-none"
          style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
          onPointerDown={(e) => beginDrag(e, 'corner', idx)}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span
            className={`pointer-events-none flex h-[22px] w-[22px] items-center justify-center rounded-full border-[2.5px] border-blue-600 bg-white shadow-md transition-transform group-hover:scale-110 group-focus-visible:ring-2 group-focus-visible:ring-blue-300 ${
              dragging === 'corner' && dragRef.current?.index === idx ? 'scale-110' : ''
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
          </span>
        </button>
      ))}
    </div>
  );
}
