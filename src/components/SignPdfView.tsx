import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Droplets,
  Eraser,
  FilePlus2,
  Hash,
  Loader2,
  Maximize,
  Minimize,
  PenTool,
  Redo2,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { PdfSignItemType, PdfSignOverlayItem, SavedSignature } from '../types/scanner';
import { generateId } from '../utils/canvasEngine';
import {
  DEFAULT_PAGE_NUMBER_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  type PdfPageNumberConfig,
  type PdfWatermarkConfig,
  resolvePageNumberLabel,
  resolveWatermarkTargetPages,
} from '../utils/pageNumberUtils';
import { applyPdfSignOverlays, renderPdfToImages } from '../utils/pdfEngine';
import { sanitizeFilename } from '../utils/pdfUtils';
import { processSignatureDataUrl } from '../utils/signatureUtils';
import { MAX_PDF_FILE_MB, PDF_ACCEPT, validatePdfFiles } from '../utils/uploadValidation';
import { formatTranslation } from '../i18n/translations';
import { ExportDialog, type ExportDialogSource } from './common/ExportDialog';
import { FileDropzone } from './common/FileDropzone';
import { SignatureModal } from './SignatureModal';
import { PageNumberPanel } from './sign/PageNumberPanel';
import { WatermarkPanel } from './sign/WatermarkPanel';

interface SignPdfViewProps {
  t: TranslationDict;
  initialTab?: ToolTab;
  signatures: SavedSignature[];
  onSaveSignature: (sig: SavedSignature) => Promise<void>;
  onDeleteSignature: (id: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
  /** Optional embedded layout when opened inside PDF Tools -> Edit, Rotate, Watermark & Sign PDF */
  embedded?: boolean;
}

type ToolTab = 'sign' | 'watermark' | 'numbers';
type ZoomMode = 'custom' | 'fit-page' | 'fit-width';

const MARK_COLORS = ['#0f172a', '#1d4ed8', '#b91c1c', '#047857', '#4338ca'];
const PDF_RENDER_SCALE = 1.5; // matches renderPdfToImages below -> true pt = px / 1.5

export function SignPdfView({
  t,
  initialTab,
  signatures,
  onSaveSignature,
  onDeleteSignature,
  onNotify,
  embedded = false,
}: SignPdfViewProps) {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [renderedPages, setRenderedPages] = useState<
    Array<{ pageNumber: number; dataUrl: string; width: number; height: number }>
  >([]);
  const [pageRotations, setPageRotations] = useState<Record<number, number>>({});
  const [activePageNum, setActivePageNum] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [changePdfOpen, setChangePdfOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportSource, setExportSource] = useState<ExportDialogSource | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  // Zoom & Fullscreen state (independent of overlay/watermark/page-number physical sizes)
  const [zoom, setZoom] = useState(1);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-page');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewportSize, setViewportSize] = useState({ w: 800, h: 700 });
  const [frameSize, setFrameSize] = useState({ w: 612, h: 792 });

  // Active tool tab & mobile collapsible sheet
  const [toolTab, setToolTab] = useState<ToolTab>(initialTab ?? 'sign');

  useEffect(() => {
    if (initialTab) setToolTab(initialTab);
  }, [initialTab]);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  // Signing overlays
  const [overlays, setOverlays] = useState<PdfSignOverlayItem[]>([]);
  const [undoStack, setUndoStack] = useState<PdfSignOverlayItem[][]>([]);
  const [redoStack, setRedoStack] = useState<PdfSignOverlayItem[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [activeColor, setActiveColor] = useState('#0f172a');

  // Watermark & Page Numbering configs (confirmed default: startPdfPage=3, startDisplayNumber=1)
  const [watermark, setWatermark] = useState<PdfWatermarkConfig>({ ...DEFAULT_WATERMARK_CONFIG });
  const [pageNumbers, setPageNumbers] = useState<PdfPageNumberConfig>({
    ...DEFAULT_PAGE_NUMBER_CONFIG,
  });

  const rootRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const pageFrameRef = useRef<HTMLDivElement>(null);

  const [isPanning, setIsPanning] = useState(false);
  const panStateRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const dragStateRef = useRef<{
    mode: 'move' | 'resize' | 'watermark';
    id?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const currentPageImg = renderedPages[activePageNum - 1] ?? null;
  const pageOverlays = overlays.filter((o) => o.pageNumber === activePageNum);
  const selectedItem = overlays.find((o) => o.id === selectedId) ?? null;

  // Logical PDF dimensions in points (72 dpi).
  // Actual Size (100% zoom) renders at 96/72 CSS px per PDF pt.
  const pdfPtW = currentPageImg ? currentPageImg.width / PDF_RENDER_SCALE : 612;
  const pdfPtH = currentPageImg ? currentPageImg.height / PDF_RENDER_SCALE : 792;
  const naturalCssW = Math.max(240, Math.round(pdfPtW * (96 / 72)));
  const naturalCssH = Math.max(320, Math.round(pdfPtH * (96 / 72)));

  // Keep pageInput synced when page changes
  useEffect(() => {
    setPageInput(String(activePageNum));
  }, [activePageNum]);

  // Measure scroll viewport for exact Fit Page / Fit Width calculations
  useEffect(() => {
    const el = scrollAreaRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: rect.width, h: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [pdfFile]);

  // Measure rendered page frame so font sizes / margins stay strictly proportional to PDF pts
  useEffect(() => {
    const el = pageFrameRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setFrameSize({ w: rect.width, h: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [currentPageImg, zoom]);

  const computeZoomForMode = useCallback(
    (mode: ZoomMode) => {
      const padX = viewportSize.w < 500 ? 20 : 48;
      const padY = viewportSize.h < 500 ? 20 : 48;
      const availW = Math.max(180, viewportSize.w - padX);
      const availH = Math.max(180, viewportSize.h - padY);
      if (mode === 'fit-width') {
        return Math.max(0.25, Math.min(3, availW / naturalCssW));
      }
      if (mode === 'fit-page') {
        return Math.max(0.25, Math.min(3, Math.min(availW / naturalCssW, availH / naturalCssH)));
      }
      return zoom;
    },
    [viewportSize.w, viewportSize.h, naturalCssW, naturalCssH, zoom],
  );

  // Recompute zoom automatically when in Fit Page or Fit Width mode and viewport resizes
  useEffect(() => {
    if (zoomMode === 'fit-page' || zoomMode === 'fit-width') {
      setZoom(Number(computeZoomForMode(zoomMode).toFixed(3)));
    }
  }, [zoomMode, viewportSize.w, viewportSize.h, currentPageImg?.width, currentPageImg?.height]);

  // Fullscreen listener (supports graceful CSS fallback when iframe blocks Fullscreen API)
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (isFullscreen) {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      setIsFullscreen(false);
    } else {
      setIsFullscreen(true);
      try {
        if (rootRef.current?.requestFullscreen) {
          await rootRef.current.requestFullscreen();
        }
      } catch {
        // Fallback CSS fullscreen already active
      }
    }
  };

  const commitOverlays = (
    updater: (prev: PdfSignOverlayItem[]) => PdfSignOverlayItem[],
    record = true,
  ) => {
    setOverlays((prev) => {
      if (record) {
        setUndoStack((s) => [...s.slice(-24), prev]);
        setRedoStack([]);
      }
      return updater(prev);
    });
  };

  const handleUndo = () => {
    setUndoStack((s) => {
      if (s.length === 0) return s;
      const last = s[s.length - 1];
      setRedoStack((r) => [...r, overlays]);
      setOverlays(last);
      return s.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((s) => {
      if (s.length === 0) return s;
      const next = s[s.length - 1];
      setUndoStack((u) => [...u, overlays]);
      setOverlays(next);
      return s.slice(0, -1);
    });
  };

  const handleLoadPdf = async (files: File[]) => {
    setPdfError(null);
    const validation = await validatePdfFiles(files.slice(0, 1));
    if (validation.empty.length > 0) {
      setPdfError(t.validation.pdfEmpty);
      onNotify('error', t.validation.pdfEmpty);
      return;
    }
    if (validation.tooLarge.length > 0) {
      const msg = formatTranslation(t.validation.pdfTooLarge, {
        count: validation.tooLarge.length,
        max: MAX_PDF_FILE_MB,
      });
      setPdfError(msg);
      onNotify('error', msg);
      return;
    }
    if (validation.invalidSignature.length > 0 || validation.unsupported.length > 0) {
      setPdfError(t.validation.invalidPdfSignature);
      onNotify('error', t.validation.invalidPdfSignature);
      return;
    }
    const file = validation.accepted[0];
    if (!file) return;

    setLoadingPdf(true);
    try {
      const buf = await file.arrayBuffer();
      const pages = await renderPdfToImages(buf, {
        format: 'image/jpeg',
        quality: 0.88,
        scale: PDF_RENDER_SCALE,
      });
      if (pages.length === 0) {
        onNotify('error', t.pdfTools.failed);
        return;
      }
      setPdfFile(file);
      setRenderedPages(pages);
      setPageRotations({});
      setActivePageNum(1);
      setPageInput('1');
      setOverlays([]);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedId(null);
      setZoomMode('fit-page');
      setWatermark((prev) => ({ ...prev, selectedPages: [1] }));
      setChangePdfOpen(false);
    } catch {
      setPdfError(t.pdfTools.failed);
      onNotify('error', t.pdfTools.failed);
    } finally {
      setLoadingPdf(false);
    }
  };

  const addOverlay = (type: PdfSignItemType, extra?: Partial<PdfSignOverlayItem>) => {
    if (!currentPageImg) return;
    const today = new Date().toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });

    const defaults: Record<PdfSignItemType, Partial<PdfSignOverlayItem>> = {
      signature: { width: 0.28, height: 0.1, x: 0.56, y: 0.72 },
      date: { width: 0.2, height: 0.045, x: 0.12, y: 0.82, text: today, fontSize: 0.022 },
      text: {
        width: 0.28,
        height: 0.05,
        x: 0.12,
        y: 0.74,
        text: textDraft.trim() || 'Name / Note',
        fontSize: 0.022,
      },
      initials: {
        width: 0.12,
        height: 0.055,
        x: 0.72,
        y: 0.84,
        text: textDraft.trim().slice(0, 6) || 'CJ',
        fontSize: 0.028,
      },
      checkmark: { width: 0.055, height: 0.042, x: 0.2, y: 0.65 },
      cross: { width: 0.055, height: 0.042, x: 0.28, y: 0.65 },
    };

    const spec = defaults[type];
    const id = generateId('psig');
    const item: PdfSignOverlayItem = {
      id,
      pageNumber: activePageNum,
      type,
      x: spec.x ?? 0.35,
      y: spec.y ?? 0.7,
      width: spec.width ?? 0.22,
      height: spec.height ?? 0.08,
      rotation: 0,
      color: activeColor,
      opacity: 1,
      text: spec.text,
      fontSize: spec.fontSize,
      keepAspect: type === 'signature',
      ...extra,
    };

    commitOverlays((prev) => [...prev, item]);
    setSelectedId(id);
    if (type === 'text') setTextDraft('');
    setMobileSheetOpen(false);
  };

  const duplicateSelected = () => {
    if (!selectedItem) return;
    const copy: PdfSignOverlayItem = {
      ...selectedItem,
      id: generateId('psig'),
      x: Math.min(1 - selectedItem.width, selectedItem.x + 0.035),
      y: Math.min(1 - selectedItem.height, selectedItem.y + 0.035),
    };
    commitOverlays((prev) => [...prev, copy]);
    setSelectedId(copy.id);
  };

  // Non-destructive reprocess of a placed signature overlay from its preserved originalDataUrl
  const reprocessSignatureOverlay = async (
    item: PdfSignOverlayItem,
    patch: { bgRemoved?: boolean; bgThreshold?: number; tintHex?: string | null },
  ) => {
    const source = item.originalDataUrl ?? item.dataUrl;
    if (!source) return;
    const nextBgRemoved = patch.bgRemoved !== undefined ? patch.bgRemoved : Boolean(item.bgRemoved);
    const nextThreshold = patch.bgThreshold !== undefined ? patch.bgThreshold : (item.bgThreshold ?? 42);
    const nextTint = patch.tintHex !== undefined ? patch.tintHex : (item.tintHex ?? null);

    // Update metadata immediately for responsive controls
    setOverlays((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              originalDataUrl: source,
              bgRemoved: nextBgRemoved,
              bgThreshold: nextThreshold,
              tintHex: nextTint,
            }
          : it,
      ),
    );

    try {
      const processed = await processSignatureDataUrl(source, {
        removeBackground: nextBgRemoved,
        bgThreshold: nextThreshold,
        tintHex: nextTint,
        opacity: 1, // keep overlay opacity slider separate & non-destructive
      });
      setOverlays((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, dataUrl: processed.dataUrl } : it)),
      );
    } catch {
      onNotify('error', t.common.error);
    }
  };

  // Overlay & Watermark drag/resize handlers (mouse, touch, stylus via Pointer Events)
  const handleOverlayPointerDown = (
    e: React.PointerEvent,
    item: PdfSignOverlayItem,
    mode: 'move' | 'resize',
  ) => {
    e.stopPropagation();
    setSelectedId(item.id);
    if (!pageFrameRef.current) return;
    setUndoStack((s) => [...s.slice(-24), overlays]);
    setRedoStack([]);
    dragStateRef.current = {
      mode,
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: item.x,
      origY: item.y,
      origW: item.width,
      origH: item.height,
    };
  };

  const handleWatermarkPointerDown = (e: React.PointerEvent) => {
    if (!watermark.enabled) return;
    e.stopPropagation();
    setSelectedId(null);
    dragStateRef.current = {
      mode: 'watermark',
      startX: e.clientX,
      startY: e.clientY,
      origX: watermark.x,
      origY: watermark.y,
      origW: 0,
      origH: 0,
    };
  };

  // Panning on empty canvas background when zoomed in
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only initiate pan on left click / touch on backdrop itself
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setSelectedId(null);
    const sc = scrollAreaRef.current;
    if (!sc) return;
    const canPan = sc.scrollWidth > sc.clientWidth + 4 || sc.scrollHeight > sc.clientHeight + 4;
    if (!canPan) return;
    panStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: sc.scrollLeft,
      scrollTop: sc.scrollTop,
    };
    setIsPanning(true);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      const frame = pageFrameRef.current;
      if (ds && frame) {
        const rect = frame.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const dx = (e.clientX - ds.startX) / rect.width;
        const dy = (e.clientY - ds.startY) / rect.height;

        if (ds.mode === 'watermark') {
          setWatermark((prev) => ({
            ...prev,
            position: 'custom',
            x: Math.max(0.05, Math.min(0.95, ds.origX + dx)),
            y: Math.max(0.05, Math.min(0.95, ds.origY + dy)),
          }));
          return;
        }

        setOverlays((prev) =>
          prev.map((it) => {
            if (it.id !== ds.id) return it;
            if (ds.mode === 'move') {
              const nx = Math.max(0, Math.min(1 - it.width, ds.origX + dx));
              const ny = Math.max(0, Math.min(1 - it.height, ds.origY + dy));
              return { ...it, x: nx, y: ny };
            }
            const nw = Math.max(0.035, Math.min(1 - it.x, ds.origW + dx));
            const nh = Math.max(0.025, Math.min(1 - it.y, ds.origH + dy));
            return { ...it, width: nw, height: nh };
          }),
        );
        return;
      }

      const ps = panStateRef.current;
      const sc = scrollAreaRef.current;
      if (ps && sc) {
        sc.scrollLeft = ps.scrollLeft - (e.clientX - ps.startX);
        sc.scrollTop = ps.scrollTop - (e.clientY - ps.startY);
      }
    };

    const onUp = () => {
      dragStateRef.current = null;
      if (panStateRef.current) {
        panStateRef.current = null;
        setIsPanning(false);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const watermarkTargets = useMemo(
    () => new Set(resolveWatermarkTargetPages(renderedPages.length, watermark)),
    [renderedPages.length, watermark],
  );
  const showWmOnCurrent = watermark.enabled && watermarkTargets.has(activePageNum);

  const currentPageNumLabel = useMemo(
    () => resolvePageNumberLabel(activePageNum, renderedPages.length, pageNumbers),
    [activePageNum, renderedPages.length, pageNumbers],
  );

  const rotateActivePage = async (deltaDeg: -90 | 90) => {
    const idx = activePageNum - 1;
    const current = renderedPages[idx];
    if (!current) return;
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Rotate load failed'));
        el.src = current.dataUrl;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalHeight;
      c.height = img.naturalWidth;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate((deltaDeg * Math.PI) / 180);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      const nextUrl = c.toDataURL('image/jpeg', 0.9);
      setRenderedPages((prev) =>
        prev.map((p, i) =>
          i === idx ? { ...p, dataUrl: nextUrl, width: c.width, height: c.height } : p,
        ),
      );
      setPageRotations((prev) => ({
        ...prev,
        [activePageNum]: ((prev[activePageNum] ?? 0) + deltaDeg + 360) % 360,
      }));
    } catch {
      onNotify('error', t.common.error);
    }
  };

  const hasAnyRotation = Object.values(pageRotations).some((d) => d % 360 !== 0);
  const hasExportableChanges =
    overlays.length > 0 || watermark.enabled || pageNumbers.enabled || hasAnyRotation;

  const handleExportSigned = async () => {
    if (!pdfFile) return;
    setExporting(true);
    try {
      const bytes = await applyPdfSignOverlays(pdfFile, overlays, {
        watermark,
        pageNumbers,
        pageRotations,
      });
      const base = sanitizeFilename(pdfFile.name.replace(/\.pdf$/i, ''));
      setExportSource({
        kind: 'file',
        blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        fileName: `${base}-signed.pdf`,
        mimeType: 'application/pdf',
        fileLabel: 'PDF',
      });
      setExportOpen(true);
      onNotify('success', t.signPdf.exportSuccess);
    } catch {
      onNotify('error', t.signPdf.exportError);
    } finally {
      setExporting(false);
    }
  };

  const commitPageJump = () => {
    const num = Number(pageInput);
    if (Number.isFinite(num) && num >= 1 && num <= renderedPages.length) {
      setActivePageNum(Math.floor(num));
    } else {
      setPageInput(String(activePageNum));
    }
  };

  // Scale factor converting PDF points (72dpi) -> live preview CSS pixels
  const ptToPxY = frameSize.h / Math.max(1, pdfPtH);
  const ptToPxX = frameSize.w / Math.max(1, pdfPtW);

  const toolPanelContent = (
    <div className="space-y-4">
      {toolTab === 'sign' && (
        <>
          <div className="grid grid-cols-3 lg:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSigModalOpen(true)}
              className="inline-flex flex-col lg:flex-row items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
            >
              <PenTool className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.signPdf.addSignature}</span>
            </button>
            <button
              type="button"
              onClick={() => addOverlay('date')}
              className="inline-flex flex-col lg:flex-row items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Calendar className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.signPdf.addDate}</span>
            </button>
            <button
              type="button"
              onClick={() => addOverlay('initials')}
              className="inline-flex flex-col lg:flex-row items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Type className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.signPdf.addInitials}</span>
            </button>
            <button
              type="button"
              onClick={() => addOverlay('checkmark')}
              className="inline-flex flex-col lg:flex-row items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.signPdf.addCheck}</span>
            </button>
            <button
              type="button"
              onClick={() => addOverlay('cross')}
              className="inline-flex flex-col lg:flex-row items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.signPdf.addCross}</span>
            </button>
            <button
              type="button"
              onClick={() => addOverlay('text')}
              className="inline-flex flex-col lg:flex-row items-center justify-center gap-1.5 px-2.5 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Type className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.signPdf.addText}</span>
            </button>
          </div>

          {/* Text / Initials Input & active mark color */}
          <div className="space-y-2">
            <input
              type="text"
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              placeholder={t.signPdf.textPlaceholder}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex items-center gap-2">
              {MARK_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => setActiveColor(c)}
                  className={`w-6 h-6 rounded-full border-2 ${
                    activeColor === c ? 'border-blue-600 scale-110' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                type="color"
                value={activeColor}
                aria-label={t.editor.annotate.sigCustomColor}
                onChange={(e) => setActiveColor(e.target.value)}
                className="w-6 h-6 rounded cursor-pointer border border-slate-300 bg-transparent"
              />
            </div>
          </div>

          {/* Selected Overlay Inspector */}
          {selectedItem && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t.signPdf.selectedItem}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={duplicateSelected}
                    aria-label={t.common.duplicate}
                    title={t.common.duplicate}
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitOverlays((p) => p.filter((x) => x.id !== selectedItem.id));
                      setSelectedId(null);
                    }}
                    aria-label={t.common.delete}
                    title={t.common.delete}
                    className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {(selectedItem.type === 'text' ||
                selectedItem.type === 'date' ||
                selectedItem.type === 'initials') && (
                <input
                  type="text"
                  value={selectedItem.text ?? ''}
                  onChange={(e) =>
                    commitOverlays(
                      (prev) =>
                        prev.map((it) =>
                          it.id === selectedItem.id ? { ...it, text: e.target.value } : it,
                        ),
                      false,
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950"
                />
              )}

              {/* Signature-specific non-destructive controls (recolor, remove bg, reset original) */}
              {selectedItem.type === 'signature' && (
                <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-700">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {t.editor.annotate.sigInkColor}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => reprocessSignatureOverlay(selectedItem, { tintHex: null })}
                        className={`px-2 py-0.5 text-[10px] font-medium rounded border ${
                          !selectedItem.tintHex
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {t.editor.annotate.sigOriginalColor}
                      </button>
                      {MARK_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Recolor signature ${c}`}
                          onClick={() => reprocessSignatureOverlay(selectedItem, { tintHex: c })}
                          className={`w-5 h-5 rounded-full border-2 ${
                            selectedItem.tintHex === c
                              ? 'border-blue-600 scale-110'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                      <input
                        type="color"
                        value={selectedItem.tintHex ?? '#0f172a'}
                        aria-label={t.editor.annotate.sigCustomColor}
                        onChange={(e) =>
                          reprocessSignatureOverlay(selectedItem, { tintHex: e.target.value })
                        }
                        className="w-5 h-5 rounded cursor-pointer border border-slate-300 bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedItem.bgRemoved)}
                          onChange={(e) =>
                            reprocessSignatureOverlay(selectedItem, { bgRemoved: e.target.checked })
                          }
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <Eraser className="w-3 h-3 text-slate-500" />
                        <span>{t.editor.annotate.sigRemoveBg}</span>
                      </label>
                      {selectedItem.originalDataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            reprocessSignatureOverlay(selectedItem, {
                              bgRemoved: false,
                              tintHex: null,
                              bgThreshold: 42,
                            })
                          }
                          title={t.editor.annotate.sigResetOriginal}
                          className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{t.common.reset}</span>
                        </button>
                      )}
                    </div>
                    {selectedItem.bgRemoved && (
                      <input
                        type="range"
                        min={5}
                        max={90}
                        value={selectedItem.bgThreshold ?? 42}
                        aria-label={t.editor.annotate.sigBgSensitivity}
                        onChange={(e) =>
                          reprocessSignatureOverlay(selectedItem, {
                            bgThreshold: Number(e.target.value),
                          })
                        }
                        className="w-full cj-slider"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Rotation slider + step button */}
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t.signPdf.rotate}</span>
                  <button
                    type="button"
                    onClick={() =>
                      commitOverlays((prev) =>
                        prev.map((it) =>
                          it.id === selectedItem.id
                            ? { ...it, rotation: ((it.rotation || 0) + 15) % 360 }
                            : it,
                        ),
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono tabular-nums text-[11px]"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>{selectedItem.rotation || 0}°</span>
                  </button>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={selectedItem.rotation > 180 ? selectedItem.rotation - 360 : selectedItem.rotation || 0}
                  aria-label={t.signPdf.rotate}
                  onChange={(e) =>
                    commitOverlays(
                      (prev) =>
                        prev.map((it) =>
                          it.id === selectedItem.id ? { ...it, rotation: Number(e.target.value) } : it,
                        ),
                      false,
                    )
                  }
                  className="w-full cj-slider"
                />
              </div>

              {/* Opacity slider */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">{t.signPdf.opacity}</span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={selectedItem.opacity}
                  aria-label={t.signPdf.opacity}
                  onChange={(e) =>
                    commitOverlays(
                      (prev) =>
                        prev.map((it) =>
                          it.id === selectedItem.id ? { ...it, opacity: Number(e.target.value) } : it,
                        ),
                      false,
                    )
                  }
                  className="w-28 cj-slider"
                />
              </div>
            </div>
          )}

          {/* Saved Signatures Library */}
          {signatures.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                {t.editor.annotate.savedSignatures}
              </span>
              <div className="space-y-1.5">
                {signatures.map((sig) => (
                  <div
                    key={sig.id}
                    className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <img
                      src={sig.dataUrl}
                      alt={sig.name}
                      className="h-7 w-14 object-contain bg-white cj-canvas-bg rounded border border-slate-200 shrink-0"
                    />
                    <span className="text-xs truncate flex-1">{sig.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        addOverlay('signature', {
                          dataUrl: sig.dataUrl,
                          originalDataUrl: sig.originalDataUrl ?? sig.dataUrl,
                          bgRemoved: sig.bgRemoved,
                          bgThreshold: sig.bgThreshold,
                          tintHex: sig.color ?? null,
                        })
                      }
                      className="px-2 py-1 text-[11px] font-medium rounded bg-blue-600 text-white"
                    >
                      {t.common.add}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSignature(sig.id)}
                      aria-label={t.editor.annotate.deleteSignature}
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{t.signPdf.visualNotice}</span>
          </div>
        </>
      )}

      {toolTab === 'watermark' && (
        <WatermarkPanel
          t={t}
          config={watermark}
          totalPages={renderedPages.length}
          onChange={setWatermark}
          onNotify={onNotify}
        />
      )}

      {toolTab === 'numbers' && (
        <PageNumberPanel
          t={t}
          config={pageNumbers}
          totalPages={renderedPages.length}
          activePageNum={activePageNum}
          onJumpToPage={setActivePageNum}
          onChange={setPageNumbers}
        />
      )}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 ${
        isFullscreen ? 'fixed inset-0 z-50' : embedded ? 'h-full min-h-[580px] rounded-xl border border-slate-200 dark:border-slate-800' : 'flex-1'
      }`}
    >

      {/* Top Bar */}
      <div className="shrink-0 px-3 sm:px-6 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {embedded ? (
            <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white truncate">
              {t.pdfTools.tabs['edit-sign']}
            </h2>
          ) : (
            <>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-950 dark:text-white truncate">
                {t.signPdf.title}
              </h1>
              <p className="hidden md:block text-xs text-slate-500 dark:text-slate-400 truncate">
                {t.signPdf.subtitle}
              </p>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pdfFile && (
            <>
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                aria-label={t.common.undo}
                title={t.common.undo}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                aria-label={t.common.redo}
                title={t.common.redo}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setPdfError(null);
              setChangePdfOpen(true);
            }}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 sm:px-3 whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {pdfFile ? t.signPdf.changePdf : t.signPdf.uploadPdf}
            </span>
            <span className="sm:hidden">{t.common.upload}</span>
          </button>

          {pdfFile && (
            <button
              type="button"
              disabled={exporting || !hasExportableChanges}
              onClick={handleExportSigned}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-45 sm:px-3.5 whitespace-nowrap"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{t.signPdf.downloadSigned}</span>
              <span className="sm:hidden">{t.common.export}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      {!pdfFile ? (
        <div className="flex-1 flex items-center justify-center p-4 sm:p-6 overflow-y-auto cj-scroll">
          <div className="w-full max-w-xl space-y-4">
            <FileDropzone
              t={t}
              accept={PDF_ACCEPT}
              multiple={false}
              loading={loadingPdf}
              error={pdfError}
              maxSizeMb={MAX_PDF_FILE_MB}
              title={t.signPdf.emptyTitle}
              subtitle={t.signPdf.emptyDesc}
              buttonLabel={t.signPdf.uploadPdf}
              onFilesSelected={handleLoadPdf}
              onDismissError={() => setPdfError(null)}
            />

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-left flex gap-2.5 text-xs text-amber-800 dark:text-amber-300">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t.signPdf.visualNotice}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden relative">
          {/* Desktop Left Sidebar with 3 tabs */}
          <aside className="hidden lg:flex lg:w-80 shrink-0 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="grid grid-cols-3 p-2 gap-1 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              {(
                [
                  { id: 'sign', icon: PenTool, label: t.signPdf.tabSign },
                  { id: 'watermark', icon: Droplets, label: t.signPdf.tabWatermark },
                  { id: 'numbers', icon: Hash, label: t.signPdf.tabPageNumbers },
                ] as const
              ).map(({ id, icon: Icon, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setToolTab(id)}
                  className={`inline-flex items-center justify-center gap-1 py-2 px-1 text-[11px] font-semibold rounded-lg transition-colors ${
                    toolTab === id
                      ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto cj-scroll p-4">{toolPanelContent}</div>
          </aside>

          {/* Center PDF Canvas Preview + Zoom / Pan */}
          <main className="flex-1 flex flex-col overflow-hidden bg-slate-200/75 dark:bg-slate-950">
            <div
              ref={scrollAreaRef}
              onPointerDown={handleCanvasPointerDown}
              data-testid="sign-pdf-viewport"
              className={`flex-1 overflow-auto cj-scroll p-3 sm:p-6 flex items-start justify-center ${
                isPanning ? 'cursor-grabbing' : zoom > 0.9 ? 'cursor-grab' : ''
              }`}
            >
              {currentPageImg && (
                <div
                  ref={pageFrameRef}
                  data-testid="sign-pdf-page-frame"
                  className="relative bg-white shadow-xl select-none shrink-0 overflow-hidden"
                  style={{
                    width: `${Math.round(naturalCssW * zoom)}px`,
                    aspectRatio: `${currentPageImg.width} / ${currentPageImg.height}`,
                  }}
                >
                  <img
                    src={currentPageImg.dataUrl}
                    alt={`PDF Page ${activePageNum}`}
                    draggable={false}
                    className="w-full h-full block pointer-events-none"
                  />

                  {/* Live Watermark Preview Layer (zoom-independent size, draggable) */}
                  {showWmOnCurrent && (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={t.signPdf.tabWatermark}
                      data-testid="sign-pdf-watermark-preview"
                      onPointerDown={handleWatermarkPointerDown}
                      className="absolute touch-none cursor-move flex items-center justify-center border border-transparent hover:border-blue-400/70"
                      style={{
                        left: `${watermark.x * 100}%`,
                        top: `${watermark.y * 100}%`,
                        opacity: watermark.opacity,
                        transform: `translate(-50%, -50%) rotate(${watermark.rotation}deg)`,
                        transformOrigin: 'center center',
                      }}
                    >
                      {watermark.kind === 'text' && watermark.text.trim() && (
                        <span
                          className="whitespace-nowrap leading-none pointer-events-none"
                          style={{
                            color: watermark.color,
                            fontFamily:
                              watermark.fontFamily === 'times'
                                ? '"Times New Roman", Georgia, serif'
                                : watermark.fontFamily === 'courier'
                                  ? '"Courier New", monospace'
                                  : 'Helvetica, Arial, sans-serif',
                            fontWeight: watermark.bold ? 700 : 400,
                            fontStyle: watermark.italic ? 'italic' : 'normal',
                            fontSize: `${Math.max(
                              6,
                              watermark.fontSize * (frameSize.h / 792) * watermark.scale,
                            )}px`,
                          }}
                        >
                          {watermark.text}
                        </span>
                      )}
                      {watermark.kind === 'image' && watermark.imageDataUrl && (
                        <img
                          src={watermark.imageDataUrl}
                          alt="Watermark"
                          draggable={false}
                          className="pointer-events-none block max-w-none"
                          style={{
                            width: `${frameSize.w * 0.34 * watermark.scale}px`,
                            height: watermark.preserveAspect
                              ? 'auto'
                              : `${(frameSize.w * 0.34 * watermark.scale) / Math.max(0.1, watermark.imageAspectRatio || 1)}px`,
                          }}
                        />
                      )}
                    </div>
                  )}

                  {/* Interactive Sign / Date / Text / Check / Cross Overlays */}
                  {pageOverlays.map((item) => {
                    const isSelected = item.id === selectedId;
                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`${item.type} overlay`}
                        data-testid={`sign-overlay-${item.type}`}
                        onPointerDown={(e) => handleOverlayPointerDown(e, item, 'move')}
                        className={`absolute touch-none cursor-move flex items-center justify-center ${
                          isSelected
                            ? 'ring-2 ring-blue-600 bg-blue-500/5'
                            : 'hover:ring-1 hover:ring-blue-400'
                        }`}
                        style={{
                          left: `${item.x * 100}%`,
                          top: `${item.y * 100}%`,
                          width: `${item.width * 100}%`,
                          height: `${item.height * 100}%`,
                          opacity: item.opacity,
                          transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                          transformOrigin: 'center center',
                        }}
                      >
                        {item.type === 'signature' && item.dataUrl && (
                          <img
                            src={item.dataUrl}
                            alt="Signature"
                            draggable={false}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        )}
                        {item.type === 'checkmark' && (
                          <Check
                            className="w-full h-full pointer-events-none"
                            style={{ color: item.color }}
                            strokeWidth={3}
                          />
                        )}
                        {item.type === 'cross' && (
                          <X
                            className="w-full h-full pointer-events-none"
                            style={{ color: item.color }}
                            strokeWidth={3}
                          />
                        )}
                        {(item.type === 'text' ||
                          item.type === 'date' ||
                          item.type === 'initials') && (
                          <span
                            className="font-bold whitespace-nowrap overflow-hidden pointer-events-none leading-none"
                            style={{
                              color: item.color,
                              fontSize: `${Math.max(
                                6,
                                (item.fontSize ?? 0.022) * frameSize.h,
                              )}px`,
                            }}
                          >
                            {item.text}
                          </span>
                        )}

                        {isSelected && (
                          <span
                            onPointerDown={(e) => handleOverlayPointerDown(e, item, 'resize')}
                            aria-label={t.common.resize}
                            className="absolute -bottom-2.5 -right-2.5 w-6 h-6 sm:w-5 sm:h-5 rounded-full bg-blue-600 border-2 border-white shadow cursor-nwse-resize"
                          />
                        )}
                      </div>
                    );
                  })}

                  {/* Live Page Number Preview Layer (exact match with exported PDF pts) */}
                  {currentPageNumLabel && (
                    <div
                      data-testid="sign-pdf-page-number-preview"
                      className="absolute pointer-events-none leading-none whitespace-nowrap"
                      style={{
                        color: pageNumbers.color,
                        fontFamily: 'Helvetica, Arial, sans-serif',
                        fontWeight: pageNumbers.fontStyle === 'bold' ? 700 : 400,
                        fontStyle: pageNumbers.fontStyle === 'italic' ? 'italic' : 'normal',
                        fontSize: `${Math.max(6, pageNumbers.fontSize * ptToPxY)}px`,
                        ...(pageNumbers.vPos === 'top'
                          ? { top: `${pageNumbers.marginY * ptToPxY}px` }
                          : { bottom: `${pageNumbers.marginY * ptToPxY}px` }),
                        ...(pageNumbers.align === 'left'
                          ? { left: `${pageNumbers.marginX * ptToPxX}px` }
                          : pageNumbers.align === 'right'
                            ? { right: `${pageNumbers.marginX * ptToPxX}px` }
                            : { left: '50%', transform: 'translateX(-50%)' }),
                      }}
                    >
                      {currentPageNumLabel}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Navigation & Full PDF Zoom Controls */}
            <div className="shrink-0 px-2 sm:px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              {/* Page Navigation + Go to Page */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={activePageNum <= 1}
                  onClick={() => setActivePageNum((p) => Math.max(1, p - 1))}
                  aria-label={t.signPdf.zoom.prevPage}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-35"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitPageJump();
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="number"
                    min={1}
                    max={renderedPages.length}
                    value={pageInput}
                    aria-label={t.signPdf.zoom.goToPage}
                    onChange={(e) => setPageInput(e.target.value)}
                    onBlur={commitPageJump}
                    className="w-11 px-1.5 py-1 text-center font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <span className="font-mono tabular-nums text-slate-500">
                    / {renderedPages.length}
                  </span>
                </form>
                <button
                  type="button"
                  disabled={activePageNum >= renderedPages.length}
                  onClick={() => setActivePageNum((p) => Math.min(renderedPages.length, p + 1))}
                  aria-label={t.signPdf.zoom.nextPage}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-35"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-0.5 ml-1 pl-2 border-l border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => rotateActivePage(-90)}
                    aria-label={t.signPdf.rotateLeft}
                    title={t.signPdf.rotateLeft}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => rotateActivePage(90)}
                    aria-label={t.signPdf.rotateRight}
                    title={t.signPdf.rotateRight}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Zoom Controls (Zoom Out, %, Zoom In, Fit Page, Fit Width, 100%, Fullscreen) */}
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('custom');
                    setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))));
                  }}
                  aria-label={t.editor.zoomOut}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span
                  data-testid="sign-pdf-zoom-value"
                  className="font-mono tabular-nums w-11 text-center"
                >
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('custom');
                    setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))));
                  }}
                  aria-label={t.editor.zoomIn}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>

                <div className="hidden sm:flex items-center gap-1 ml-1 pl-2 border-l border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setZoomMode('fit-page')}
                    className={`px-2 py-1 rounded text-[11px] font-medium ${
                      zoomMode === 'fit-page'
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t.signPdf.zoom.fitPage}
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomMode('fit-width')}
                    className={`px-2 py-1 rounded text-[11px] font-medium ${
                      zoomMode === 'fit-width'
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t.signPdf.zoom.fitWidth}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoomMode('custom');
                      setZoom(1);
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-mono ${
                      zoomMode === 'custom' && Math.abs(zoom - 1) < 0.02
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    100%
                  </button>
                </div>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? t.signPdf.zoom.exitFullscreen : t.signPdf.zoom.fullscreen}
                  title={isFullscreen ? t.signPdf.zoom.exitFullscreen : t.signPdf.zoom.fullscreen}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ml-0.5"
                >
                  {isFullscreen ? (
                    <Minimize className="w-4 h-4" />
                  ) : (
                    <Maximize className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Mobile Tool Tab Switcher + Slide-Up Sheet */}
            <div className="lg:hidden shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 grid grid-cols-4 gap-1 safe-bottom">
              {(
                [
                  { id: 'sign', icon: PenTool, label: t.signPdf.tabSign },
                  { id: 'watermark', icon: Droplets, label: t.signPdf.tabWatermark },
                  { id: 'numbers', icon: Hash, label: t.signPdf.tabPageNumbers },
                ] as const
              ).map(({ id, icon: Icon, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (toolTab === id && mobileSheetOpen) {
                      setMobileSheetOpen(false);
                    } else {
                      setToolTab(id);
                      setMobileSheetOpen(true);
                    }
                  }}
                  className={`flex flex-col items-center justify-center py-1.5 rounded-lg text-[10px] font-medium ${
                    mobileSheetOpen && toolTab === id
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  <span className="truncate max-w-full px-1">{label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setZoomMode((m) => (m === 'fit-page' ? 'fit-width' : 'fit-page'));
                }}
                className="flex flex-col items-center justify-center py-1.5 rounded-lg text-[10px] font-medium text-slate-600 dark:text-slate-300"
              >
                <SlidersHorizontal className="w-4 h-4 mb-0.5" />
                <span>{zoomMode === 'fit-page' ? t.signPdf.zoom.fitWidth : t.signPdf.zoom.fitPage}</span>
              </button>
            </div>
          </main>

          {/* Mobile Expandable Tool Sheet */}
          {mobileSheetOpen && (
            <div className="lg:hidden absolute inset-x-0 bottom-[62px] z-30 max-h-[62vh] flex flex-col rounded-t-2xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 shadow-2xl">
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {toolTab === 'sign'
                    ? t.signPdf.tabSign
                    : toolTab === 'watermark'
                      ? t.signPdf.tabWatermark
                      : t.signPdf.tabPageNumbers}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(false)}
                  aria-label={t.common.close}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto cj-scroll p-4">{toolPanelContent}</div>
            </div>
          )}
        </div>
      )}

      <SignatureModal
        open={sigModalOpen}
        t={t}
        onClose={() => setSigModalOpen(false)}
        onSaveAndInsert={async (sig) => {
          await onSaveSignature(sig);
          setSigModalOpen(false);
          addOverlay('signature', {
            dataUrl: sig.dataUrl,
            originalDataUrl: sig.originalDataUrl ?? sig.dataUrl,
            bgRemoved: sig.bgRemoved,
            bgThreshold: sig.bgThreshold,
            tintHex: sig.color ?? null,
          });
        }}
      />

      {changePdfOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.signPdf.changePdf}
          onClick={() => !loadingPdf && setChangePdfOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {pdfFile ? t.signPdf.changePdf : t.signPdf.uploadPdf}
              </h2>
              <button
                type="button"
                disabled={loadingPdf}
                onClick={() => setChangePdfOpen(false)}
                aria-label={t.common.close}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <FileDropzone
              t={t}
              accept={PDF_ACCEPT}
              multiple={false}
              loading={loadingPdf}
              error={pdfError}
              maxSizeMb={MAX_PDF_FILE_MB}
              title={t.dropzone.dropPdf}
              subtitle={t.dropzone.acceptedPdf}
              buttonLabel={t.signPdf.uploadPdf}
              onFilesSelected={handleLoadPdf}
              onDismissError={() => setPdfError(null)}
            />
          </div>
        </div>
      )}

      <ExportDialog
        open={exportOpen}
        t={t}
        source={exportSource}
        onClose={() => setExportOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
