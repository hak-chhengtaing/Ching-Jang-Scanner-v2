import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Columns2,
  Copy,
  Crop,
  Download,
  EllipsisVertical,
  Eraser,
  FileDown,
  FlipHorizontal2,
  FlipVertical2,
  GripVertical,
  Highlighter,
  Layers,
  Loader2,
  Maximize2,
  MousePointer2,
  Move,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatTranslation, type TranslationDict } from '../i18n/translations';
import {
  type AnnotationItem,
  type CropPreset,
  type CropQuad,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_EDIT_STATE,
  type FilterPreset,
  type ImageAdjustments,
  type PageEditState,
  type PdfExportSettings,
  type Point2D,
  type SavedSignature,
  type ScanDocument,
  type ScannedPage,
} from '../types/scanner';
import {
  detectDocumentEdges,
  generateEditedThumbnail,
  generateId,
  processUploadedImageFile,
  renderEditedPageToCanvas,
} from '../utils/canvasEngine';
import {
  clamp,
  getPresetCropQuad,
  getQuadCentroid,
  getQuadEdgeMidpoints,
  moveQuadEdge,
  translateQuad,
} from '../utils/geometry';
import {
  MAX_IMAGE_FILE_MB,
  SCAN_IMAGE_ACCEPT,
  validateImageFilesWithSignatures,
} from '../utils/uploadValidation';
import { ConfirmDialog } from './ConfirmDialog';
import { ExportDialog, type ExportDialogSource } from './common/ExportDialog';
import { FileDropzone } from './common/FileDropzone';
import { PdfExportModal } from './PdfExportModal';
import { SaveImageModal } from './SaveImageModal';
import { SignatureModal } from './SignatureModal';

type EditorRightTab = 'filters' | 'adjust' | 'crop' | 'annotate';
type AnnotateTool = 'view' | 'pen' | 'highlighter' | 'eraser' | 'text' | 'rect' | 'signature';

const FILTER_ORDER: FilterPreset[] = [
  'original',
  'auto-enhance',
  'clean-background',
  'remove-shadows',
  'denoise',
  'whiten-paper',
  'text-clarity',
  'sharpen-text',
  'color-correction',
  'doc-restoration',
  'magic-color',
  'document-clear',
  'bw',
  'grayscale',
  'high-contrast',
  'ink-saver',
  'natural-color',
  'photo-enhance',
];

const ADJUSTMENT_SPECS: Array<{
  key: keyof ImageAdjustments;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'backgroundWhiteness', min: 0, max: 100, step: 1 },
  { key: 'noiseReduction', min: 0, max: 100, step: 1 },
  { key: 'brightness', min: -100, max: 100, step: 1 },
  { key: 'contrast', min: -100, max: 100, step: 1 },
  { key: 'sharpness', min: 0, max: 100, step: 1 },
  { key: 'exposure', min: -100, max: 100, step: 1 },
  { key: 'highlights', min: -100, max: 100, step: 1 },
  { key: 'shadows', min: -100, max: 100, step: 1 },
  { key: 'saturation', min: -100, max: 100, step: 1 },
  { key: 'gamma', min: 0.3, max: 2.5, step: 0.05 },
  { key: 'temperature', min: -100, max: 100, step: 1 },
  { key: 'blur', min: 0, max: 12, step: 1 },
  { key: 'blackPoint', min: 0, max: 80, step: 1 },
  { key: 'whitePoint', min: 20, max: 100, step: 1 },
];

const ANNOTATE_COLORS = ['#0f172a', '#2563eb', '#dc2626', '#16a34a', '#eab308'];

interface DocumentEditorProps {
  t: TranslationDict;
  document: ScanDocument;
  signatures: SavedSignature[];
  onSaveDocument: (doc: ScanDocument) => Promise<void>;
  onSaveSignature: (sig: SavedSignature) => Promise<void>;
  initialRightTab?: EditorRightTab;
  onDeleteSignature: (id: string) => Promise<void>;
  onBack: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

export function DocumentEditor({
  t,
  document: initialDoc,
  signatures,
  onSaveDocument,
  onSaveSignature,
  initialRightTab,
  onDeleteSignature,
  onBack,
  onNotify,
}: DocumentEditorProps) {
  const [doc, setDoc] = useState<ScanDocument>(initialDoc);
  const [activePageId, setActivePageId] = useState<string>(initialDoc.pages[0]?.id ?? '');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Undo/Redo history for active document pages snapshot
  const [undoStack, setUndoStack] = useState<ScanDocument[]>([]);
  const [redoStack, setRedoStack] = useState<ScanDocument[]>([]);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');

  // UI view state
  const [rightTab, setRightTab] = useState<EditorRightTab>(initialRightTab ?? 'filters');

  useEffect(() => {
    if (initialRightTab) setRightTab(initialRightTab);
  }, [initialRightTab]);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [compareMode, setCompareMode] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);
  const [cropEditing, setCropEditing] = useState(false);
  const [cropDrag, setCropDrag] = useState<{
    mode: 'corner' | 'edge' | 'center';
    index: number;
    startPt: Point2D;
    startQuad: CropQuad;
  } | null>(null);
  const cropSnapshotRef = useRef<CropQuad | null>(null);
  const [rendering, setRendering] = useState(false);

  // Mobile sheet toggles
  const [showMobilePages, setShowMobilePages] = useState(false);
  const [showMobileTools, setShowMobileTools] = useState(false);
  const [detectBanner, setDetectBanner] = useState<{
    status: 'detected' | 'multiple' | 'not-detected';
    confidence: number;
    suggestedAngleDeg: number;
  } | null>(null);
  const touchSwipeStartX = useRef<number | null>(null);

  // Annotations state
  const [annotateTool, setAnnotateTool] = useState<AnnotateTool>('view');
  const [annotateColor, setAnnotateColor] = useState('#2563eb');
  const [annotateSize, setAnnotateSize] = useState(5);
  const [pendingText, setPendingText] = useState('');
  const [watermarkText, setWatermarkText] = useState('');
  const [activeSigId, setActiveSigId] = useState<string | null>(signatures[0]?.id ?? null);
  const [sigModalOpen, setSigModalOpen] = useState(false);

  // Drawing refs
  const activeStrokeRef = useRef<AnnotationItem | null>(null);
  const rectStartRef = useRef<Point2D | null>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 800, h: 680 });
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const dragPageIdRef = useRef<string | null>(null);

  // Modals
  const [addPagesOpen, setAddPagesOpen] = useState(false);
  const [addPagesError, setAddPagesError] = useState<string | null>(null);
  const [addPagesHeic, setAddPagesHeic] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [pdfExportSource, setPdfExportSource] = useState<ExportDialogSource | null>(null);
  const [pdfExportDialogOpen, setPdfExportDialogOpen] = useState(false);
  const [saveImageOpen, setSaveImageOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const activePage = doc.pages.find((p) => p.id === activePageId) ?? doc.pages[0];

  // Track canvas rendered pixel aspect ratio for accurate SVG overlay positioning
  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number }>({
    w: activePage?.width ?? 900,
    h: activePage?.height ?? 1200,
  });

  // Push change onto undo stack and mark dirty for autosave
  const commitDocChange = useCallback(
    (updater: (prev: ScanDocument) => ScanDocument, recordHistory = true) => {
      setDoc((prev) => {
        if (recordHistory) {
          setUndoStack((st) => [...st.slice(-24), prev]);
          setRedoStack([]);
        }
        const next = updater(prev);
        return { ...next, updatedAt: Date.now() };
      });
      setSaveState('dirty');
    },
    [],
  );

  // Update active page edit state
  const updateActivePageEdits = useCallback(
    (updater: (edits: PageEditState) => PageEditState, recordHistory = true) => {
      if (!activePage) return;
      commitDocChange((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.id === activePage.id ? { ...p, edits: updater(p.edits) } : p,
        ),
      }), recordHistory);
    },
    [activePage, commitDocChange],
  );

  // Autosave debounce
  useEffect(() => {
    if (saveState !== 'dirty') return;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(async () => {
      setSaveState('saving');
      try {
        await onSaveDocument(doc);
        setSaveState('saved');
      } catch {
        setSaveState('dirty');
      }
    }, 900);
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [doc, saveState, onSaveDocument]);

  const handleManualSave = useCallback(async () => {
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    setSaveState('saving');
    try {
      // Refresh thumbnail of active page before saving
      let docToSave = doc;
      if (activePage) {
        const thumb = await generateEditedThumbnail(activePage.originalDataUrl, activePage.edits);
        docToSave = {
          ...doc,
          pages: doc.pages.map((p) =>
            p.id === activePage.id ? { ...p, thumbnailDataUrl: thumb } : p,
          ),
        };
        setDoc(docToSave);
      }
      await onSaveDocument(docToSave);
      setSaveState('saved');
      onNotify('success', t.common.saved);
    } catch {
      setSaveState('dirty');
      onNotify('error', t.common.error);
    }
  }, [activePage, doc, onNotify, onSaveDocument, t.common.error, t.common.saved]);

  const handleUndo = useCallback(() => {
    setUndoStack((st) => {
      if (st.length === 0) return st;
      const previous = st[st.length - 1];
      setRedoStack((r) => [...r, doc]);
      setDoc(previous);
      setSaveState('dirty');
      return st.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    setRedoStack((st) => {
      if (st.length === 0) return st;
      const next = st[st.length - 1];
      setUndoStack((u) => [...u, doc]);
      setDoc(next);
      setSaveState('dirty');
      return st.slice(0, -1);
    });
  }, [doc]);

  // Keyboard shortcuts: Ctrl+Z, Ctrl+Shift+Z, Ctrl+S, Ctrl+O, Delete
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!isTyping) {
          e.preventDefault();
          handleUndo();
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')
      ) {
        if (!isTyping) {
          e.preventDefault();
          handleRedo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setAddPagesError(null);
        setAddPagesHeic(false);
        setAddPagesOpen(true);
      } else if (e.key === 'Delete' && !isTyping && activePage && doc.pages.length > 1) {
        setConfirmDeletePageId(activePage.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePage, doc.pages.length, handleManualSave, handleRedo, handleUndo]);

  // Render active page to main canvas (and optional original comparison canvas)
  useEffect(() => {
    if (!activePage) return;
    let cancelled = false;
    setRendering(true);

    const run = async () => {
      try {
        const previewEdits = cropEditing
          ? {
              ...activePage.edits,
              rotation: 0,
              straighten: 0,
              flipH: false,
              flipV: false,
              cropApplied: false,
            }
          : activePage.edits;
        const rendered = await renderEditedPageToCanvas(
          activePage.originalDataUrl,
          previewEdits,
          {
            maxEdge: 1400,
            includeAnnotations: !cropEditing,
            applyCrop: cropEditing ? false : activePage.edits.cropApplied,
          },
        );
        if (cancelled) return;

        const target = mainCanvasRef.current;
        if (target) {
          target.width = rendered.width;
          target.height = rendered.height;
          const ctx = target.getContext('2d');
          ctx?.drawImage(rendered, 0, 0);
          setCanvasDims({ w: rendered.width, h: rendered.height });
        }

        if (compareMode) {
          const orig = await renderEditedPageToCanvas(
            activePage.originalDataUrl,
            {
              ...DEFAULT_EDIT_STATE,
              rotation: activePage.edits.rotation,
              straighten: activePage.edits.straighten,
              flipH: activePage.edits.flipH,
              flipV: activePage.edits.flipV,
              backgroundColor: activePage.edits.backgroundColor,
              cropQuad: activePage.edits.cropQuad,
              cropApplied: cropEditing ? false : activePage.edits.cropApplied,
              adjustments: { ...DEFAULT_ADJUSTMENTS },
              annotations: [],
            },
            {
              maxEdge: 1400,
              includeAnnotations: false,
              applyCrop: cropEditing ? false : activePage.edits.cropApplied,
            },
          );
          if (!cancelled && originalCanvasRef.current) {
            originalCanvasRef.current.width = orig.width;
            originalCanvasRef.current.height = orig.height;
            const octx = originalCanvasRef.current.getContext('2d');
            octx?.drawImage(orig, 0, 0);
          }
        }
      } catch {
        // Ignore transient render errors
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    const timer = window.setTimeout(run, 30);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePage, compareMode, cropEditing]);

  // Refresh thumbnail silently when edits settle
  const thumbTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!activePage) return;
    if (thumbTimerRef.current) window.clearTimeout(thumbTimerRef.current);
    const pageId = activePage.id;
    const origUrl = activePage.originalDataUrl;
    const edits = activePage.edits;
    thumbTimerRef.current = window.setTimeout(async () => {
      try {
        const thumb = await generateEditedThumbnail(origUrl, edits);
        setDoc((prev) => ({
          ...prev,
          pages: prev.pages.map((p) => (p.id === pageId ? { ...p, thumbnailDataUrl: thumb } : p)),
        }));
      } catch {
        // Ignore thumbnail error
      }
    }, 650);
    return () => {
      if (thumbTimerRef.current) window.clearTimeout(thumbTimerRef.current);
    };
  }, [activePage?.id, activePage?.edits]);

  // Auto-detect edges handler with rich feedback status
  const handleAutoDetect = async (autoApply = false) => {
    if (!activePage) return;
    setRendering(true);
    try {
      const res = await detectDocumentEdges(activePage.originalDataUrl);
      setDetectBanner({
        status: res.status,
        confidence: res.confidence,
        suggestedAngleDeg: res.suggestedAngleDeg,
      });

      if (autoApply && res.detected) {
        updateActivePageEdits((e) => ({
          ...e,
          cropQuad: res.quad,
          cropApplied: true,
        }));
        setCropEditing(false);
        onNotify('success', t.editor.crop.autoCropped);
      } else {
        if (!cropEditing) {
          cropSnapshotRef.current = activePage.edits.cropQuad.map((p) => ({ ...p })) as CropQuad;
        }
        updateActivePageEdits((e) => ({
          ...e,
          cropQuad: res.quad,
          cropApplied: false,
        }));
        setCropEditing(true);
        if (res.status === 'multiple') {
          onNotify('warning', t.editor.crop.multipleDetected);
        } else if (res.status === 'detected') {
          onNotify('success', t.editor.crop.autoDetected);
        } else {
          onNotify('info', t.editor.crop.autoDetectFallback);
        }
      }
    } finally {
      setRendering(false);
    }
  };

  const enterCropEditing = useCallback(() => {
    if (!activePage) return;
    if (!cropEditing) {
      cropSnapshotRef.current = activePage.edits.cropQuad.map((p) => ({ ...p })) as CropQuad;
    }
    setCropEditing(true);
    updateActivePageEdits((e) => ({ ...e, cropApplied: false }));
  }, [activePage, cropEditing, updateActivePageEdits]);

  const cancelCropEditing = useCallback(() => {
    if (cropSnapshotRef.current) {
      const snap = cropSnapshotRef.current;
      updateActivePageEdits((e) => ({ ...e, cropQuad: snap }));
      cropSnapshotRef.current = null;
    }
    setCropEditing(false);
    setCropDrag(null);
  }, [updateActivePageEdits]);

  const applyCropEditing = useCallback(() => {
    cropSnapshotRef.current = null;
    setCropEditing(false);
    setCropDrag(null);
    updateActivePageEdits((e) => ({ ...e, cropApplied: true }));
    onNotify('success', t.editor.crop.perspectiveApplied);
  }, [onNotify, t.editor.crop.perspectiveApplied, updateActivePageEdits]);

  // Pointer dragging for 4 corners, 4 middle-edge handles, and draggable center
  const getNormalizedPointOnOverlay = (
    e: React.PointerEvent<Element>,
    el: Element,
  ): Point2D => {
    const rect = el.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1),
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropDrag || !activePage) return;
    const pt = getNormalizedPointOnOverlay(e, e.currentTarget);
    const dx = pt.x - cropDrag.startPt.x;
    const dy = pt.y - cropDrag.startPt.y;

    updateActivePageEdits((edits) => {
      if (cropDrag.mode === 'corner') {
        const nextQuad = cropDrag.startQuad.map((p) => ({ ...p })) as CropQuad;
        nextQuad[cropDrag.index] = pt;
        return { ...edits, cropQuad: nextQuad };
      }
      if (cropDrag.mode === 'edge') {
        return {
          ...edits,
          cropQuad: moveQuadEdge(cropDrag.startQuad, cropDrag.index as 0 | 1 | 2 | 3, dx, dy),
        };
      }
      return {
        ...edits,
        cropQuad: translateQuad(cropDrag.startQuad, dx, dy),
      };
    }, false);
  };

  const beginCropDrag = (
    e: React.PointerEvent<HTMLElement>,
    mode: 'corner' | 'edge' | 'center',
    index: number,
  ) => {
    if (!activePage || !previewContainerRef.current) return;
    e.stopPropagation();
    const startPt = getNormalizedPointOnOverlay(e, previewContainerRef.current);
    const startQuad = activePage.edits.cropQuad.map((p) => ({ ...p })) as CropQuad;
    // Capture pointer on the overlay parent or target so dragging outside handles stays smooth
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture support
    }
    setUndoStack((st) => [...st.slice(-24), doc]);
    setRedoStack([]);
    setCropDrag({ mode, index, startPt, startQuad });
  };

  // Annotation pointer events on canvas overlay
  const handleAnnotatePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cropEditing || rightTab !== 'annotate' || annotateTool === 'view' || !activePage) return;
    const pt = getNormalizedPointOnOverlay(e, e.currentTarget);

    if (annotateTool === 'eraser') {
      // Remove closest annotation near click
      const hitIdx = [...activePage.edits.annotations].reverse().findIndex((ann) => {
        if (ann.points && ann.points.length > 0) {
          return ann.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 0.045);
        }
        const ax = ann.x ?? 0.5;
        const ay = ann.y ?? 0.5;
        return Math.hypot(ax - pt.x, ay - pt.y) < 0.14;
      });
      if (hitIdx !== -1) {
        const realIdx = activePage.edits.annotations.length - 1 - hitIdx;
        updateActivePageEdits((ed) => ({
          ...ed,
          annotations: ed.annotations.filter((_, i) => i !== realIdx),
        }));
      }
      return;
    }

    if (annotateTool === 'text') {
      const txt = pendingText.trim();
      if (!txt) {
        onNotify('info', t.editor.annotate.textPrompt);
        return;
      }
      const item: AnnotationItem = {
        id: generateId('ann'),
        type: 'text',
        color: annotateColor,
        strokeWidth: annotateSize,
        opacity: 1,
        x: clamp(pt.x, 0.02, 0.9),
        y: clamp(pt.y, 0.02, 0.92),
        text: txt,
        fontSize: Math.max(18, annotateSize * 5),
      };
      updateActivePageEdits((ed) => ({ ...ed, annotations: [...ed.annotations, item] }));
      setPendingText('');
      return;
    }

    if (annotateTool === 'signature') {
      const sig = signatures.find((s) => s.id === activeSigId) ?? signatures[0];
      if (!sig) {
        setSigModalOpen(true);
        return;
      }
      const item: AnnotationItem = {
        id: generateId('ann'),
        type: 'signature',
        color: annotateColor,
        strokeWidth: 1,
        opacity: 0.95,
        x: clamp(pt.x - 0.13, 0.01, 0.72),
        y: clamp(pt.y - 0.05, 0.01, 0.85),
        width: 0.26,
        dataUrl: sig.dataUrl,
      };
      updateActivePageEdits((ed) => ({ ...ed, annotations: [...ed.annotations, item] }));
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    if (annotateTool === 'rect') {
      rectStartRef.current = pt;
      return;
    }

    // Pen or Highlighter
    const newItem: AnnotationItem = {
      id: generateId('ann'),
      type: annotateTool,
      color: annotateTool === 'highlighter' ? annotateColor : annotateColor,
      strokeWidth: annotateTool === 'highlighter' ? annotateSize * 4.2 : annotateSize,
      opacity: annotateTool === 'highlighter' ? 0.36 : 1,
      points: [pt],
    };
    activeStrokeRef.current = newItem;
    updateActivePageEdits((ed) => ({ ...ed, annotations: [...ed.annotations, newItem] }));
  };

  const handleAnnotatePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeStrokeRef.current) return;
    const pt = getNormalizedPointOnOverlay(e, e.currentTarget);
    const strokeId = activeStrokeRef.current.id;
    activeStrokeRef.current = {
      ...activeStrokeRef.current,
      points: [...(activeStrokeRef.current.points ?? []), pt],
    };
    const updatedStroke = activeStrokeRef.current;
    updateActivePageEdits(
      (ed) => ({
        ...ed,
        annotations: ed.annotations.map((a) => (a.id === strokeId ? updatedStroke : a)),
      }),
      false,
    );
  };

  const handleAnnotatePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (annotateTool === 'rect' && rectStartRef.current) {
      const end = getNormalizedPointOnOverlay(e, e.currentTarget);
      const start = rectStartRef.current;
      rectStartRef.current = null;
      const rw = Math.abs(end.x - start.x);
      const rh = Math.abs(end.y - start.y);
      if (rw > 0.02 && rh > 0.02) {
        const rectItem: AnnotationItem = {
          id: generateId('ann'),
          type: 'rect',
          color: annotateColor,
          strokeWidth: annotateSize,
          opacity: 1,
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: rw,
          height: rh,
        };
        updateActivePageEdits((ed) => ({ ...ed, annotations: [...ed.annotations, rectItem] }));
      }
    }
    activeStrokeRef.current = null;
  };

  // Multi-page operations
  const handleAddPagesFromFiles = async (files: File[]) => {
    setAddPagesError(null);
    setAddPagesHeic(false);
    const validation = await validateImageFilesWithSignatures(files);
    if (validation.heic.length > 0) {
      setAddPagesHeic(true);
      onNotify('warning', t.validation.heicTitle);
    }
    if (validation.invalidSignature.length > 0) {
      setAddPagesError(t.validation.invalidImageSignature);
      onNotify('error', t.validation.invalidImageSignature);
    }
    if (validation.unsupported.length > 0) {
      const msg = formatTranslation(t.common.unsupportedImagesSkipped, {
        count: validation.unsupported.length,
      });
      setAddPagesError((prev) => (prev ? `${prev} ${msg}` : msg));
      onNotify('error', msg);
    }
    if (validation.tooLarge.length > 0) {
      const msg = formatTranslation(t.common.tooLargeImagesSkipped, {
        count: validation.tooLarge.length,
        max: MAX_IMAGE_FILE_MB,
      });
      setAddPagesError((prev) => (prev ? `${prev} ${msg}` : msg));
      onNotify('warning', msg);
    }
    if (validation.accepted.length === 0) return;

    try {
      const added: ScannedPage[] = [];
      for (const file of validation.accepted) {
        const res = await processUploadedImageFile(file);
        if (res.wasResized && res.originalWidth && res.originalHeight) {
          onNotify(
            'info',
            formatTranslation(t.validation.resizedToCanvasLimit, {
              w: res.width,
              h: res.height,
              ow: res.originalWidth,
              oh: res.originalHeight,
            }),
          );
        }
        added.push({
          id: generateId('page'),
          originalDataUrl: res.originalDataUrl,
          thumbnailDataUrl: res.thumbnailDataUrl,
          width: res.width,
          height: res.height,
          edits: {
            ...DEFAULT_EDIT_STATE,
            adjustments: { ...DEFAULT_ADJUSTMENTS },
            cropQuad: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
            annotations: [],
          },
          sourceMime: file.type || undefined,
          sourceBytes: file.size,
          createdAt: Date.now(),
        });
      }
      commitDocChange((prev) => ({ ...prev, pages: [...prev.pages, ...added] }));
      setActivePageId(added[0].id);
      setAddPagesOpen(false);
    } catch {
      onNotify('error', t.common.error);
    }
  };

  const handleDuplicatePage = (pageId: string) => {
    commitDocChange((prev) => {
      const idx = prev.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return prev;
      const src = prev.pages[idx];
      const dup: ScannedPage = {
        ...src,
        id: generateId('page'),
        edits: {
          ...src.edits,
          adjustments: { ...src.edits.adjustments },
          cropQuad: src.edits.cropQuad.map((p) => ({ ...p })) as CropQuad,
          annotations: src.edits.annotations.map((a) => ({ ...a })),
        },
        createdAt: Date.now(),
      };
      const pages = [...prev.pages];
      pages.splice(idx + 1, 0, dup);
      setActivePageId(dup.id);
      return { ...prev, pages };
    });
  };

  const handleDeletePage = (pageId: string) => {
    if (doc.pages.length <= 1) {
      onNotify('warning', t.editor.cannotDeleteLastPage);
      return;
    }
    commitDocChange((prev) => {
      const remaining = prev.pages.filter((p) => p.id !== pageId);
      if (activePageId === pageId && remaining.length > 0) {
        setActivePageId(remaining[0].id);
      }
      return { ...prev, pages: remaining };
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(pageId);
      return next;
    });
  };

  const handleReorderDrop = (targetPageId: string) => {
    const srcId = dragPageIdRef.current;
    dragPageIdRef.current = null;
    if (!srcId || srcId === targetPageId) return;
    commitDocChange((prev) => {
      const pages = [...prev.pages];
      const fromIdx = pages.findIndex((p) => p.id === srcId);
      const toIdx = pages.findIndex((p) => p.id === targetPageId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const [moved] = pages.splice(fromIdx, 1);
      pages.splice(toIdx, 0, moved);
      return { ...prev, pages };
    });
  };

  const handleApplyFilterToSelected = () => {
    if (!activePage || selectedIds.size === 0) return;
    commitDocChange((prev) => ({
      ...prev,
      pages: prev.pages.map((p) =>
        selectedIds.has(p.id)
          ? {
              ...p,
              edits: {
                ...p.edits,
                filter: activePage.edits.filter,
                adjustments: { ...activePage.edits.adjustments },
              },
            }
          : p,
      ),
    }));
    onNotify('success', t.editor.appliedToPages);
  };

  const handleExportPdf = async (settings: PdfExportSettings) => {
    setExportingPdf(true);
    try {
      const { exportPagesToPdfBytes } = await import('../utils/pdfEngine');
      const { sanitizeFilename } = await import('../utils/pdfUtils');
      const pagesToExport =
        settings.selectedOnly && selectedIds.size > 0
          ? doc.pages.filter((p) => selectedIds.has(p.id))
          : doc.pages;
      const bytes = await exportPagesToPdfBytes(
        pagesToExport,
        settings,
        (cur, tot) => setExportProgress(`${cur}/${tot}`),
      );
      const safeName = sanitizeFilename(settings.title || doc.name, 'document');
      setPdfExportSource({
        kind: 'file',
        blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        fileName: `${safeName}.pdf`,
        mimeType: 'application/pdf',
        fileLabel: 'PDF',
      });
      setPdfExportDialogOpen(true);
      onNotify('success', t.pdfExport.exportSuccess);
      setExportOpen(false);
    } catch {
      onNotify('error', t.pdfExport.exportError);
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      setViewportSize({
        w: Math.max(120, el.clientWidth - padX),
        h: Math.max(120, el.clientHeight - padY),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!activePage) return null;

  const fitScale = Math.min(
    viewportSize.w / Math.max(1, canvasDims.w),
    viewportSize.h / Math.max(1, canvasDims.h),
    1.5,
  );
  const frameWidth =
    zoom === 'fit'
      ? Math.max(60, Math.floor(canvasDims.w * fitScale))
      : Math.max(60, Math.round(canvasDims.w * zoom));
  const frameHeight =
    zoom === 'fit'
      ? Math.max(60, Math.floor(canvasDims.h * fitScale))
      : Math.max(60, Math.round(canvasDims.h * zoom));

  const togglePageSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-slate-100 dark:bg-slate-950">

      {/* Top Toolbar */}
      <header className="shrink-0 h-14 px-3 sm:px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={async () => {
              if (saveState === 'dirty') await onSaveDocument(doc);
              onBack();
            }}
            aria-label={t.common.back}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <input
            type="text"
            value={doc.name}
            onChange={(e) =>
              commitDocChange((prev) => ({ ...prev, name: e.target.value }), false)
            }
            placeholder={t.editor.docNamePlaceholder}
            aria-label={t.editor.docNamePlaceholder}
            className="min-w-0 flex-1 max-w-xs px-2 py-1 text-sm font-semibold rounded-md bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600/30 text-slate-900 dark:text-slate-100 truncate"
          />

          <span className="hidden lg:inline-flex text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
            {saveState === 'saving'
              ? t.common.saving
              : saveState === 'dirty'
                ? t.editor.unsavedChanges
                : t.editor.savedIndicator}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title={`${t.common.undo} (Ctrl+Z)`}
            aria-label={t.common.undo}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title={`${t.common.redo} (Ctrl+Shift+Z)`}
            aria-label={t.common.redo}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            title={t.editor.resetPage}
            aria-label={t.editor.resetPage}
            className="hidden sm:inline-flex p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleManualSave}
            className="hidden sm:inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{t.common.save}</span>
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>{t.editor.exportPdf}</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-label={t.scanner.review.more}
            aria-haspopup="menu"
            aria-expanded={mobileMenuOpen}
            className="inline-flex sm:hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <EllipsisVertical className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setSaveImageOpen(true)}
            title={t.scanner.save.saveImage}
            aria-label={t.scanner.save.saveImage}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 sm:px-3.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.scanner.save.saveImage}</span>
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="sm:hidden fixed inset-0 z-40" onClick={() => setMobileMenuOpen(false)}>
          <div
            role="menu"
            aria-label={t.scanner.review.more}
            onClick={(e) => e.stopPropagation()}
            className="absolute right-3 top-14 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-1.5"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMobileMenuOpen(false);
                void handleManualSave();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-3 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span>{t.common.save}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMobileMenuOpen(false);
                setExportOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-3 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span>{t.editor.exportPdf}</span>
            </button>
          </div>
        </div>
      )}

      {/* 3-Column Editor Workspace (with bottom toolbar on mobile/tablet) */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* LEFT SIDEBAR: Page Thumbnails */}
        <aside
          className={`${
            showMobilePages ? 'fixed inset-x-0 bottom-0 top-14 z-40 flex pb-safe' : 'hidden lg:flex'
          } lg:static lg:w-56 shrink-0 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-2xl lg:shadow-none`}
        >
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {t.editor.pagesPanel} ({doc.pages.length})
            </span>
            <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setAddPagesError(null);
                setAddPagesHeic(false);
                setAddPagesOpen(true);
              }}
              className="inline-flex min-h-9 items-center gap-1 px-2 py-1 text-xs font-medium rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.common.add}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowMobilePages(false)}
              aria-label={t.common.close}
              className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
            </div>
          </div>

          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1 text-[11px]">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.size === doc.pages.length
                    ? new Set()
                    : new Set(doc.pages.map((p) => p.id)),
                )
              }
              className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium"
            >
              {selectedIds.size === doc.pages.length ? t.common.deselectAll : t.common.selectAll}
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={handleApplyFilterToSelected}
                className="text-blue-600 dark:text-blue-400 font-medium hover:underline truncate"
              >
                {t.editor.applyToSelected} ({selectedIds.size})
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto cj-scroll p-3 space-y-3">
            {doc.pages.map((page, idx) => {
              const isActive = page.id === activePage.id;
              const isSelected = selectedIds.has(page.id);
              return (
                <div
                  key={page.id}
                  draggable
                  onDragStart={() => {
                    dragPageIdRef.current = page.id;
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleReorderDrop(page.id)}
                  className={`rounded-xl border transition-colors overflow-hidden bg-slate-50 dark:bg-slate-800/70 ${
                    isActive
                      ? 'border-blue-600 ring-2 ring-blue-600/20'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePageId(page.id);
                        setShowMobilePages(false);
                      }}
                      className="block w-full aspect-[3/4] overflow-hidden bg-white dark:bg-slate-950"
                    >
                      <img
                        src={page.thumbnailDataUrl}
                        alt={`${t.common.page} ${idx + 1}`}
                        className="w-full h-full object-contain"
                      />
                    </button>

                    <label className="absolute top-1.5 left-1.5 flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => togglePageSelection(page.id)}
                        aria-label={`Select page ${idx + 1}`}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </label>

                    <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-mono tabular-nums rounded bg-slate-900/75 text-white">
                      {idx + 1}
                    </span>
                    <span
                      title={t.editor.dragReorderHint}
                      className="absolute top-1.5 right-1.5 p-0.5 rounded bg-slate-900/45 text-white cursor-grab"
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  <div className="px-1.5 py-1 flex items-center justify-between border-t border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePageId(page.id);
                        commitDocChange((prev) => ({
                          ...prev,
                          pages: prev.pages.map((p) =>
                            p.id === page.id
                              ? {
                                  ...p,
                                  edits: { ...p.edits, rotation: (p.edits.rotation + 90) % 360 },
                                }
                              : p,
                          ),
                        }));
                      }}
                      aria-label={t.editor.rotatePage}
                      title={t.editor.rotatePage}
                      className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicatePage(page.id)}
                      aria-label={t.editor.duplicatePage}
                      title={t.editor.duplicatePage}
                      className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePageId(page.id)}
                      aria-label={t.editor.deletePage}
                      title={t.editor.deletePage}
                      className="p-1 text-slate-500 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* CENTER WORKSPACE: Canvas Preview */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-slate-200/70 dark:bg-slate-950">
          {/* Canvas Viewport */}
          <div
            ref={viewportRef}
            onTouchStart={(e) => {
              if (cropEditing || compareMode || (rightTab === 'annotate' && annotateTool !== 'view')) return;
              touchSwipeStartX.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchSwipeStartX.current === null || doc.pages.length <= 1) return;
              const endX = e.changedTouches[0]?.clientX ?? touchSwipeStartX.current;
              const dx = endX - touchSwipeStartX.current;
              touchSwipeStartX.current = null;
              if (Math.abs(dx) < 60) return;
              const idx = doc.pages.findIndex((p) => p.id === activePage.id);
              if (dx < 0 && idx < doc.pages.length - 1) setActivePageId(doc.pages[idx + 1].id);
              if (dx > 0 && idx > 0) setActivePageId(doc.pages[idx - 1].id);
            }}
            className="flex-1 overflow-auto cj-scroll flex items-center justify-center p-3 sm:p-6 min-h-0"
          >
            <div
              ref={previewContainerRef}
              className="relative shadow-xl bg-white select-none shrink-0"
              style={{ width: `${frameWidth}px`, height: `${frameHeight}px` }}
            >
              <canvas
                ref={mainCanvasRef}
                data-testid="editor-main-canvas"
                className="block w-full h-full"
              />

              {/* Before / After Comparison Split */}
              {compareMode && !cropEditing && (
                <>
                  <div
                    className="absolute inset-0 overflow-hidden pointer-events-none"
                    style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                  >
                    <canvas
                      ref={originalCanvasRef}
                      className="block w-full h-full"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-blue-600 pointer-events-none"
                    style={{ left: `${compareSplit}%` }}
                  >
                    <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-blue-600 text-white shadow flex items-center justify-center text-[10px]">
                      ↔
                    </div>
                  </div>
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 text-[11px] font-medium rounded bg-slate-900/75 text-white pointer-events-none">
                    {t.editor.beforeLabel}
                  </span>
                  <span className="absolute top-2.5 right-2.5 px-2 py-0.5 text-[11px] font-medium rounded bg-blue-600/90 text-white pointer-events-none">
                    {t.editor.afterLabel}
                  </span>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={compareSplit}
                    aria-label={t.common.comparisonSplit}
                    onChange={(e) => setCompareSplit(Number(e.target.value))}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                  />
                </>
              )}

              {/* Interactive Perspective Crop Overlay (4 corners + 4 middle edges + center move) */}
              {cropEditing && (() => {
                const quad = activePage.edits.cropQuad;
                const edgeMids = getQuadEdgeMidpoints(quad);
                const center = getQuadCentroid(quad);
                const edgePairs: Array<[number, number]> = [
                  [0, 1],
                  [1, 2],
                  [2, 3],
                  [3, 0],
                ];
                const edgeLabels = ['Top', 'Right', 'Bottom', 'Left'];
                const quadPath = `M ${quad[0].x * 100} ${quad[0].y * 100} L ${quad[1].x * 100} ${quad[1].y * 100} L ${quad[2].x * 100} ${quad[2].y * 100} L ${quad[3].x * 100} ${quad[3].y * 100} Z`;
                const maskPath = `M 0 0 H 100 V 100 H 0 Z ${quadPath}`;

                return (
                  <div
                    data-testid="crop-overlay"
                    className="absolute inset-0 touch-none select-none"
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={() => setCropDrag(null)}
                    onPointerCancel={() => setCropDrag(null)}
                  >
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      {/* Subtle dark overlay outside selected crop quad */}
                      <path
                        d={maskPath}
                        fill="rgba(15, 23, 42, 0.52)"
                        fillRule="evenodd"
                      />
                      {/* Crisp high-contrast quad boundary */}
                      <path
                        d={quadPath}
                        fill="rgba(37, 99, 235, 0.08)"
                        stroke="#ffffff"
                        strokeWidth="3.2"
                        strokeOpacity="0.9"
                        vectorEffect="non-scaling-stroke"
                      />
                      <path
                        d={quadPath}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>

                    {/* Draggable Center Movement Control */}
                    <button
                      type="button"
                      data-testid="crop-handle-center"
                      aria-label={t.editor.crop.centerHandle}
                      title={t.editor.crop.centerHandle}
                      className="absolute w-12 h-12 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center cursor-move focus:outline-none group"
                      style={{ left: `${center.x * 100}%`, top: `${center.y * 100}%` }}
                      onPointerDown={(e) => beginCropDrag(e, 'center', 0)}
                    >
                      <span className="w-8 h-8 rounded-full bg-slate-900/55 border border-white/90 text-white shadow-md flex items-center justify-center group-hover:bg-blue-600 group-hover:scale-105 transition-all pointer-events-none">
                        <Move className="w-4 h-4" />
                      </span>
                    </button>

                    {/* 4 Draggable Middle-Edge Handles */}
                    {edgeMids.map((mid, idx) => {
                      const [iA, iB] = edgePairs[idx];
                      const pA = quad[iA];
                      const pB = quad[iB];
                      const angleDeg =
                        (Math.atan2(
                          (pB.y - pA.y) * frameHeight,
                          (pB.x - pA.x) * frameWidth,
                        ) *
                          180) /
                        Math.PI;
                      const isHorizEdge = idx === 0 || idx === 2;
                      return (
                        <button
                          key={`edge-${idx}`}
                          type="button"
                          data-testid={`crop-handle-edge-${idx}`}
                          aria-label={`${edgeLabels[idx]} edge handle`}
                          className={`absolute w-11 h-11 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center focus:outline-none group ${
                            isHorizEdge ? 'cursor-ns-resize' : 'cursor-ew-resize'
                          }`}
                          style={{ left: `${mid.x * 100}%`, top: `${mid.y * 100}%` }}
                          onPointerDown={(e) => beginCropDrag(e, 'edge', idx)}
                        >
                          <span
                            className="w-6 h-2 rounded-full bg-white border-[1.5px] border-blue-600 shadow-md group-hover:scale-110 transition-transform pointer-events-none"
                            style={{ transform: `rotate(${angleDeg}deg)` }}
                          />
                        </button>
                      );
                    })}

                    {/* 4 Draggable Corner Handles (small visible ring, large 44px touch target) */}
                    {quad.map((p, idx) => (
                      <button
                        key={`corner-${idx}`}
                        type="button"
                        data-testid={`crop-handle-corner-${idx}`}
                        aria-label={`Crop corner ${idx + 1}`}
                        className="absolute w-11 h-11 -translate-x-1/2 -translate-y-1/2 cursor-move flex items-center justify-center focus:outline-none group"
                        style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                        onPointerDown={(e) => beginCropDrag(e, 'corner', idx)}
                      >
                        <span className="w-5 h-5 rounded-full bg-white border-[2.5px] border-blue-600 shadow-md flex items-center justify-center group-hover:scale-115 group-focus:ring-2 group-focus:ring-blue-400 transition-transform pointer-events-none">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })()}

              {/* Annotation Interactive Layer */}
              {!cropEditing && rightTab === 'annotate' && annotateTool !== 'view' && (
                <div
                  className={`absolute inset-0 touch-none ${
                    annotateTool === 'eraser'
                      ? 'cursor-cell'
                      : annotateTool === 'text' || annotateTool === 'signature'
                        ? 'cursor-copy'
                        : 'cursor-crosshair'
                  }`}
                  onPointerDown={handleAnnotatePointerDown}
                  onPointerMove={handleAnnotatePointerMove}
                  onPointerUp={handleAnnotatePointerUp}
                  onPointerCancel={handleAnnotatePointerUp}
                />
              )}

              {rendering && (
                <div className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-slate-900/70 text-white pointer-events-none">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </div>
              )}
            </div>
          </div>

          {/* Compact Crop Action & Mobile Zoom Bar (visible whenever cropEditing is active) */}
          {cropEditing && (
            <div
              data-testid="crop-action-toolbar"
              className="shrink-0 px-3 sm:px-4 py-2 bg-slate-900 text-white border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAutoDetect(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 font-medium whitespace-nowrap"
                >
                  {t.editor.crop.autoCrop}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateActivePageEdits((e) => ({
                      ...e,
                      cropPreset: 'free',
                      cropQuad: [
                        { x: 0, y: 0 },
                        { x: 1, y: 0 },
                        { x: 1, y: 1 },
                        { x: 0, y: 1 },
                      ],
                    }));
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 font-medium whitespace-nowrap"
                >
                  {t.editor.crop.all}
                </button>
                <div className="flex items-center gap-0.5 ml-1 lg:hidden">
                  <button
                    type="button"
                    aria-label={t.editor.zoomOut}
                    onClick={() =>
                      setZoom((z) => clamp((z === 'fit' ? 1 : z) - 0.2, 0.35, 2.5))
                    }
                    className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom('fit')}
                    className="px-1.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 font-mono text-[11px]"
                  >
                    {zoom === 'fit' ? t.editor.fitScreen : `${Math.round(zoom * 100)}%`}
                  </button>
                  <button
                    type="button"
                    aria-label={t.editor.zoomIn}
                    onClick={() =>
                      setZoom((z) => clamp((z === 'fit' ? 1 : z) + 0.2, 0.35, 2.5))
                    }
                    className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={cancelCropEditing}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium whitespace-nowrap"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  onClick={applyCropEditing}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{t.editor.crop.apply}</span>
                </button>
              </div>
            </div>
          )}

          {/* Bottom Zoom & Compare Bar (desktop) */}
          <div className="hidden lg:flex shrink-0 px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 items-center justify-between gap-2 text-xs">
            <span className="text-slate-400 dark:text-slate-500 truncate">
              {cropEditing ? t.editor.dragHint : t.editor.shortcutsHint}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => clamp((z === 'fit' ? 1 : z) - 0.15, 0.35, 2.5))
                }
                aria-label={t.editor.zoomOut}
                title={t.editor.zoomOut}
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom('fit')}
                title={t.editor.fitScreen}
                className={`px-2 py-1 rounded-md font-medium ${
                  zoom === 'fit'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <Maximize2 className="w-3 h-3" />
                  {t.editor.fitScreen}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                title={t.editor.actualSize}
                className={`px-2 py-1 rounded-md font-mono tabular-nums font-medium ${
                  zoom === 1
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {zoom === 'fit' ? t.editor.actualSize : `${Math.round(zoom * 100)}%`}
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => clamp((z === 'fit' ? 1 : z) + 0.15, 0.35, 2.5))
                }
                aria-label={t.editor.zoomIn}
                title={t.editor.zoomIn}
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1" />

              <button
                type="button"
                onClick={() => setCompareMode((v) => !v)}
                title={t.editor.beforeAfter}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium ${
                  compareMode
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>{t.editor.beforeAfter}</span>
              </button>
            </div>
          </div>

          {/* Mobile / Tablet Bottom Editor Navigation Toolbar */}
          <nav className="lg:hidden shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 pb-safe">
            <div className="grid grid-cols-6 h-14">
              <button
                type="button"
                onClick={() => {
                  setShowMobilePages((v) => !v);
                  setShowMobileTools(false);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  showMobilePages ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Layers className="w-5 h-5" />
                <span className="truncate max-w-full px-0.5 leading-tight">{t.editor.pagesPanel}</span>
              </button>
              {(
                [
                  { id: 'filters', icon: Sparkles, label: t.editor.tabs.filters },
                  { id: 'adjust', icon: SlidersHorizontal, label: t.editor.tabs.adjust },
                  { id: 'crop', icon: Crop, label: t.editor.tabs.crop },
                  { id: 'annotate', icon: PenTool, label: t.editor.tabs.annotate },
                ] as const
              ).map(({ id, icon: Icon, label }) => {
                const active = showMobileTools && rightTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setRightTab(id);
                      if (id !== 'crop') setCropEditing(false);
                      setShowMobilePages(false);
                      setShowMobileTools((prev) => (rightTab === id ? !prev : true));
                    }}
                    className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                      active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="truncate max-w-full px-0.5 leading-tight">{label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setShowMobileTools(false);
                  setShowMobilePages(false);
                  setCompareMode((v) => !v);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  compareMode ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Columns2 className="w-5 h-5" />
                <span className="truncate max-w-full px-0.5 leading-tight">{t.editor.beforeAfter}</span>
              </button>
            </div>
          </nav>
        </main>

        {/* RIGHT SIDEBAR: Clean & Enhance Filters, Adjustments, Crop, Annotations */}
        <aside
          className={`${
            showMobileTools ? 'fixed inset-x-0 bottom-0 max-h-[62vh] rounded-t-2xl z-40 flex pb-safe shadow-2xl' : 'hidden lg:flex'
          } lg:static lg:max-h-none lg:rounded-none lg:shadow-none lg:w-80 shrink-0 flex-col bg-white dark:bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800`}
        >
          {/* Mobile sheet header */}
          <div className="lg:hidden px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {t.editor.tabs[rightTab]}
            </span>
            <button
              type="button"
              onClick={() => setShowMobileTools(false)}
              className="inline-flex min-h-9 items-center gap-1 rounded-md bg-slate-100 px-3 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <span>{t.common.done}</span>
            </button>
          </div>
          {/* Inspector Tabs */}
          <div className="grid grid-cols-4 border-b border-slate-200 dark:border-slate-800">
            {(
              [
                { id: 'filters', icon: Sparkles, label: t.editor.tabs.filters },
                { id: 'adjust', icon: SlidersHorizontal, label: t.editor.tabs.adjust },
                { id: 'crop', icon: Crop, label: t.editor.tabs.crop },
                { id: 'annotate', icon: PenTool, label: t.editor.tabs.annotate },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setRightTab(id);
                  if (id !== 'crop') setCropEditing(false);
                }}
                className={`flex flex-col items-center gap-1 py-2.5 px-1 text-[11px] font-medium border-b-2 transition-colors ${
                  rightTab === id
                    ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-full">{label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto cj-scroll p-4 space-y-4">
            {/* TAB: FILTERS */}
            {rightTab === 'filters' && (
              <div className="grid grid-cols-2 gap-2">
                {FILTER_ORDER.map((preset) => {
                  const active = activePage.edits.filter === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateActivePageEdits((e) => ({ ...e, filter: preset }))}
                      className={`px-3 py-2.5 text-xs font-medium text-left rounded-lg border transition-colors flex items-center justify-between gap-1 ${
                        active
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate">{t.editor.filters[preset]}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {/* TAB: ADJUSTMENTS */}
            {rightTab === 'adjust' && (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      updateActivePageEdits((e) => ({
                        ...e,
                        adjustments: { ...DEFAULT_ADJUSTMENTS },
                      }))
                    }
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {t.editor.adjustments.resetAdjustments}
                  </button>
                </div>

                {ADJUSTMENT_SPECS.map((spec) => {
                  const val = activePage.edits.adjustments[spec.key] ?? DEFAULT_ADJUSTMENTS[spec.key] ?? 0;
                  const defVal = DEFAULT_ADJUSTMENTS[spec.key] ?? 0;
                  const changed = Math.abs(val - defVal) > 0.001;
                  return (
                    <div key={spec.key}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {t.editor.adjustments[spec.key]}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {spec.key === 'gamma' ? val.toFixed(2) : Math.round(val)}
                          </span>
                          {changed && (
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePageEdits((e) => ({
                                  ...e,
                                  adjustments: { ...e.adjustments, [spec.key]: defVal },
                                }))
                              }
                              aria-label={`${t.editor.adjustments.resetItem} ${t.editor.adjustments[spec.key]}`}
                              className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              {t.editor.adjustments.resetItem}
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="range"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        value={val}
                        aria-label={t.editor.adjustments[spec.key]}
                        onChange={(e) => {
                          const num = Number(e.target.value);
                          updateActivePageEdits(
                            (ed) => ({
                              ...ed,
                              adjustments: { ...ed.adjustments, [spec.key]: num },
                            }),
                            false,
                          );
                        }}
                        className="w-full cj-slider"
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* TAB: CROP & PERSPECTIVE */}
            {rightTab === 'crop' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleAutoDetect(false)}
                    title={t.editor.crop.autoDetect}
                    className="py-2.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                  >
                    {t.editor.crop.autoDetect}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAutoDetect(true)}
                    title={t.editor.crop.autoCrop}
                    className="py-2.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 transition-colors"
                  >
                    {t.editor.crop.autoCrop}
                  </button>
                </div>

                {detectBanner && (
                  <div
                    data-testid="crop-detect-banner"
                    data-status={detectBanner.status}
                    className={`p-2.5 rounded-lg text-xs border leading-relaxed ${
                      detectBanner.status === 'detected'
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                        : detectBanner.status === 'multiple'
                          ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <p className="font-medium">
                      {detectBanner.status === 'detected'
                        ? `${t.editor.crop.autoDetected} (${Math.round(detectBanner.confidence * 100)}%)`
                        : detectBanner.status === 'multiple'
                          ? t.editor.crop.multipleDetected
                          : t.editor.crop.autoDetectFallback}
                    </p>
                    {Math.abs(detectBanner.suggestedAngleDeg) >= 0.5 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateActivePageEdits((e) => ({
                            ...e,
                            straighten: detectBanner.suggestedAngleDeg,
                          }))
                        }
                        className="mt-1 underline font-medium"
                      >
                        {t.editor.crop.applyTiltHint} ({detectBanner.suggestedAngleDeg > 0 ? '+' : ''}
                        {detectBanner.suggestedAngleDeg}°)
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={enterCropEditing}
                    className={`py-2 text-xs font-medium rounded-lg border ${
                      cropEditing
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {t.editor.crop.editCrop}
                  </button>
                  <button
                    type="button"
                    onClick={applyCropEditing}
                    className="py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                  >
                    {t.editor.crop.perspectiveCorrect}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCropEditing(false);
                    setDetectBanner(null);
                    updateActivePageEdits((e) => ({
                      ...e,
                      cropApplied: false,
                      cropPreset: 'free',
                      cropQuad: [
                        { x: 0, y: 0 },
                        { x: 1, y: 0 },
                        { x: 1, y: 1 },
                        { x: 0, y: 1 },
                      ],
                    }));
                  }}
                  className="w-full py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.editor.crop.fullImage}
                </button>

                <div>
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                    {t.editor.crop.presets}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['free', 'a4', 'a5', 'letter', 'custom'] as CropPreset[]).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          const quad = getPresetCropQuad(
                            preset,
                            activePage.width,
                            activePage.height,
                          );
                          setCropEditing(true);
                          updateActivePageEdits((e) => ({
                            ...e,
                            cropPreset: preset,
                            cropQuad: quad,
                            cropApplied: false,
                          }));
                        }}
                        className={`py-1.5 text-xs font-medium rounded-md border ${
                          activePage.edits.cropPreset === preset
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {t.editor.crop[preset]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {t.editor.crop.straighten}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {activePage.edits.straighten.toFixed(1)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-15}
                    max={15}
                    step={0.5}
                    value={activePage.edits.straighten}
                    onChange={(e) =>
                      updateActivePageEdits(
                        (ed) => ({ ...ed, straighten: Number(e.target.value) }),
                        false,
                      )
                    }
                    className="w-full cj-slider"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                    {t.editor.crop.rotate}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {[90, 180, 270].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() =>
                          updateActivePageEdits((e) => ({
                            ...e,
                            rotation: (e.rotation + deg) % 360,
                          }))
                        }
                        className="py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>

                {/* Flip Horizontal / Vertical & Background Color */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateActivePageEdits((e) => ({ ...e, flipH: !e.flipH }))
                    }
                    className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg border ${
                      activePage.edits.flipH
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>{t.editor.crop.flipH}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateActivePageEdits((e) => ({ ...e, flipV: !e.flipV }))
                    }
                    className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg border ${
                      activePage.edits.flipV
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                    <span>{t.editor.crop.flipV}</span>
                  </button>
                </div>

                <label className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>{t.editor.crop.bgColor}</span>
                  <input
                    type="color"
                    value={activePage.edits.backgroundColor || '#ffffff'}
                    onChange={(e) =>
                      updateActivePageEdits((ed) => ({ ...ed, backgroundColor: e.target.value }))
                    }
                    className="w-8 h-7 rounded cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setCropEditing(false);
                    setDetectBanner(null);
                    updateActivePageEdits((e) => ({
                      ...e,
                      cropApplied: false,
                      straighten: 0,
                      flipH: false,
                      flipV: false,
                      cropPreset: 'free',
                      cropQuad: [
                        { x: 0, y: 0 },
                        { x: 1, y: 0 },
                        { x: 1, y: 1 },
                        { x: 0, y: 1 },
                      ],
                    }));
                  }}
                  className="w-full py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.editor.crop.resetCrop}
                </button>
              </div>
            )}

            {/* TAB: ANNOTATE & SIGNATURE */}
            {rightTab === 'annotate' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'view', icon: MousePointer2, label: t.editor.annotate.select },
                      { id: 'pen', icon: PenTool, label: t.editor.annotate.pen },
                      { id: 'highlighter', icon: Highlighter, label: t.editor.annotate.highlighter },
                      { id: 'eraser', icon: Eraser, label: t.editor.annotate.eraser },
                      { id: 'text', icon: Type, label: t.editor.annotate.text },
                      { id: 'rect', icon: Square, label: t.editor.annotate.rect },
                    ] as const
                  ).map(({ id, icon: Icon, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAnnotateTool(id)}
                      className={`flex flex-col items-center gap-1 py-2 px-1 text-[11px] font-medium rounded-lg border ${
                        annotateTool === id
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {/* Color & Size */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {ANNOTATE_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${c}`}
                        onClick={() => setAnnotateColor(c)}
                        className={`w-6 h-6 rounded-full border-2 ${
                          annotateColor === c ? 'border-blue-600 scale-110' : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {annotateSize}px
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={14}
                  value={annotateSize}
                  onChange={(e) => setAnnotateSize(Number(e.target.value))}
                  className="w-full cj-slider"
                />

                {annotateTool === 'text' && (
                  <div className="space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                    <input
                      type="text"
                      value={pendingText}
                      onChange={(e) => setPendingText(e.target.value)}
                      placeholder={t.editor.annotate.textPrompt}
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t.editor.annotate.tapToPlaceText}
                    </p>
                  </div>
                )}

                {/* Watermark helper */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    {t.editor.annotate.watermark}
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={watermarkText}
                      onChange={(e) => setWatermarkText(e.target.value)}
                      placeholder={t.editor.annotate.watermarkPlaceholder}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={!watermarkText.trim()}
                      onClick={() => {
                        const wm: AnnotationItem = {
                          id: generateId('wm'),
                          type: 'watermark',
                          color: annotateColor,
                          strokeWidth: 1,
                          opacity: 0.18,
                          text: watermarkText.trim(),
                          fontSize: 66,
                          rotation: -32,
                        };
                        updateActivePageEdits((ed) => ({
                          ...ed,
                          annotations: [...ed.annotations, wm],
                        }));
                        setWatermarkText('');
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 whitespace-nowrap"
                    >
                      {t.common.add}
                    </button>
                  </div>
                </div>

                {/* Signatures */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {t.editor.annotate.savedSignatures}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSigModalOpen(true)}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {t.editor.annotate.createSignature}
                    </button>
                  </div>

                  {signatures.length === 0 ? (
                    <p className="text-xs text-slate-400">{t.editor.annotate.noSignatures}</p>
                  ) : (
                    <div className="space-y-2">
                      {signatures.map((sig) => (
                        <div
                          key={sig.id}
                          className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <img
                            src={sig.dataUrl}
                            alt={sig.name}
                            className="h-8 w-16 object-contain bg-white rounded border border-slate-100 shrink-0"
                          />
                          <span className="text-xs text-slate-700 dark:text-slate-200 truncate flex-1">
                            {sig.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSigId(sig.id);
                              setAnnotateTool('signature');
                              onNotify('info', t.editor.annotate.tapToPlaceSig);
                            }}
                            className="px-2 py-1 text-[11px] font-medium rounded bg-blue-600 text-white"
                          >
                            {t.editor.annotate.insertSignature}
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
                  )}
                </div>

                {activePage.edits.annotations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateActivePageEdits((ed) => ({ ...ed, annotations: [] }))}
                    className="w-full py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    {t.editor.annotate.clearAnnotations}
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Modals */}
      <SignatureModal
        open={sigModalOpen}
        t={t}
        onClose={() => setSigModalOpen(false)}
        onSaveAndInsert={async (sig) => {
          await onSaveSignature(sig);
          setActiveSigId(sig.id);
          setSigModalOpen(false);
          const placed: AnnotationItem = {
            id: generateId('ann'),
            type: 'signature',
            color: '#0f172a',
            strokeWidth: 1,
            opacity: 0.95,
            x: 0.62,
            y: 0.78,
            width: 0.28,
            dataUrl: sig.dataUrl,
          };
          updateActivePageEdits((ed) => ({ ...ed, annotations: [...ed.annotations, placed] }));
        }}
      />

      <SaveImageModal
        open={saveImageOpen}
        t={t}
        item={{
          originalDataUrl: activePage.originalDataUrl,
          originalWidth: activePage.width,
          originalHeight: activePage.height,
        }}
        edits={activePage.edits}
        pageIndex={Math.max(
          0,
          doc.pages.findIndex((p) => p.id === activePage.id),
        )}
        fileNameBase={doc.name}
        onClose={() => setSaveImageOpen(false)}
        onNotify={onNotify}
      />

      <PdfExportModal
        open={exportOpen}
        t={t}
        documentName={doc.name}
        totalPages={doc.pages.length}
        selectedCount={selectedIds.size}
        sourceTotalBytes={doc.sizeBytes}
        exporting={exportingPdf}
        progressText={exportProgress}
        onClose={() => setExportOpen(false)}
        onExport={handleExportPdf}
      />

      <ExportDialog
        open={pdfExportDialogOpen}
        t={t}
        source={pdfExportSource}
        onClose={() => setPdfExportDialogOpen(false)}
        onNotify={onNotify}
      />

      {addPagesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.common.add}
          onClick={() => setAddPagesOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.editor.pagesPanel} — {t.common.add}
              </h2>
              <button
                type="button"
                onClick={() => setAddPagesOpen(false)}
                aria-label={t.common.close}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <FileDropzone
              t={t}
              accept={SCAN_IMAGE_ACCEPT}
              multiple
              error={addPagesError}
              heicWarning={addPagesHeic}
              maxSizeMb={MAX_IMAGE_FILE_MB}
              title={t.dropzone.dropImages}
              subtitle={t.dropzone.acceptedImages}
              buttonLabel={t.common.add}
              onFilesSelected={handleAddPagesFromFiles}
              onDismissError={() => setAddPagesError(null)}
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeletePageId)}
        title={t.editor.deletePage}
        message={t.editor.deletePageConfirm}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        destructive
        onCancel={() => setConfirmDeletePageId(null)}
        onConfirm={() => {
          if (confirmDeletePageId) handleDeletePage(confirmDeletePageId);
          setConfirmDeletePageId(null);
        }}
      />

      <ConfirmDialog
        open={confirmResetOpen}
        title={t.editor.resetPage}
        message={t.editor.resetAllConfirm}
        confirmLabel={t.common.reset}
        cancelLabel={t.common.cancel}
        destructive
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          setCropEditing(false);
          updateActivePageEdits(() => ({
            ...DEFAULT_EDIT_STATE,
            adjustments: { ...DEFAULT_ADJUSTMENTS },
            cropQuad: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
            annotations: [],
          }));
          setConfirmResetOpen(false);
        }}
      />
    </div>
  );
}
