import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

export type FacingMode = 'environment' | 'user';
export type CameraStatus = 'idle' | 'requesting' | 'active' | 'error';
export type CameraErrorKind = 'permission' | 'not-found' | 'insecure' | 'unsupported' | 'generic';
export type FlashMode = 'auto' | 'on' | 'off';

export interface CameraRange {
  min: number;
  max: number;
  step: number;
}

interface CapabilitiesExt extends MediaTrackCapabilities {
  torch?: boolean;
  zoom?: { min?: number; max?: number; step?: number };
  exposureCompensation?: { min?: number; max?: number; step?: number };
  exposureMode?: string[];
  focusMode?: string[];
  whiteBalanceMode?: string[];
  imageStabilization?: string[];
}

export interface CameraResolution {
  width: number;
  height: number;
}

interface SettingsExt extends MediaTrackSettings {
  zoom?: number;
  exposureCompensation?: number;
}

export interface CameraStreamApi {
  videoRef: RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
  errorKind: CameraErrorKind | null;
  facingMode: FacingMode;
  canSwitchCamera: boolean;
  torchSupported: boolean;
  flashMode: FlashMode;
  setFlashMode: (mode: FlashMode) => void;
  cycleFlashMode: () => void;
  zoomRange: CameraRange | null;
  zoomValue: number;
  setZoomValue: (value: number) => void;
  exposureRange: CameraRange | null;
  exposureValue: number;
  setExposureValue: (value: number) => void;
  /** Actual live stream resolution reported by the active camera track. */
  resolution: CameraResolution | null;
  start: (mode?: FacingMode) => Promise<void>;
  stop: () => void;
  switchCamera: () => Promise<void>;
  focusAt: (nx: number, ny: number) => void;
  reportLuminance: (luminance: number) => void;
}

// Auto flash switches on below AUTO_ON_LUMA and off above AUTO_OFF_LUMA to avoid flicker.
const AUTO_ON_LUMA = 62;
const AUTO_OFF_LUMA = 92;

function normalizeRange(
  range?: { min?: number; max?: number; step?: number } | null,
): CameraRange | null {
  if (!range) return null;
  const min = Number(range.min);
  const max = Number(range.max);
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
  const rawStep = Number(range.step);
  const step = Number.isFinite(rawStep) && rawStep > 0 ? rawStep : (max - min) / 100;
  return { min, max, step };
}

function clampValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function classifyCameraError(err: unknown): CameraErrorKind {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'permission';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError'
  ) {
    return 'not-found';
  }
  return 'generic';
}

export function useCameraStream(): CameraStreamApi {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const capsRef = useRef<CapabilitiesExt>({});
  const facingRef = useRef<FacingMode>('environment');
  const requestIdRef = useRef(0);
  const intentRef = useRef(false);
  const torchRef = useRef<boolean | null>(null);
  const lumaRef = useRef(128);
  const flashModeRef = useRef<FlashMode>('auto');
  const zoomRangeRef = useRef<CameraRange | null>(null);
  const exposureRangeRef = useRef<CameraRange | null>(null);
  const focusTimerRef = useRef<number | null>(null);

  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorKind, setErrorKind] = useState<CameraErrorKind | null>(null);
  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [flashMode, setFlashModeState] = useState<FlashMode>('auto');
  const [zoomRange, setZoomRange] = useState<CameraRange | null>(null);
  const [zoomValue, setZoomValueState] = useState(1);
  const [exposureRange, setExposureRange] = useState<CameraRange | null>(null);
  const [exposureValue, setExposureValueState] = useState(0);
  const [resolution, setResolution] = useState<CameraResolution | null>(null);

  const releaseStream = useCallback(() => {
    if (focusTimerRef.current != null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    trackRef.current = null;
    torchRef.current = null;
    capsRef.current = {};
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Track already ended
        }
      });
    }
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // Ignore pause errors on detached elements
      }
      video.srcObject = null;
    }
  }, []);

  const stop = useCallback(() => {
    requestIdRef.current += 1;
    intentRef.current = false;
    releaseStream();
    setStatus('idle');
    setTorchSupported(false);
    setZoomRange(null);
    zoomRangeRef.current = null;
    setExposureRange(null);
    exposureRangeRef.current = null;
    setResolution(null);
  }, [releaseStream]);

  const applyTorch = useCallback(async (on: boolean): Promise<boolean> => {
    const track = trackRef.current;
    if (!track || !capsRef.current.torch) return false;
    if (torchRef.current === on) return true;
    try {
      await track.applyConstraints({
        advanced: [{ torch: on } as unknown as MediaTrackConstraintSet],
      });
      if (trackRef.current === track) torchRef.current = on;
      return true;
    } catch {
      return false;
    }
  }, []);

  const start = useCallback(
    async (modeOverride?: FacingMode) => {
      const mode = modeOverride ?? facingRef.current;
      intentRef.current = true;
      const requestId = (requestIdRef.current += 1);

      releaseStream();
      setErrorKind(null);
      setStatus('requesting');

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setErrorKind('unsupported');
        setStatus('error');
        intentRef.current = false;
        return;
      }
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setErrorKind('insecure');
        setStatus('error');
        intentRef.current = false;
        return;
      }

      // "ideal" never over-constrains: the browser picks the closest supported mode.
      // 4096×3072 targets high-megapixel 4:3 phone sensors without forcing 16:9 crop.
      const attempts: MediaStreamConstraints[] = [
        // Prefer the exact lens (rear by default) on phones; falls back smoothly on desktops.
        {
          video: { facingMode: { exact: mode }, width: { ideal: 4096 }, height: { ideal: 3072 } },
          audio: false,
        },
        {
          video: { facingMode: { ideal: mode }, width: { ideal: 4096 }, height: { ideal: 3072 } },
          audio: false,
        },
        {
          video: { facingMode: { exact: mode }, width: { ideal: 1920 }, height: { ideal: 1440 } },
          audio: false,
        },
        {
          video: { facingMode: { ideal: mode }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        },
        { video: true, audio: false },
      ];

      let stream: MediaStream | null = null;
      let lastError: unknown = null;
      for (const constraints of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastError = err;
          if (requestId !== requestIdRef.current) return;
          const kind = classifyCameraError(err);
          // Permission / security failures will not improve with simpler constraints.
          if (kind === 'permission') break;
        }
      }

      if (!stream) {
        if (requestId !== requestIdRef.current) return;
        setErrorKind(classifyCameraError(lastError));
        setStatus('error');
        intentRef.current = false;
        return;
      }
      if (requestId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // Autoplay is muted+inline; if the browser still blocks it the preview stays black.
        }
      }
      if (requestId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const track = stream.getVideoTracks()[0] ?? null;
      trackRef.current = track;
      const settings = (track?.getSettings?.() ?? {}) as SettingsExt;
      const actualFacing = settings.facingMode;
      if (actualFacing === 'user' || actualFacing === 'environment') {
        facingRef.current = actualFacing;
        setFacingMode(actualFacing);
      } else {
        facingRef.current = mode;
        setFacingMode(mode);
      }

      let caps: CapabilitiesExt = {};
      try {
        caps = (track?.getCapabilities?.() ?? {}) as CapabilitiesExt;
      } catch {
        caps = {};
      }
      capsRef.current = caps;
      torchRef.current = null;
      setTorchSupported(Boolean(caps.torch));

      if (track) {
        // Ask the track for the largest resolution this camera can actually deliver.
        const capsSize = caps as { width?: { max?: number }; height?: { max?: number } };
        const maxW = Number(capsSize.width?.max);
        const maxH = Number(capsSize.height?.max);
        const curW = Number(settings.width) || 0;
        const curH = Number(settings.height) || 0;
        if (Number.isFinite(maxW) && Number.isFinite(maxH) && maxW > curW && maxH > curH) {
          try {
            await track.applyConstraints({ width: { ideal: maxW }, height: { ideal: maxH } });
          } catch {
            // Some devices refuse renegotiation; keep the stream we already have.
          }
        }

        // Prefer continuous autofocus, auto exposure, auto white balance and OIS when supported.
        const advancedSettings: Record<string, unknown>[] = [];
        if (caps.focusMode?.includes('continuous')) advancedSettings.push({ focusMode: 'continuous' });
        if (caps.exposureMode?.includes('continuous')) advancedSettings.push({ exposureMode: 'continuous' });
        if (caps.whiteBalanceMode?.includes('continuous')) {
          advancedSettings.push({ whiteBalanceMode: 'continuous' });
        }
        if (Array.isArray(caps.imageStabilization) && caps.imageStabilization.includes('on')) {
          advancedSettings.push({ imageStabilization: 'on' });
        }
        for (const setting of advancedSettings) {
          try {
            await track.applyConstraints({ advanced: [setting as unknown as MediaTrackConstraintSet] });
          } catch {
            // Individual advanced constraints are best-effort.
          }
        }

        const finalSettings = (track.getSettings?.() ?? {}) as SettingsExt;
        const finalW = Number(finalSettings.width);
        const finalH = Number(finalSettings.height);
        if (Number.isFinite(finalW) && Number.isFinite(finalH) && finalW > 0 && finalH > 0) {
          setResolution({ width: finalW, height: finalH });
        } else if (curW > 0 && curH > 0) {
          setResolution({ width: curW, height: curH });
        }
      }

      const nextZoom = normalizeRange(caps.zoom);
      zoomRangeRef.current = nextZoom;
      setZoomRange(nextZoom);
      if (nextZoom) {
        const initialZoom = Number(settings.zoom);
        setZoomValueState(
          Number.isFinite(initialZoom)
            ? clampValue(initialZoom, nextZoom.min, nextZoom.max)
            : nextZoom.min,
        );
      } else {
        setZoomValueState(1);
      }

      const nextExposure = normalizeRange(caps.exposureCompensation);
      exposureRangeRef.current = nextExposure;
      setExposureRange(nextExposure);
      if (nextExposure) {
        const initialExposure = Number(settings.exposureCompensation);
        setExposureValueState(
          Number.isFinite(initialExposure)
            ? clampValue(initialExposure, nextExposure.min, nextExposure.max)
            : clampValue(0, nextExposure.min, nextExposure.max),
        );
      } else {
        setExposureValueState(0);
      }

      setStatus('active');
      intentRef.current = true;

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (requestId === requestIdRef.current) {
          const cameras = devices.filter((device) => device.kind === 'videoinput');
          setCanSwitchCamera(cameras.length > 1);
        }
      } catch {
        // Enumeration is best-effort; switching stays hidden when unknown.
      }
    },
    [applyTorch, releaseStream],
  );

  const switchCamera = useCallback(async () => {
    const next: FacingMode = facingRef.current === 'environment' ? 'user' : 'environment';
    await start(next);
  }, [start]);

  const setFlashMode = useCallback((mode: FlashMode) => {
    flashModeRef.current = mode;
    setFlashModeState(mode);
  }, []);

  const cycleFlashMode = useCallback(() => {
    const order: FlashMode[] = ['auto', 'on', 'off'];
    const index = order.indexOf(flashModeRef.current);
    setFlashMode(order[(index + 1) % order.length]);
  }, [setFlashMode]);

  const reportLuminance = useCallback(
    (luminance: number) => {
      lumaRef.current = luminance;
      if (flashModeRef.current !== 'auto' || !capsRef.current.torch) return;
      if (torchRef.current !== true && luminance < AUTO_ON_LUMA) {
        void applyTorch(true);
      } else if (torchRef.current === true && luminance > AUTO_OFF_LUMA) {
        void applyTorch(false);
      }
    },
    [applyTorch],
  );

  useEffect(() => {
    flashModeRef.current = flashMode;
    if (status !== 'active' || !torchSupported) return;
    if (flashMode === 'on') {
      void applyTorch(true);
    } else if (flashMode === 'off') {
      void applyTorch(false);
    } else {
      void applyTorch(lumaRef.current < AUTO_ON_LUMA);
    }
  }, [flashMode, status, torchSupported, applyTorch]);

  const setZoomValue = useCallback((value: number) => {
    const range = zoomRangeRef.current;
    const track = trackRef.current;
    if (!range) return;
    const next = clampValue(value, range.min, range.max);
    setZoomValueState(next);
    if (track) {
      track
        .applyConstraints({ advanced: [{ zoom: next } as unknown as MediaTrackConstraintSet] })
        .catch(() => {});
    }
  }, []);

  const setExposureValue = useCallback((value: number) => {
    const range = exposureRangeRef.current;
    const track = trackRef.current;
    if (!range) return;
    const next = clampValue(value, range.min, range.max);
    setExposureValueState(next);
    if (track) {
      track
        .applyConstraints({
          advanced: [{ exposureCompensation: next } as unknown as MediaTrackConstraintSet],
        })
        .catch(() => {});
    }
  }, []);

  const focusAt = useCallback((nx: number, ny: number) => {
    const track = trackRef.current;
    const caps = capsRef.current;
    if (!track) return;
    const focusModes = caps.focusMode ?? [];
    const canSingle = focusModes.includes('single-shot');
    const canContinuous = focusModes.includes('continuous');
    if (!canSingle && !canContinuous) return;

    if (focusTimerRef.current != null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }

    const constraints: Record<string, unknown> = {
      // Points of interest are best-effort; unsupported devices ignore them.
      pointsOfInterest: [{ x: clampValue(nx, 0, 1), y: clampValue(ny, 0, 1) }],
    };
    if (canSingle) constraints.focusMode = 'single-shot';
    const previousMode = (track.getSettings?.() as { focusMode?: string } | undefined)?.focusMode;
    track
      .applyConstraints({ advanced: [constraints as unknown as MediaTrackConstraintSet] })
      .catch(() => {});

    if (canSingle) {
      focusTimerRef.current = window.setTimeout(() => {
        focusTimerRef.current = null;
        if (trackRef.current !== track) return;
        const restore = previousMode && previousMode !== 'single-shot' ? previousMode : 'continuous';
        track
          .applyConstraints({
            advanced: [{ focusMode: restore } as unknown as MediaTrackConstraintSet],
          })
          .catch(() => {});
      }, 900);
    }
  }, []);

  // Release the camera while the tab is hidden and resume when it returns.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (streamRef.current) {
          requestIdRef.current += 1;
          releaseStream();
          setStatus('idle');
        }
      } else if (intentRef.current && !streamRef.current) {
        void start();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [releaseStream, start]);

  useEffect(
    () => () => {
      intentRef.current = false;
      requestIdRef.current += 1;
      releaseStream();
    },
    [releaseStream],
  );

  return {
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
  };
}
