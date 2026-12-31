import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Camera as CameraIcon,
  CameraOff,
  Check,
  CircleHelp,
  FileStack,
  Hand,
  Images,
  Loader2,
  Lock,
  Palette,
  ScanEye,
  ScanLine,
  ScanSearch,
  ShieldAlert,
  SlidersHorizontal,
  SwitchCamera,
  Upload,
  X,
  Zap,
  ZapOff,
  ZoomIn,
} from 'lucide-react';
import { useCameraStream } from '../../hooks/useCameraStream';
import { useElementSize } from '../../hooks/useElementSize';
import { useLiveDocumentDetection } from '../../hooks/useLiveDocumentDetection';
import type { TranslationDict } from '../../i18n/translations';
import {
  FULL_QUAD,
  type AppLanguage,
  type CropQuad,
  type FilterPreset,
  type ScannedPage,
} from '../../types/scanner';
import { captureHighQualityFrame, captureStillDataUrl } from '../../utils/cameraUtils';
import { clamp } from '../../utils/geometry';
import {
  DETECTION_TIMING,
  mapQuadToObjectCover,
  type CameraGuidance,
} from '../../utils/liveDetection';
import { MAX_IMAGE_FILE_MB, SCAN_IMAGE_ACCEPT, validateImageFilesWithSignatures } from '../../utils/uploadValidation';
import { FileDropzone } from '../common/FileDropzone';
import { ReviewScanScreen, type ReviewShot } from '../review/ReviewScanScreen';
import { CameraHelpSheet, CameraFiltersSheet, CameraOptionsSheet, CameraPagesSheet, ConfirmSheet } from './CameraSheets';

type SheetKind = 'help' | 'filters' | 'options' | 'pages';

interface CameraScannerProps {
  t: TranslationDict;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  pages: ScannedPage[];
  onAddPage: (page: ScannedPage) => void;
  onReplacePages: (pages: ScannedPage[]) => void;
  onRemovePage: (id: string) => void;
  onClearPages: () => void;
  onFinish: (pages: ScannedPage[]) => void;
  onClose: () => void;
  onPickUpload: (files: File[]) => void;
  onUploadTab: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

const GUIDANCE_UI: Record<
  CameraGuidance,
  { icon: LucideIcon; outline: string; fill: string; chip: string }
> = {
  position: {
    icon: ScanLine,
    outline: '#93c5fd',
    fill: 'rgba(147, 197, 253, 0.08)',
    chip: 'border-white/15 bg-slate-950/60 text-white',
  },
  closer: {
    icon: ZoomIn,
    outline: '#fbbf24',
    fill: 'rgba(251, 191, 36, 0.10)',
    chip: 'border-amber-400/50 bg-amber-500/20 text-amber-50',
  },
  steady: {
    icon: Hand,
    outline: '#7dd3fc',
    fill: 'rgba(125, 211, 252, 0.10)',
    chip: 'border-sky-400/40 bg-sky-500/15 text-sky-50',
  },
  detected: {
    icon: ScanSearch,
    outline: '#60a5fa',
    fill: 'rgba(96, 165, 250, 0.12)',
    chip: 'border-blue-400/60 bg-blue-500/25 text-blue-50',
  },
  ready: {
    icon: Check,
    outline: '#34d399',
    fill: 'rgba(52, 211, 153, 0.14)',
    chip: 'border-emerald-400/60 bg-emerald-500/25 text-emerald-50',
  },
};

interface FocusRing {
  x: number;
  y: number;
  id: number;
}

/**
 * Full-screen document camera: live rear-camera preview, real-time edge
 * detection with outline + four corners, contextual guidance, shutter,
 * filters, flash/zoom/exposure controls and multi-page capture.
 */
export function CameraScanner({
  t,
  language,
  onChangeLanguage,
  pages,
  onAddPage,
  onReplacePages,
  onRemovePage,
  onClearPages,
  onFinish,
  onClose,
  onPickUpload,
  onUploadTab,
  onNotify,
}: CameraScannerProps) {
  const {
    videoRef,
    status,
    errorKind,
    facingMode,
    canSwitchCamera,
    torchSupported,
    flashMode,
    setFlashMode,
    cycleFlashMode,
    zoomRange,
    zoomValue,
    setZoomValue,
    exposureRange,
    exposureValue,
    setExposureValue,
    resolution,
    start,
    stop,
    switchCamera,
    focusAt,
    reportLuminance,
  } = useCameraStream();

  const [previewNode, previewSize] = useElementSize<HTMLDivElement>();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const capturingRef = useRef(false);
  const captureCooldownUntilRef = useRef(0);
  const focusTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const reviewTimerRef = useRef<number | null>(null);

  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [review, setReview] = useState<ReviewShot | null>(null);
  const [capturePreset, setCapturePreset] = useState<FilterPreset>('original');
  const [filterSource, setFilterSource] = useState<string | null>(null);
  const [autoCapture, setAutoCapture] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [flashVisible, setFlashVisible] = useState(false);
  const [focusRing, setFocusRing] = useState<FocusRing | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [autoCaptureTick, setAutoCaptureTick] = useState(0);

  // Start the rear camera as soon as the scanner opens and release it on exit.
  useEffect(() => {
    void start();
    return () => stop();
  }, [start, stop]);

  // Lock page scrolling while the camera overlay is open.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(
    () => () => {
      if (focusTimerRef.current != null) window.clearTimeout(focusTimerRef.current);
      if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
      if (reviewTimerRef.current != null) window.clearTimeout(reviewTimerRef.current);
    },
    [],
  );

  const detectionActive = status === 'active' && !review && !sheet;
  const detection = useLiveDocumentDetection({
    videoRef,
    active: detectionActive,
    restartKey: facingMode,
    onLuminance: reportLuminance,
  });
  const detectionRef = useRef(detection);
  detectionRef.current = detection;

  const displayQuad = useMemo(() => {
    const video = videoRef.current;
    if (
      !detection.quad ||
      !video ||
      !video.videoWidth ||
      !video.videoHeight ||
      !previewSize.width ||
      !previewSize.height
    ) {
      return null;
    }
    return mapQuadToObjectCover(
      detection.quad,
      video.videoWidth,
      video.videoHeight,
      previewSize.width,
      previewSize.height,
      facingMode === 'user',
    );
    // detection.frameCount refreshes video dimensions as frames arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detection.quad, detection.frameCount, previewSize.width, previewSize.height, facingMode, status]);

  const guideUi = GUIDANCE_UI[detection.guidance];
  const GuideIcon = guideUi.icon;
  const showAutoProgress =
    autoCapture &&
    detection.quad != null &&
    detection.guidance !== 'ready' &&
    detection.guidance !== 'closer' &&
    detection.area >= DETECTION_TIMING.minDocumentArea;

  const triggerFlash = useCallback(() => {
    setFlashVisible(true);
    if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setFlashVisible(false);
    }, 140);
  }, []);

  const handleCapture = useCallback(
    (auto: boolean) => {
      if (capturingRef.current || review || sheet) return;
      if (status !== 'active') return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth) return;

      capturingRef.current = true;
      captureCooldownUntilRef.current = performance.now() + 900;
      setCapturing(true);
      triggerFlash();
      try {
        navigator.vibrate?.(8);
      } catch {
        // Vibration is optional
      }

      const live = detectionRef.current;
      const initialQuad =
        live.quad && live.guidance !== 'closer'
          ? (live.quad.map((p) => ({ ...p })) as CropQuad)
          : null;

      // Capture at the highest practical resolution (native photo when available),
      // then open the dedicated Review Scan screen instead of converting to PDF.
      void (async () => {
        const frame = await captureHighQualityFrame(video);
        if (!frame) {
          capturingRef.current = false;
          setCapturing(false);
          return;
        }
        const shot: ReviewShot = {
          ...frame,
          initialQuad,
          initialDetected: Boolean(initialQuad),
          filter: capturePreset,
          auto,
        };
        if (reviewTimerRef.current != null) window.clearTimeout(reviewTimerRef.current);
        reviewTimerRef.current = window.setTimeout(() => {
          reviewTimerRef.current = null;
          setReview(shot);
          setCapturing(false);
          capturingRef.current = false;
        }, 110);
      })();
    },
    [capturePreset, review, sheet, status, triggerFlash],
  );

  // Auto capture once a document has been detected steadily.
  useEffect(() => {
    if (!autoCapture || status !== 'active' || review || sheet || capturing) return;
    if (!detection.autoCaptureReady) return;
    const remaining = captureCooldownUntilRef.current - performance.now();
    if (remaining > 0) {
      // Re-check once the cooldown expires instead of dropping this ready state.
      const timer = window.setTimeout(() => setAutoCaptureTick((n) => n + 1), remaining + 40);
      return () => window.clearTimeout(timer);
    }
    handleCapture(true);
  }, [
    autoCapture,
    status,
    review,
    sheet,
    capturing,
    detection.autoCaptureReady,
    handleCapture,
    autoCaptureTick,
  ]);

  const handlePreviewPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (status !== 'active' || review || sheet) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const nx = clamp(px / Math.max(1, rect.width), 0, 1);
    const ny = clamp(py / Math.max(1, rect.height), 0, 1);
    focusAt(facingMode === 'user' ? 1 - nx : nx, ny);
    setFocusRing({ x: px, y: py, id: Date.now() });
    if (focusTimerRef.current != null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      setFocusRing(null);
    }, 900);
  };

  const openFiltersSheet = () => {
    if (status !== 'active') return;
    const video = videoRef.current;
    setFilterSource(video ? captureStillDataUrl(video, 720) : null);
    setSheet('filters');
  };

  const handleSwitchCamera = async () => {
    if (switching) return;
    setSwitching(true);
    try {
      await switchCamera();
    } finally {
      setSwitching(false);
    }
  };

  const requestClose = () => {
    if (pages.length > 0) {
      setSheet(null);
      setConfirmClose(true);
      return;
    }
    stop();
    onClose();
  };

  // Close open sub-sheet or exit camera cleanly on Escape (desktop accessibility)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || review) return;
      if (confirmClose) {
        setConfirmClose(false);
        return;
      }
      if (sheet) {
        setSheet(null);
        return;
      }
      if (pages.length > 0) {
        setConfirmClose(true);
        return;
      }
      stop();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmClose, onClose, pages.length, review, sheet, stop]);

  const confirmDiscard = () => {
    setConfirmClose(false);
    stop();
    onClearPages();
    onClose();
  };

  const handleReviewReturnToCamera = (updatedPages: ScannedPage[]) => {
    onReplacePages(updatedPages);
    setReview(null);
    captureCooldownUntilRef.current = performance.now() + 1400;
  };

  const handleReviewOpenEditor = (updatedPages: ScannedPage[]) => {
    stop();
    onFinish(updatedPages);
  };

  const handlePickedFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const validation = await validateImageFilesWithSignatures(files);
    if (validation.heic.length > 0) {
      onNotify('warning', t.validation.heicTitle);
    }
    if (validation.invalidSignature.length > 0) {
      onNotify('error', t.validation.invalidImageSignature);
    }
    if (validation.accepted.length === 0) return;
    stop();
    onPickUpload(validation.accepted);
  };

  const handleFilePicked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void handlePickedFiles(files);
  };

  const errorTitle =
    errorKind === 'permission'
      ? t.scanner.permissionDeniedTitle
      : errorKind === 'not-found'
        ? t.scanner.noCameraTitle
        : t.scanner.cameraErrorTitle;
  const errorBody =
    errorKind === 'permission'
      ? t.scanner.permissionDeniedHint
      : errorKind === 'not-found'
        ? t.scanner.noCamera
        : errorKind === 'insecure'
          ? t.scanner.insecureContext
          : errorKind === 'unsupported'
            ? t.scanner.cameraUnsupported
            : t.scanner.cameraError;
  const ErrorIcon =
    errorKind === 'permission'
      ? ShieldAlert
      : errorKind === 'not-found'
        ? CameraOff
        : errorKind === 'insecure'
          ? Lock
          : CameraOff;

  const quadPoints = displayQuad
    ? displayQuad.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
    : '';
  const lastPage = pages.length > 0 ? pages[pages.length - 1] : null;
  const filterLabel =
    capturePreset === 'original' ? t.scanner.filters : t.editor.filters[capturePreset];

  return (
    <div
      className="cj-cam-root fixed inset-0 z-[55] select-none overflow-hidden bg-slate-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={t.scanner.title}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={handleFilePicked}
      />

      {/* Live camera preview */}
      <div
        ref={previewNode}
        className="absolute inset-0 touch-none overflow-hidden bg-slate-950"
        onPointerDown={handlePreviewPointerDown}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          aria-hidden="true"
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            status === 'active' ? 'opacity-100' : 'opacity-0'
          }`}
          style={facingMode === 'user' ? { transform: 'scaleX(-1)' } : undefined}
        />

        {/* Live document outline drawn only from real detection results */}
        {status === 'active' && displayQuad && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            <polygon
              points={quadPoints}
              fill={guideUi.fill}
              stroke={guideUi.outline}
              strokeWidth={2.5}
              strokeLinejoin="round"
              style={{ filter: 'drop-shadow(0 0 6px rgba(2,6,23,0.55))' }}
            />
            {detection.guidance === 'ready' && (
              <polygon
                points={quadPoints}
                fill="none"
                stroke="rgba(52, 211, 153, 0.35)"
                strokeWidth={9}
                strokeLinejoin="round"
              />
            )}
            {displayQuad.map((p, idx) => (
              <g key={idx}>
                <circle cx={p.x} cy={p.y} r={10} fill="rgba(2, 6, 23, 0.5)" />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={5.5}
                  fill={guideUi.outline}
                  stroke="#ffffff"
                  strokeWidth={2}
                />
              </g>
            ))}
          </svg>
        )}

        {focusRing && (
          <span
            key={focusRing.id}
            className="cj-focus-ring"
            style={{ left: focusRing.x, top: focusRing.y }}
            aria-hidden="true"
          />
        )}

        {/* Capture flash feedback */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-white transition-opacity duration-150 ${
            flashVisible ? 'opacity-80' : 'opacity-0'
          }`}
        />

        {/* Starting / error states */}
        {status !== 'active' && (
          <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center px-6 pb-28 pt-28 text-center">
            {status === 'error' ? (
              <>
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-slate-900/85 text-slate-200">
                  <ErrorIcon className="h-7 w-7" />
                </span>
                <h2 className="mt-5 text-balance text-lg font-semibold text-white">{errorTitle}</h2>
                <p className="mt-2 max-w-sm text-pretty text-sm leading-relaxed text-slate-300">
                  {errorBody}
                </p>
                <div className="mt-5 w-full max-w-md text-left">
                  <FileDropzone
                    t={t}
                    variant="compact"
                    accept={SCAN_IMAGE_ACCEPT}
                    multiple
                    maxSizeMb={MAX_IMAGE_FILE_MB}
                    title={t.dropzone.dropImages}
                    subtitle={t.dropzone.acceptedImages}
                    buttonLabel={t.scanner.uploadTab}
                    onFilesSelected={(files) => void handlePickedFiles(files)}
                  />
                </div>
                <div className="mt-4 flex w-full max-w-md flex-col gap-2.5 sm:flex-row sm:justify-center">
                  <button
                    type="button"
                    onClick={() => void start()}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
                  >
                    <CameraIcon className="h-4 w-4" />
                    <span>{t.scanner.tryAgain}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stop();
                      onUploadTab();
                    }}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 text-sm font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{t.scanner.uploadTab}</span>
                  </button>
                  <button
                    type="button"
                    onClick={requestClose}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-slate-900/70 px-5 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
                  >
                    <X className="h-4 w-4" />
                    <span>{t.common.close}</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-blue-300" />
                <p className="mt-4 text-sm text-slate-200">{t.scanner.startingCamera}</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Top controls */}
      <div className="cj-cam-top pointer-events-none absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-slate-950/90 via-slate-950/40 to-transparent px-3 pb-10 pt-[calc(env(safe-area-inset-top,0px)+6px)] sm:px-5">
        <div className="pointer-events-auto mx-auto flex w-full max-w-4xl items-center justify-between gap-3">
          <button
            type="button"
            onClick={requestClose}
            aria-label={t.common.close}
            title={t.common.close}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/65 px-3 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-slate-800/90"
          >
            <X className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{t.common.close}</span>
          </button>

          <div
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/55 px-3.5 py-1.5 backdrop-blur-md"
            aria-label={t.scanner.cameraModeLabel}
          >
            <ScanLine className="h-3.5 w-3.5 shrink-0 text-blue-300" aria-hidden="true" />
            <span className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
              {t.scanner.modeDocuments}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSheet('help')}
            aria-label={t.scanner.help}
            title={t.scanner.help}
            className="cj-cam-btn"
          >
            <CircleHelp className="h-5 w-5" />
          </button>
        </div>

        {status === 'active' && (
          <div className="pointer-events-none mx-auto mt-3 flex min-h-9 w-full max-w-lg justify-center px-1">
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur-md transition-colors duration-200 sm:text-sm ${guideUi.chip}`}
            >
              <GuideIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.scanner.guide[detection.guidance]}</span>
              {showAutoProgress && (
                <span
                  className="ml-0.5 h-1.5 w-10 shrink-0 overflow-hidden rounded-full bg-white/25 sm:w-14"
                  aria-hidden="true"
                >
                  <span
                    className="block h-full rounded-full bg-white/90 transition-[width] duration-200 ease-out"
                    style={{ width: `${Math.round(detection.readyProgress * 100)}%` }}
                  />
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      {status === 'active' && (
        <div className="cj-cam-bottom pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-slate-950 via-slate-950/85 to-transparent px-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] pt-16 sm:px-5">
          <div className="pointer-events-auto mx-auto w-full max-w-lg">
            {/* Secondary camera options — rendered only when supported */}
            <div className="cj-cam-secondary mb-4 flex items-start justify-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label={t.scanner.uploadTab}
                title={t.scanner.uploadTab}
                className="cj-cam-tool"
              >
                <span className="cj-cam-tool-icon">
                  <Images className="h-[18px] w-[18px]" />
                </span>
                <span className="cj-cam-tool-label">{t.scanner.uploadTab}</span>
              </button>

              {torchSupported && (
                <button
                  type="button"
                  onClick={cycleFlashMode}
                  aria-label={`${t.scanner.flash}: ${t.scanner.flashModes[flashMode]}`}
                  title={`${t.scanner.flash}: ${t.scanner.flashModes[flashMode]}`}
                  className="cj-cam-tool"
                >
                  <span
                    className={`cj-cam-tool-icon relative ${
                      flashMode === 'on'
                        ? '!border-amber-300 !bg-amber-400 !text-slate-950'
                        : flashMode === 'auto'
                          ? '!border-amber-200/40 !text-amber-100'
                          : '!text-white/70'
                    }`}
                  >
                    {flashMode === 'off' ? (
                      <ZapOff className="h-[18px] w-[18px]" />
                    ) : (
                      <Zap className="h-[18px] w-[18px]" />
                    )}
                    {flashMode === 'auto' && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-300 text-[9px] font-bold text-slate-950">
                        A
                      </span>
                    )}
                  </span>
                  <span className="cj-cam-tool-label">{t.scanner.flash}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setAutoCapture((v) => !v)}
                aria-pressed={autoCapture}
                aria-label={t.scanner.autoCaptureLabel}
                title={t.scanner.autoCaptureLabel}
                className="cj-cam-tool"
              >
                <span
                  className={`cj-cam-tool-icon ${
                    autoCapture
                      ? '!border-emerald-400/70 !bg-emerald-500/25 !text-emerald-100'
                      : '!text-white/70'
                  }`}
                >
                  <ScanEye className="h-[18px] w-[18px]" />
                </span>
                <span
                  className={`cj-cam-tool-label ${autoCapture ? 'text-emerald-100' : ''}`}
                >
                  {t.scanner.autoCapture}
                </span>
              </button>

              {canSwitchCamera && (
                <button
                  type="button"
                  onClick={() => void handleSwitchCamera()}
                  disabled={switching}
                  aria-label={t.scanner.switchCamera}
                  title={t.scanner.switchCamera}
                  className="cj-cam-tool"
                >
                  <span className="cj-cam-tool-icon">
                    {switching ? (
                      <Loader2 className="h-[18px] w-[18px] animate-spin" />
                    ) : (
                      <SwitchCamera className="h-[18px] w-[18px]" />
                    )}
                  </span>
                  <span className="cj-cam-tool-label">{t.scanner.switchCamera}</span>
                </button>
              )}

              {(zoomRange || exposureRange) && (
                <button
                  type="button"
                  onClick={() => setSheet('options')}
                  aria-label={t.scanner.cameraOptionsTitle}
                  title={t.scanner.cameraOptionsTitle}
                  className="cj-cam-tool"
                >
                  <span className="cj-cam-tool-icon">
                    <SlidersHorizontal className="h-[18px] w-[18px]" />
                  </span>
                  <span className="cj-cam-tool-label">{t.scanner.cameraOptions}</span>
                </button>
              )}
            </div>

            {/* Shutter row */}
            <div className="cj-cam-main grid grid-cols-3 items-center justify-items-center">
              <button
                type="button"
                onClick={openFiltersSheet}
                aria-label={`${t.scanner.filters}: ${t.editor.filters[capturePreset]}`}
                title={t.scanner.filters}
                className="cj-cam-tool"
              >
                <span
                  className={`cj-cam-tool-icon ${
                    capturePreset !== 'original'
                      ? '!border-blue-400/70 !bg-blue-500/25 !text-blue-50'
                      : ''
                  }`}
                >
                  <Palette className="h-5 w-5" />
                </span>
                <span className="cj-cam-tool-label">{filterLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => handleCapture(false)}
                disabled={capturing}
                aria-label={t.scanner.capture}
                title={t.scanner.capture}
                className="cj-shutter"
              >
                <span className="cj-shutter-ring" aria-hidden="true" />
                <span className="cj-shutter-core" aria-hidden="true">
                  {capturing && <Loader2 className="h-6 w-6 animate-spin text-slate-900" />}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSheet('pages')}
                aria-label={`${t.scanner.pages}: ${pages.length}`}
                title={t.scanner.pages}
                className="cj-cam-tool"
              >
                <span className="cj-cam-tool-icon relative">
                  {lastPage ? (
                    <img
                      src={lastPage.thumbnailDataUrl}
                      alt=""
                      className="h-full w-full object-cover"
                      draggable={false}
                    />
                  ) : (
                    <FileStack className="h-5 w-5" />
                  )}
                  {pages.length > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-500 px-1 text-[10px] font-bold text-white ring-2 ring-slate-950">
                      {pages.length}
                    </span>
                  )}
                </span>
                <span className="cj-cam-tool-label">{t.scanner.pages}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sheets */}
      {sheet === 'help' && (
        <CameraHelpSheet
          t={t}
          language={language}
          onChangeLanguage={onChangeLanguage}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'filters' && (
        <CameraFiltersSheet
          t={t}
          onClose={() => setSheet(null)}
          sourceDataUrl={filterSource}
          cropQuad={FULL_QUAD}
          rotation={0}
          cropApplied={false}
          selected={capturePreset}
          onSelect={setCapturePreset}
        />
      )}
      {sheet === 'options' && (
        <CameraOptionsSheet
          t={t}
          onClose={() => setSheet(null)}
          torchSupported={torchSupported}
          flashMode={flashMode}
          onChangeFlashMode={setFlashMode}
          autoCapture={autoCapture}
          onToggleAutoCapture={() => setAutoCapture((v) => !v)}
          zoomRange={zoomRange}
          zoomValue={zoomValue}
          onChangeZoom={setZoomValue}
          exposureRange={exposureRange}
          exposureValue={exposureValue}
          onChangeExposure={setExposureValue}
          photoResolution={resolution}
          canSwitchCamera={canSwitchCamera}
          onSwitchCamera={() => void handleSwitchCamera()}
        />
      )}
      {sheet === 'pages' && (
        <CameraPagesSheet
          t={t}
          pages={pages}
          onClose={() => setSheet(null)}
          onRemovePage={onRemovePage}
          onClearPages={onClearPages}
          onFinish={() => {
            setSheet(null);
            stop();
            onFinish(pages);
          }}
        />
      )}

      {confirmClose && (
        <ConfirmSheet
          title={t.scanner.closeCameraConfirmTitle}
          message={t.scanner.closeCameraConfirmMessage}
          confirmLabel={t.scanner.discardPages}
          cancelLabel={t.common.cancel}
          onConfirm={confirmDiscard}
          onCancel={() => setConfirmClose(false)}
        />
      )}

      {review && (
        <ReviewScanScreen
          t={t}
          language={language}
          onChangeLanguage={onChangeLanguage}
          shot={review}
          existingPages={pages}
          onReturnToCamera={handleReviewReturnToCamera}
          onOpenEditor={handleReviewOpenEditor}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
