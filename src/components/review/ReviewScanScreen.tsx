import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CircleHelp,
  Crop,
  Download,
  EllipsisVertical,
  Eraser,
  Grid2x2,
  Info,
  Loader2,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useElementSize } from '../../hooks/useElementSize';
import type { TranslationDict } from '../../i18n/translations';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CLEAN_OPTIONS,
  DEFAULT_EDIT_STATE,
  DEFAULT_REVIEW_EXPORT_SETTINGS,
  FULL_QUAD,
  type AppLanguage,
  type CropQuad,
  type DocumentCleanOptions,
  type FilterPreset,
  type ImageAdjustments,
  type PageEditState,
  type ReviewExportSettings,
  type ReviewScanItem,
  type ScannedPage,
} from '../../types/scanner';
import {
  computeEditedDimensions,
  detectDocumentEdges,
  estimateDataUrlBytes,
  generateEditedThumbnail,
  generateId,
  renderEditedPageToCanvas,
} from '../../utils/canvasEngine';
import { clamp, isFullQuad, orderQuadCorners } from '../../utils/geometry';
import {
  downloadBlobFile,
  sharePreparedFile,
} from '../../utils/exportEngine';
import {
  buildScanFilename,
  canShareImageFiles,
  downloadScanImage,
  downloadScansAsZip,
  formatLabelFromMime,
  renderScanToBlob,
} from '../../utils/imageExport';
import { fitContainRect, quadArea } from '../../utils/liveDetection';
import { formatBytes } from '../../utils/pdfUtils';
import { ConfirmSheet } from '../scanner/CameraSheets';
import { CropQuadOverlay } from '../scanner/CropQuadOverlay';
import { RectCropOverlay, quadFromRect } from './RectCropOverlay';
import { ReviewStage } from './ReviewStage';
import {
  AdjustSheet,
  AllImagesSheet,
  CleanSheet,
  CropOptionsSheet,
  ExportSheet,
  MoreSheet,
  ReviewFilterSheet,
  ReviewHelpSheet,
  RotateSheet,
  type ExportSuccessInfo,
} from './ReviewSheets';

export interface ReviewShot {
  dataUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  mime: string;
  bytes: number;
  initialQuad: CropQuad | null;
  initialDetected: boolean;
  filter: FilterPreset;
  auto: boolean;
}

interface ReviewScanScreenProps {
  t: TranslationDict;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  shot: ReviewShot;
  existingPages: ScannedPage[];
  onReturnToCamera: (pages: ScannedPage[]) => void;
  onOpenEditor: (pages: ScannedPage[]) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

interface ReviewItemState extends ReviewScanItem {
  past: PageEditState[];
  future: PageEditState[];
  /** True once edits differ from the untouched capture. */
  touched: boolean;
}

type ActiveSheet =
  | 'crop'
  | 'enhance'
  | 'clean'
  | 'adjust'
  | 'rotate'
  | 'filters'
  | 'export'
  | 'help'
  | 'more'
  | 'all'
  | null;

type CropShape = 'perspective' | 'rectangle';
type CropAspect = 'free' | 'original';

interface NormalizedRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const cloneQuad = (quad: CropQuad): CropQuad => quad.map((p) => ({ ...p })) as CropQuad;

const HISTORY_LIMIT = 50;

function normalizeEdits(raw?: Partial<PageEditState> | null): PageEditState {
  const base = raw ?? {};
  return {
    ...DEFAULT_EDIT_STATE,
    ...base,
    adjustments: { ...DEFAULT_ADJUSTMENTS, ...(base.adjustments ?? {}) },
    cropQuad: base.cropQuad ? cloneQuad(base.cropQuad) : cloneQuad(FULL_QUAD),
    cropApplied: Boolean(base.cropApplied),
    annotations: base.annotations ? [...base.annotations] : [],
    clean: { ...DEFAULT_CLEAN_OPTIONS, ...(base.clean ?? {}) },
  };
}

function guessMimeFromDataUrl(dataUrl: string): string {
  if (dataUrl.startsWith('data:image/png')) return 'image/png';
  if (dataUrl.startsWith('data:image/webp')) return 'image/webp';
  return 'image/jpeg';
}

function pageToReviewItem(page: ScannedPage): ReviewItemState {
  return {
    id: page.id,
    originalDataUrl: page.originalDataUrl,
    originalWidth: page.width,
    originalHeight: page.height,
    mime: page.sourceMime || guessMimeFromDataUrl(page.originalDataUrl),
    bytes: page.sourceBytes ?? estimateDataUrlBytes(page.originalDataUrl),
    thumbUrl: page.thumbnailDataUrl,
    edits: normalizeEdits(page.edits),
    createdAt: page.createdAt,
    past: [],
    future: [],
    touched: false,
  };
}

function shotToReviewItem(id: string, shot: ReviewShot): ReviewItemState {
  const quad = shot.initialQuad ? orderQuadCorners(shot.initialQuad) : cloneQuad(FULL_QUAD);
  const cropApplied = Boolean(shot.initialDetected && shot.initialQuad && !isFullQuad(quad));
  return {
    id,
    originalDataUrl: shot.dataUrl,
    originalWidth: shot.width,
    originalHeight: shot.height,
    mime: shot.mime,
    bytes: shot.bytes,
    thumbUrl: shot.thumbUrl,
    edits: normalizeEdits({
      filter: shot.filter,
      cropQuad: quad,
      cropApplied,
    }),
    createdAt: Date.now(),
    past: [],
    future: [],
    touched: false,
  };
}

/** Convert review items back to editor pages, refreshing thumbnails only when edited. */
async function toScannedPages(items: ReviewItemState[]): Promise<ScannedPage[]> {
  const pages: ScannedPage[] = [];
  for (const item of items) {
    let thumbnailDataUrl = item.thumbUrl;
    if (item.touched) {
      try {
        thumbnailDataUrl = await generateEditedThumbnail(item.originalDataUrl, item.edits);
      } catch {
        // Keep the capture thumbnail if regeneration fails.
      }
    }
    pages.push({
      id: item.id,
      originalDataUrl: item.originalDataUrl,
      thumbnailDataUrl,
      width: item.originalWidth,
      height: item.originalHeight,
      edits: item.edits,
      sourceMime: item.mime,
      sourceBytes: item.bytes,
      createdAt: item.createdAt,
    });
  }
  return pages;
}

/** Map a normalized quad between original orientation and rotated display space. */
function mapQuadForRotation(quad: CropQuad, rotation: number, toDisplay: boolean): CropQuad {
  const rot = ((rotation % 360) + 360) % 360;
  if (rot === 0) return cloneQuad(quad);
  return quad.map(({ x, y }) => {
    if (toDisplay) {
      if (rot === 90) return { x: 1 - y, y: x };
      if (rot === 180) return { x: 1 - x, y: 1 - y };
      return { x: y, y: 1 - x };
    }
    if (rot === 90) return { x: y, y: 1 - x };
    if (rot === 180) return { x: 1 - x, y: 1 - y };
    return { x: 1 - y, y: x };
  }) as CropQuad;
}

function boundingRectOfQuad(quad: CropQuad): NormalizedRect {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  return {
    x0: clamp(Math.min(...xs), 0, 1),
    y0: clamp(Math.min(...ys), 0, 1),
    x1: clamp(Math.max(...xs), 0, 1),
    y1: clamp(Math.max(...ys), 0, 1),
  };
}

function ToolButton({
  label,
  icon: Icon,
  onClick,
  disabled,
  primary,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-[62px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-[11px] font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50 ${
        primary
          ? 'w-[90px] border-blue-400 bg-blue-600 text-white hover:bg-blue-500'
          : 'w-[74px] border-white/10 bg-white/5 text-white/90 hover:bg-white/10'
      }`}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" />
      <span className="text-center leading-tight">{label}</span>
    </button>
  );
}

/**
 * Dedicated Review Scan workflow: inspect the real captured image, edit it
 * non-destructively (crop, rotate, enhance, clean, adjust, filters, undo/redo),
 * manage multiple scans, and export JPG/PNG/WebP directly — no PDF required.
 */
export function ReviewScanScreen({
  t,
  language,
  onChangeLanguage,
  shot,
  existingPages,
  onReturnToCamera,
  onOpenEditor,
  onNotify,
}: ReviewScanScreenProps) {
  const [shotId] = useState(() => generateId('scan'));
  const [items, setItems] = useState<ReviewItemState[]>(() => [
    ...existingPages.map(pageToReviewItem),
    shotToReviewItem(shotId, shot),
  ]);
  const [selectedId, setSelectedId] = useState(shotId);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [confirmRetake, setConfirmRetake] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [detectingEdges, setDetectingEdges] = useState(false);
  const [edgeNotice, setEdgeNotice] = useState<'detected' | 'multiple' | 'not-detected' | null>(null);

  // Crop editor state (works in the rotated display space).
  const [cropMode, setCropMode] = useState<{ shape: CropShape; aspect: CropAspect } | null>(null);
  const [cropDisplayUrl, setCropDisplayUrl] = useState<string | null>(null);
  const [cropDisplayDims, setCropDisplayDims] = useState({ width: 0, height: 0 });
  const [cropWorkingQuad, setCropWorkingQuad] = useState<CropQuad>(() => cloneQuad(FULL_QUAD));
  const [cropDetecting, setCropDetecting] = useState(false);
  const [cropError, setCropError] = useState<string | null>(null);
  const [cropAreaNode, cropAreaSize] = useElementSize<HTMLDivElement>();

  // Export state.
  const [exportSettings, setExportSettings] = useState<ReviewExportSettings>(() => ({
    ...DEFAULT_REVIEW_EXPORT_SETTINGS,
  }));
  const [exporting, setExporting] = useState<'single' | 'share' | 'zip' | null>(null);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<ExportSuccessInfo | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const shareSupported = useMemo(() => canShareImageFiles(), []);

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const lastCommitRef = useRef<{ id: string | null; key: string | null; at: number }>({
    id: null,
    key: null,
    at: 0,
  });
  const exportingRef = useRef(false);
  const syncingRef = useRef(false);
  const autoRefineRanRef = useRef(false);

  const selectedItem = items.find((item) => item.id === selectedId) ?? items[0];
  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item.id === (selectedItem?.id ?? selectedId)),
  );
  const editedDims = useMemo(
    () =>
      selectedItem
        ? computeEditedDimensions(
            selectedItem.originalWidth,
            selectedItem.originalHeight,
            selectedItem.edits,
          )
        : { width: 0, height: 0 },
    [selectedItem],
  );
  const megapixels = ((editedDims.width * editedDims.height) / 1_000_000).toFixed(1);
  const formatLabel = selectedItem ? formatLabelFromMime(selectedItem.mime) : 'JPEG';
  const busy = exporting !== null || syncing;

  const resetCoalesce = () => {
    lastCommitRef.current = { id: null, key: null, at: 0 };
  };

  /* ------------------------------- Edit history ------------------------------ */

  const commitEdits = useCallback(
    (id: string, updater: (prev: PageEditState) => PageEditState, coalesceKey?: string) => {
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const next = updater(item.edits);
          if (next === item.edits || JSON.stringify(next) === JSON.stringify(item.edits)) {
            return item;
          }
          const now = performance.now();
          const last = lastCommitRef.current;
          const coalesce =
            Boolean(coalesceKey) && last.id === id && last.key === coalesceKey && now - last.at < 800;
          lastCommitRef.current = { id, key: coalesceKey ?? null, at: now };
          if (coalesce) {
            return { ...item, touched: true, edits: next };
          }
          return {
            ...item,
            touched: true,
            edits: next,
            past: [...item.past.slice(-(HISTORY_LIMIT - 1)), item.edits],
            future: [],
          };
        }),
      );
    },
    [],
  );

  const undo = useCallback(() => {
    resetCoalesce();
    const id = selectedIdRef.current;
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id || item.past.length === 0) return item;
        const previous = item.past[item.past.length - 1];
        return {
          ...item,
          touched: true,
          edits: previous,
          past: item.past.slice(0, -1),
          future: [item.edits, ...item.future].slice(0, HISTORY_LIMIT),
        };
      }),
    );
  }, []);

  const redo = useCallback(() => {
    resetCoalesce();
    const id = selectedIdRef.current;
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id || item.future.length === 0) return item;
        const next = item.future[0];
        return {
          ...item,
          touched: true,
          edits: next,
          past: [...item.past.slice(-(HISTORY_LIMIT - 1)), item.edits],
          future: item.future.slice(1),
        };
      }),
    );
  }, []);

  /* ------------------------------- Navigation ------------------------------- */

  const handleReturnToCamera = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const pages = await toScannedPages(items);
      onReturnToCamera(pages);
    } catch {
      onReturnToCamera([]);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [items, onReturnToCamera]);

  const handleOpenEditor = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const pages = await toScannedPages(items);
      onOpenEditor(pages);
    } catch {
      onNotify('error', t.common.error);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [items, onNotify, onOpenEditor, t.common.error]);

  const handleRetake = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const remaining = items.filter((item) => item.id !== shotId);
      const pages = await toScannedPages(remaining);
      onReturnToCamera(pages);
    } catch {
      onReturnToCamera([]);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [items, onReturnToCamera, shotId]);

  const deleteItem = useCallback(
    (id: string) => {
      const index = items.findIndex((item) => item.id === id);
      if (index < 0) return;
      const remaining = items.filter((item) => item.id !== id);
      resetCoalesce();
      if (remaining.length === 0) {
        void (async () => {
          const pages = await toScannedPages([]);
          onReturnToCamera(pages);
        })();
        return;
      }
      setItems(remaining);
      if (selectedIdRef.current === id) {
        const fallback = remaining[Math.min(index, remaining.length - 1)];
        if (fallback) {
          selectedIdRef.current = fallback.id;
          setSelectedId(fallback.id);
        }
        setExportSuccess(null);
        setExportError(null);
      }
    },
    [items, onReturnToCamera],
  );

  const handleSelect = (id: string) => {
    resetCoalesce();
    selectedIdRef.current = id;
    setSelectedId(id);
    setActiveSheet(null);
    setExportSuccess(null);
    setExportError(null);
    setEdgeNotice(null);
  };

  /* --------------------------------- Crop ---------------------------------- */

  const beginCropMode = useCallback(
    async (shape: CropShape) => {
      const item = items.find((it) => it.id === selectedIdRef.current);
      if (!item) return;
      setCropError(null);
      const rot = ((item.edits.rotation % 360) + 360) % 360;
      let displayUrl: string | null = null;
      let dims = { width: item.originalWidth, height: item.originalHeight };
      if (rot !== 0) {
        try {
          const canvas = await renderEditedPageToCanvas(
            item.originalDataUrl,
            {
              ...DEFAULT_EDIT_STATE,
              adjustments: { ...DEFAULT_ADJUSTMENTS },
              annotations: [],
              rotation: rot,
              cropApplied: false,
            },
            { maxEdge: 1600, includeAnnotations: false, applyCrop: false },
          );
          dims = { width: canvas.width, height: canvas.height };
          displayUrl = canvas.toDataURL('image/jpeg', 0.92);
          canvas.width = 0;
          canvas.height = 0;
        } catch {
          displayUrl = null;
          dims = { width: item.originalWidth, height: item.originalHeight };
        }
      }
      setCropDisplayUrl(displayUrl);
      setCropDisplayDims(dims);
      setCropWorkingQuad(mapQuadForRotation(item.edits.cropQuad, rot, true));
      setCropMode({ shape, aspect: 'free' });
    },
    [items],
  );

  const beginCropModeRef = useRef(beginCropMode);
  beginCropModeRef.current = beginCropMode;

  // Refine edges on the full-resolution capture right after the review opens.
  useEffect(() => {
    if (autoRefineRanRef.current) return;
    autoRefineRanRef.current = true;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setDetectingEdges(true);
      try {
        const res = await detectDocumentEdges(shot.dataUrl);
        if (cancelled) return;
        if (res.detected) {
          const ordered = orderQuadCorners(res.quad);
          setEdgeNotice(res.status === 'multiple' ? 'multiple' : 'detected');
          if (!isFullQuad(ordered)) {
            setItems((prev) =>
              prev.map((item) => {
                if (item.id !== shotId) return item;
                if (item.touched || item.past.length > 0) return item;
                return {
                  ...item,
                  touched: true,
                  edits: {
                    ...item.edits,
                    cropQuad: cloneQuad(ordered),
                    cropApplied: true,
                  },
                };
              }),
            );
          }
        } else if (shot.initialDetected && shot.initialQuad) {
          setEdgeNotice('detected');
        } else {
          setEdgeNotice('not-detected');
          if (selectedIdRef.current === shotId) {
            void beginCropModeRef.current('perspective');
          }
        }
      } catch {
        if (!cancelled) setEdgeNotice('not-detected');
      } finally {
        if (!cancelled) setDetectingEdges(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // Runs once for the freshly captured shot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shotId, shot.dataUrl]);

  const handleAutoCrop = async () => {
    const item = items.find((it) => it.id === selectedId);
    if (!item || detectingEdges) return;
    setDetectingEdges(true);
    setEdgeNotice(null);
    try {
      const res = await detectDocumentEdges(item.originalDataUrl);
      const ordered = orderQuadCorners(res.quad);
      if (res.detected && !isFullQuad(ordered)) {
        commitEdits(selectedId, (prev) => ({
          ...prev,
          cropQuad: cloneQuad(ordered),
          cropApplied: true,
        }));
        setEdgeNotice(res.status === 'multiple' ? 'multiple' : 'detected');
        onNotify(
          res.status === 'multiple' ? 'warning' : 'success',
          res.status === 'multiple'
            ? t.scanner.review.crop.multipleFound
            : t.scanner.review.crop.autoCropped,
        );
      } else {
        setEdgeNotice('not-detected');
        onNotify('warning', t.scanner.review.crop.autoFailed);
        void beginCropMode('perspective');
      }
    } catch {
      setEdgeNotice('not-detected');
      onNotify('warning', t.scanner.review.crop.autoFailed);
    } finally {
      setDetectingEdges(false);
    }
  };

  const handleCropFullImage = () => {
    setActiveSheet(null);
    commitEdits(selectedIdRef.current, (prev) => ({
      ...prev,
      cropQuad: cloneQuad(FULL_QUAD),
      cropApplied: false,
    }));
  };

  const handleCropShape = (shape: CropShape) => {
    if (!cropMode) return;
    let nextQuad = cropWorkingQuad;
    if (shape === 'rectangle') {
      nextQuad = quadFromRect(boundingRectOfQuad(nextQuad));
    }
    setCropError(null);
    setCropWorkingQuad(nextQuad);
    setCropMode({ ...cropMode, shape });
  };

  const handleCropAspect = (aspect: CropAspect) => {
    if (!cropMode) return;
    let nextQuad = cropWorkingQuad;
    if (aspect === 'original') {
      const rect = boundingRectOfQuad(nextQuad);
      const cx = (rect.x0 + rect.x1) / 2;
      const cy = (rect.y0 + rect.y1) / 2;
      const curW = rect.x1 - rect.x0;
      const curH = rect.y1 - rect.y0;
      // Original aspect ratio equals equal normalized width/height in display space.
      let w = Math.min(curW, curH);
      let h = w;
      if (w < 0.05) {
        w = 1;
        h = 1;
      }
      const x0 = clamp(cx - w / 2, 0, 1 - w);
      const y0 = clamp(cy - h / 2, 0, 1 - h);
      nextQuad = quadFromRect({ x0, y0, x1: x0 + w, y1: y0 + h });
    }
    setCropError(null);
    setCropWorkingQuad(nextQuad);
    setCropMode({ ...cropMode, aspect });
  };

  const handleDetectInCrop = async () => {
    if (cropDetecting || !selectedItem) return;
    setCropDetecting(true);
    setCropError(null);
    try {
      const res = await detectDocumentEdges(cropDisplayUrl ?? selectedItem.originalDataUrl);
      const ordered = orderQuadCorners(res.quad);
      if (res.detected && !isFullQuad(ordered)) {
        setCropWorkingQuad(ordered);
        setEdgeNotice(res.status === 'multiple' ? 'multiple' : 'detected');
      } else {
        setEdgeNotice('not-detected');
        setCropError(t.scanner.review.crop.autoFailed);
      }
    } catch {
      setCropError(t.scanner.review.crop.autoFailed);
    } finally {
      setCropDetecting(false);
    }
  };

  const cancelCropMode = () => {
    setCropMode(null);
    setCropError(null);
  };

  const applyCropMode = () => {
    if (!selectedItem) return;
    const ordered = orderQuadCorners(cropWorkingQuad);
    if (quadArea(ordered) < 0.02) {
      setCropError(t.scanner.review.crop.tooSmall);
      return;
    }
    const rot = ((selectedItem.edits.rotation % 360) + 360) % 360;
    const mappedBack = orderQuadCorners(mapQuadForRotation(ordered, rot, false));
    const apply = !isFullQuad(mappedBack);
    commitEdits(selectedId, (prev) => ({
      ...prev,
      cropQuad: cloneQuad(mappedBack),
      cropApplied: apply,
    }));
    setCropMode(null);
    setCropError(null);
  };

  const cropBox = useMemo(
    () =>
      fitContainRect(
        cropDisplayDims.width,
        cropDisplayDims.height,
        Math.max(0, cropAreaSize.width - 24),
        Math.max(0, cropAreaSize.height - 24),
      ),
    [cropDisplayDims.width, cropDisplayDims.height, cropAreaSize.width, cropAreaSize.height],
  );

  /* ------------------------------- Edit actions ----------------------------- */

  const handleSelectFilter = (preset: FilterPreset) => {
    commitEdits(selectedIdRef.current, (prev) => ({ ...prev, filter: preset }), 'filter');
  };

  const handleCleanChange = (next: DocumentCleanOptions) => {
    commitEdits(selectedIdRef.current, (prev) => ({ ...prev, clean: { ...next } }), 'clean');
  };

  const handleAdjustChange = (key: keyof ImageAdjustments, value: number) => {
    commitEdits(
      selectedIdRef.current,
      (prev) => ({ ...prev, adjustments: { ...prev.adjustments, [key]: value } }),
      `adj:${String(key)}`,
    );
  };

  const handleAdjustReset = () => {
    commitEdits(selectedIdRef.current, (prev) => ({
      ...prev,
      adjustments: { ...DEFAULT_ADJUSTMENTS },
    }));
  };

  const handleRotateBy = (delta: -90 | 90) => {
    commitEdits(selectedIdRef.current, (prev) => ({
      ...prev,
      rotation: (((prev.rotation + delta) % 360) + 360) % 360,
    }));
  };

  const handleSetRotation = (value: number) => {
    commitEdits(selectedIdRef.current, (prev) => ({
      ...prev,
      rotation: ((value % 360) + 360) % 360,
    }));
  };

  /* -------------------------------- Export --------------------------------- */

  const handleSaveSingle = async () => {
    if (!selectedItem || exportingRef.current) return;
    exportingRef.current = true;
    setExportError(null);
    setExportSuccess(null);
    setExporting('single');
    try {
      // Yield so the busy indicator paints before the heavy render.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
      const res = await downloadScanImage(
        selectedItem,
        selectedItem.edits,
        exportSettings,
        selectedIndex,
      );
      setExportSuccess({
        title: t.scanner.save.savedTitle,
        note: t.scanner.save.savedNote,
        detail: `${res.fileName} · ${res.width} × ${res.height} px · ${formatBytes(res.bytes)}`,
      });
      onNotify('success', `${t.scanner.save.savedTitle}: ${res.fileName}`);
    } catch {
      setExportError(t.scanner.save.saveFailed);
      onNotify('error', t.scanner.save.saveFailed);
    } finally {
      exportingRef.current = false;
      setExporting(null);
    }
  };

  // Pre-prepare the shareable File whenever the Export sheet is open so tapping
  // Share invokes navigator.share() synchronously inside the user gesture (critical on iOS Safari/Chrome).
  const preparedShareRef = useRef<{ file: File; key: string; bytes: number; width: number; height: number } | null>(null);
  const selectedShareKey = selectedItem
    ? `${selectedItem.id}:${selectedItem.edits.rotation}:${selectedItem.edits.filter}:${exportSettings.format}:${exportSettings.quality}:${exportSettings.resolution}`
    : '';

  useEffect(() => {
    if (activeSheet !== 'export' || !selectedItem) {
      preparedShareRef.current = null;
      return;
    }
    let cancelled = false;
    const key = selectedShareKey;
    const timer = window.setTimeout(() => {
      renderScanToBlob(
        {
          originalDataUrl: selectedItem.originalDataUrl,
          originalWidth: selectedItem.originalWidth,
          originalHeight: selectedItem.originalHeight,
        },
        selectedItem.edits,
        exportSettings,
      )
        .then((rendered) => {
          if (cancelled) return;
          const fileName = buildScanFilename(selectedIndex, rendered.ext);
          const file = new File([rendered.blob], fileName, {
            type: rendered.blob.type || exportSettings.format,
          });
          preparedShareRef.current = {
            file,
            key,
            bytes: rendered.bytes,
            width: rendered.width,
            height: rendered.height,
          };
        })
        .catch(() => {
          if (!cancelled) preparedShareRef.current = null;
        });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeSheet, selectedItem, selectedShareKey, selectedIndex, exportSettings]);

  const handleShareSingle = async () => {
    if (!selectedItem || exportingRef.current) return;
    exportingRef.current = true;
    setExportError(null);
    setExportSuccess(null);
    setExporting('share');
    try {
      const prepared = preparedShareRef.current;
      if (prepared && prepared.key === selectedShareKey) {
        const result = await sharePreparedFile(prepared.file, prepared.file.name);
        if (result === 'unsupported') {
          downloadBlobFile(prepared.file, prepared.file.name);
          setExportSuccess({
            title: t.scanner.save.savedTitle,
            note: t.scanner.save.savedNote,
            detail: `${prepared.file.name} · ${prepared.width} × ${prepared.height} px · ${formatBytes(prepared.bytes)}`,
          });
          onNotify('success', `${t.scanner.save.savedTitle}: ${prepared.file.name}`);
        } else if (result === 'shared') {
          setExportSuccess({ title: t.scanner.save.shareImage, note: t.scanner.save.savedNote });
          onNotify('success', t.scanner.save.shareImage);
        }
        return;
      }

      // If user tapped Share before background prep finished, prepare immediately (no setTimeout!)
      const rendered = await renderScanToBlob(
        {
          originalDataUrl: selectedItem.originalDataUrl,
          originalWidth: selectedItem.originalWidth,
          originalHeight: selectedItem.originalHeight,
        },
        selectedItem.edits,
        exportSettings,
      );
      const fileName = buildScanFilename(selectedIndex, rendered.ext);
      const file = new File([rendered.blob], fileName, {
        type: rendered.blob.type || exportSettings.format,
      });
      const result = await sharePreparedFile(file, fileName);
      if (result === 'unsupported') {
        downloadBlobFile(rendered.blob, fileName);
        setExportSuccess({
          title: t.scanner.save.savedTitle,
          note: t.scanner.save.savedNote,
          detail: `${fileName} · ${rendered.width} × ${rendered.height} px · ${formatBytes(rendered.bytes)}`,
        });
        onNotify('success', `${t.scanner.save.savedTitle}: ${fileName}`);
      } else if (result === 'shared') {
        setExportSuccess({ title: t.scanner.save.shareImage, note: t.scanner.save.savedNote });
        onNotify('success', t.scanner.save.shareImage);
      }
    } catch {
      setExportError(t.scanner.save.saveFailed);
      onNotify('error', t.scanner.save.saveFailed);
    } finally {
      exportingRef.current = false;
      setExporting(null);
    }
  };

  const handleDownloadAll = useCallback(async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExportError(null);
    setExportSuccess(null);
    setExporting('zip');
    setProgressText(t.scanner.save.zipping);
    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
      const entries = items.map((item, index) => ({
        item: {
          originalDataUrl: item.originalDataUrl,
          originalWidth: item.originalWidth,
          originalHeight: item.originalHeight,
        },
        edits: item.edits,
        index,
      }));
      const result = await downloadScansAsZip(entries, exportSettings, {
        onProgress: (done, total) =>
          setProgressText(`${t.scanner.save.zipping} ${done}/${total}`),
      });
      setExportSuccess({
        title: t.scanner.save.zipSuccess,
        note: result.fileName,
        detail: `${result.count} × ${formatLabelFromMime(exportSettings.format)}`,
      });
      onNotify('success', t.scanner.save.zipSuccess);
    } catch {
      setExportError(t.scanner.save.zipFailed);
      onNotify('error', t.scanner.save.zipFailed);
    } finally {
      exportingRef.current = false;
      setExporting(null);
      setProgressText(null);
    }
  }, [exportSettings, items, onNotify, t]);

  const startBulkDownload = () => {
    setActiveSheet('export');
    void handleDownloadAll();
  };

  const handleDownloadOne = async (id: string) => {
    if (exportingRef.current) return;
    const index = items.findIndex((item) => item.id === id);
    const item = items[index];
    if (!item) return;
    exportingRef.current = true;
    setExportError(null);
    setExporting('single');
    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
      const res = await downloadScanImage(item, item.edits, exportSettings, index);
      onNotify('success', `${t.scanner.save.savedTitle}: ${res.fileName}`);
    } catch {
      onNotify('error', t.scanner.save.saveFailed);
    } finally {
      exportingRef.current = false;
      setExporting(null);
    }
  };

  const closeExportSheet = () => {
    setActiveSheet(null);
    setExportSuccess(null);
    setExportError(null);
    setProgressText(null);
  };

  const selectedClean = selectedItem?.edits.clean ?? DEFAULT_CLEAN_OPTIONS;
  const showNotice = detectingEdges || edgeNotice === 'not-detected' || edgeNotice === 'multiple';
  const sheetItems = items.map((item, index) => ({
    id: item.id,
    thumbUrl: item.thumbUrl,
    number: index + 1,
  }));

  return (
    <div
      className="cj-cam-root cj-review-root absolute inset-0 z-50 flex flex-col bg-slate-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={t.scanner.review.title}
    >
      {/* Top navigation */}
      <header className="cj-review-header flex shrink-0 items-center justify-between gap-2 px-3 pb-2 pt-[calc(env(safe-area-inset-top,0px)+10px)] sm:px-5">
        <button
          type="button"
          onClick={() => void handleReturnToCamera()}
          disabled={syncing}
          aria-label={t.scanner.review.backToCamera}
          title={t.scanner.review.backToCamera}
          className="cj-cam-btn disabled:opacity-50"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 text-center">
          <h2 className="truncate text-sm font-semibold sm:text-base">
            {t.scanner.review.title}
          </h2>
          <p className="truncate text-[11px] text-slate-400">
            {t.scanner.review.imageLabel} {selectedIndex + 1} / {items.length}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveSheet('more')}
            disabled={syncing}
            aria-label={t.scanner.review.more}
            title={t.scanner.review.more}
            className="cj-cam-btn disabled:opacity-50"
          >
            <EllipsisVertical className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveSheet('help')}
            aria-label={t.scanner.review.help}
            title={t.scanner.review.help}
            className="cj-cam-btn"
          >
            <CircleHelp className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Edge detection feedback */}
      {showNotice && !cropMode && (
        <div
          className="cj-review-feedback flex shrink-0 flex-col items-center gap-2 px-3 pb-2 sm:px-5"
          role="status"
        >
          {detectingEdges && (
            <div className="flex items-center gap-2 rounded-full border border-blue-400/40 bg-blue-500/15 px-3 py-1.5 text-xs text-blue-100">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t.scanner.review.crop.detecting}</span>
            </div>
          )}
          {!detectingEdges && edgeNotice === 'not-detected' && (
            <div className="flex w-full max-w-xl items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-50">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="leading-relaxed">{t.scanner.review.crop.autoFailed}</span>
            </div>
          )}
          {!detectingEdges && edgeNotice === 'multiple' && (
            <div className="flex w-full max-w-xl items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-50">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="leading-relaxed">{t.scanner.review.crop.multipleFound}</span>
            </div>
          )}
        </div>
      )}

      {/* Main workspace */}
      {cropMode && selectedItem ? (
        <>
          <div ref={cropAreaNode} className="cj-review-stage relative min-h-0 flex-1">
            {cropBox.width > 0 && cropBox.height > 0 && (
              <div className="absolute inset-0 flex items-center justify-center p-3">
                <div
                  className="relative"
                  style={{ width: cropBox.width, height: cropBox.height }}
                >
                  <img
                    src={cropDisplayUrl ?? selectedItem.originalDataUrl}
                    alt={t.scanner.review.crop.title}
                    draggable={false}
                    className="pointer-events-none absolute inset-0 h-full w-full select-none"
                  />
                  {cropMode.shape === 'perspective' ? (
                    <CropQuadOverlay
                      t={t}
                      quad={cropWorkingQuad}
                      onChange={(quad) => {
                        setCropError(null);
                        setCropWorkingQuad(quad);
                      }}
                      frameWidth={cropDisplayDims.width}
                      frameHeight={cropDisplayDims.height}
                    />
                  ) : (
                    <RectCropOverlay
                      t={t}
                      quad={cropWorkingQuad}
                      onChange={(quad) => {
                        setCropError(null);
                        setCropWorkingQuad(quad);
                      }}
                      frameWidth={cropDisplayDims.width}
                      frameHeight={cropDisplayDims.height}
                      aspectRatio={
                        cropMode.aspect === 'original'
                          ? cropDisplayDims.width / Math.max(1, cropDisplayDims.height)
                          : null
                      }
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="cj-review-footer shrink-0 border-t border-white/10 bg-slate-900/95 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] pt-3 backdrop-blur sm:px-5">
            <div className="mx-auto w-full max-w-xl space-y-2">
              {cropError ? (
                <p
                  role="alert"
                  className="text-center text-xs font-medium leading-relaxed text-amber-300"
                >
                  {cropError}
                </p>
              ) : (
                <p className="text-center text-xs leading-relaxed text-slate-300">
                  {t.scanner.review.crop.hint}
                </p>
              )}

              <div className="space-y-2">
                <div
                  className="inline-flex w-full rounded-xl bg-white/5 p-1"
                  role="group"
                  aria-label={t.scanner.review.crop.title}
                >
                  <button
                    type="button"
                    aria-pressed={cropMode.shape === 'perspective'}
                    onClick={() => handleCropShape('perspective')}
                    className={`min-h-10 flex-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                      cropMode.shape === 'perspective'
                        ? 'bg-blue-500 text-white shadow'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {t.scanner.review.crop.perspective}
                  </button>
                  <button
                    type="button"
                    aria-pressed={cropMode.shape === 'rectangle'}
                    onClick={() => handleCropShape('rectangle')}
                    className={`min-h-10 flex-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                      cropMode.shape === 'rectangle'
                        ? 'bg-blue-500 text-white shadow'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {t.scanner.review.crop.rectangle}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDetectInCrop()}
                    disabled={cropDetecting}
                    className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-50"
                  >
                    {cropDetecting ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4 shrink-0" />
                    )}
                    <span className="text-center leading-tight">
                      {t.scanner.review.crop.detectEdges}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCropError(null);
                      setCropWorkingQuad(cloneQuad(FULL_QUAD));
                    }}
                    className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/10"
                  >
                    <Crop className="h-4 w-4 shrink-0" />
                    <span className="text-center leading-tight">
                      {t.scanner.review.crop.fullImage}
                    </span>
                  </button>
                </div>
              </div>

              {cropMode.shape === 'rectangle' && (
                <div
                  className="mx-auto inline-flex w-full rounded-xl bg-white/5 p-1 sm:w-auto"
                  role="group"
                  aria-label={t.scanner.review.crop.title}
                >
                  <button
                    type="button"
                    aria-pressed={cropMode.aspect === 'free'}
                    onClick={() => handleCropAspect('free')}
                    className={`min-h-10 flex-1 rounded-lg px-3 text-xs font-medium transition-colors sm:flex-none ${
                      cropMode.aspect === 'free'
                        ? 'bg-blue-500 text-white shadow'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {t.scanner.review.crop.free}
                  </button>
                  <button
                    type="button"
                    aria-pressed={cropMode.aspect === 'original'}
                    onClick={() => handleCropAspect('original')}
                    className={`min-h-10 flex-1 rounded-lg px-3 text-xs font-medium transition-colors sm:flex-none ${
                      cropMode.aspect === 'original'
                        ? 'bg-blue-500 text-white shadow'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {t.scanner.review.crop.originalAspect}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={cancelCropMode}
                  className="min-h-12 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  onClick={applyCropMode}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
                >
                  <Check className="h-4 w-4" />
                  <span>{t.scanner.review.crop.apply}</span>
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Live rendered preview of the actual capture with zoom/compare/fullscreen */}
          {selectedItem && (
            <ReviewStage
              t={t}
              itemId={selectedItem.id}
              originalDataUrl={selectedItem.originalDataUrl}
              edits={selectedItem.edits}
              canUndo={selectedItem.past.length > 0}
              canRedo={selectedItem.future.length > 0}
              onUndo={undo}
              onRedo={redo}
            />
          )}

          {/* Image information */}
          <div
            className="flex shrink-0 flex-wrap items-center justify-start gap-x-2 gap-y-1 border-t border-white/5 bg-slate-950/95 px-3 py-2 text-[11px] text-slate-300 sm:justify-center"
            aria-label={t.scanner.review.imageInfo}
          >
            <span
              className="rounded-md bg-white/5 px-2 py-1 font-mono tabular-nums text-white"
              title={t.scanner.review.dimensions}
            >
              <span className="sr-only">{t.scanner.review.dimensions}: </span>
              {editedDims.width} × {editedDims.height} px
            </span>
            <span className="rounded-md bg-white/5 px-2 py-1 font-mono tabular-nums text-white" title={t.scanner.review.resolution}>
              <span className="sr-only">{t.scanner.review.resolution}: </span>
              {megapixels} {t.scanner.review.megapixels}
            </span>
            <span className="rounded-md bg-white/5 px-2 py-1 font-medium text-white" title={t.scanner.review.format}>
              <span className="sr-only">{t.scanner.review.format}: </span>
              {formatLabel}
            </span>
            <span
              className="rounded-md bg-white/5 px-2 py-1 font-mono tabular-nums text-white"
              title={t.scanner.review.fileSize}
            >
              <span className="sr-only">{t.scanner.review.fileSize}: </span>
              {selectedItem ? formatBytes(selectedItem.bytes) : '—'}
            </span>
          </div>

          {/* Multi-image strip */}
          <div className="cj-scroll flex shrink-0 items-center gap-2 overflow-x-auto border-t border-white/5 bg-slate-950 px-3 py-2">
            {items.map((item, index) => {
              const active = item.id === selectedItem?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  aria-pressed={active}
                  aria-label={`${t.scanner.review.imageLabel} ${index + 1}`}
                  className={`relative h-14 w-11 shrink-0 overflow-hidden rounded-lg border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    active ? 'border-blue-400' : 'border-white/10 hover:border-white/30'
                  }`}
                >
                  <img
                    src={item.thumbUrl}
                    alt=""
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                  <span className="absolute bottom-0 right-0 bg-slate-950/85 px-1 font-mono text-[9px] tabular-nums text-white">
                    {index + 1}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => void handleReturnToCamera()}
              disabled={syncing}
              aria-label={t.scanner.review.addAnotherScan}
              title={t.scanner.review.addAnotherScan}
              className="flex h-14 w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed border-blue-400/60 bg-blue-500/10 text-blue-200 transition-colors hover:bg-blue-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span className="text-[9px] font-semibold leading-none">
                {t.scanner.review.imageLabel}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSheet('all')}
              aria-label={t.scanner.review.previewAll}
              title={t.scanner.review.previewAll}
              className="flex h-14 w-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              <Grid2x2 className="h-4 w-4" />
            </button>
          </div>

          {/* Bottom toolbar */}
          <div className="cj-review-footer shrink-0 border-t border-white/10 bg-slate-900/95 px-2 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pt-2 backdrop-blur sm:px-4">
            <div className="mx-auto flex w-full max-w-3xl items-stretch gap-2">
              <div className="cj-scroll flex min-w-0 flex-1 items-stretch gap-1.5 overflow-x-auto pb-0.5">
                <ToolButton
                  label={t.scanner.review.tools.crop}
                  icon={Crop}
                  onClick={() => setActiveSheet('crop')}
                />
                <ToolButton
                  label={t.scanner.review.tools.rotate}
                  icon={RotateCw}
                  onClick={() => setActiveSheet('rotate')}
                />
                <ToolButton
                  label={t.scanner.review.tools.enhance}
                  icon={Sparkles}
                  onClick={() => setActiveSheet('enhance')}
                />
                <ToolButton
                  label={t.scanner.review.tools.clean}
                  icon={Eraser}
                  onClick={() => setActiveSheet('clean')}
                />
                <ToolButton
                  label={t.scanner.review.tools.adjust}
                  icon={SlidersHorizontal}
                  onClick={() => setActiveSheet('adjust')}
                />
                <ToolButton
                  label={t.scanner.review.tools.filters}
                  icon={Palette}
                  onClick={() => setActiveSheet('filters')}
                />
                <ToolButton
                  label={t.scanner.review.tools.retake}
                  icon={RotateCcw}
                  onClick={() => setConfirmRetake(true)}
                  disabled={syncing}
                />
              </div>
              <ToolButton
                label={t.scanner.review.tools.save}
                icon={Download}
                onClick={() => {
                  setExportSuccess(null);
                  setExportError(null);
                  setActiveSheet('export');
                }}
                disabled={syncing}
                primary
              />
            </div>
          </div>
        </>
      )}

      {/* Sheets */}
      {activeSheet === 'help' && (
        <ReviewHelpSheet
          t={t}
          language={language}
          onChangeLanguage={onChangeLanguage}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'crop' && selectedItem && (
        <CropOptionsSheet
          t={t}
          detecting={detectingEdges}
          onAutoCrop={() => {
            setActiveSheet(null);
            void handleAutoCrop();
          }}
          onManualCrop={() => {
            setActiveSheet(null);
            void beginCropMode('perspective');
          }}
          onRectangleCrop={() => {
            setActiveSheet(null);
            void beginCropMode('rectangle');
          }}
          onFullImage={handleCropFullImage}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'enhance' && selectedItem && (
        <ReviewFilterSheet
          t={t}
          kind="enhance"
          sourceDataUrl={selectedItem.originalDataUrl}
          cropQuad={selectedItem.edits.cropQuad}
          rotation={selectedItem.edits.rotation}
          cropApplied={selectedItem.edits.cropApplied}
          selected={selectedItem.edits.filter}
          onSelect={handleSelectFilter}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'filters' && selectedItem && (
        <ReviewFilterSheet
          t={t}
          kind="filters"
          sourceDataUrl={selectedItem.originalDataUrl}
          cropQuad={selectedItem.edits.cropQuad}
          rotation={selectedItem.edits.rotation}
          cropApplied={selectedItem.edits.cropApplied}
          selected={selectedItem.edits.filter}
          onSelect={handleSelectFilter}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'clean' && selectedItem && (
        <CleanSheet
          t={t}
          clean={selectedClean}
          onChange={handleCleanChange}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'adjust' && selectedItem && (
        <AdjustSheet
          t={t}
          adjustments={selectedItem.edits.adjustments}
          onChange={handleAdjustChange}
          onReset={handleAdjustReset}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'rotate' && selectedItem && (
        <RotateSheet
          t={t}
          rotation={selectedItem.edits.rotation}
          onRotate={handleRotateBy}
          onSetRotation={handleSetRotation}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'export' && selectedItem && (
        <ExportSheet
          t={t}
          item={selectedItem}
          edits={selectedItem.edits}
          settings={exportSettings}
          onChangeSettings={(next) => {
            setExportSettings(next);
            setExportSuccess(null);
            setExportError(null);
          }}
          totalImages={items.length}
          busy={exporting !== null}
          progressText={progressText}
          success={exportSuccess}
          error={exportError}
          shareSupported={shareSupported}
          onSave={() => void handleSaveSingle()}
          onShare={() => void handleShareSingle()}
          onDownloadAll={() => void handleDownloadAll()}
          onClose={closeExportSheet}
        />
      )}
      {activeSheet === 'more' && (
        <MoreSheet
          t={t}
          canEditInEditor
          onAddAnotherScan={() => {
            setActiveSheet(null);
            void handleReturnToCamera();
          }}
          onPreviewAll={() => setActiveSheet('all')}
          onDownloadAll={startBulkDownload}
          onOpenEditor={() => {
            setActiveSheet(null);
            void handleOpenEditor();
          }}
          onDiscardCurrent={() => {
            setActiveSheet(null);
            deleteItem(selectedIdRef.current);
          }}
          onClose={() => setActiveSheet(null)}
        />
      )}
      {activeSheet === 'all' && (
        <AllImagesSheet
          t={t}
          items={sheetItems}
          selectedId={selectedItem?.id ?? ''}
          busy={busy}
          onSelect={handleSelect}
          onDelete={deleteItem}
          onDownload={(id) => void handleDownloadOne(id)}
          onAddAnotherScan={() => {
            setActiveSheet(null);
            void handleReturnToCamera();
          }}
          onDownloadAll={startBulkDownload}
          onOpenEditor={() => {
            setActiveSheet(null);
            void handleOpenEditor();
          }}
          onClose={() => setActiveSheet(null)}
        />
      )}

      {confirmRetake && (
        <ConfirmSheet
          title={t.scanner.review.retakeConfirmTitle}
          message={t.scanner.review.retakeConfirmMessage}
          confirmLabel={t.scanner.review.tools.retake}
          cancelLabel={t.common.cancel}
          onConfirm={() => {
            setConfirmRetake(false);
            void handleRetake();
          }}
          onCancel={() => setConfirmRetake(false)}
        />
      )}
    </div>
  );
}
