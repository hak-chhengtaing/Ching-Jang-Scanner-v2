import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { CropQuad } from '../types/scanner';
import { detectDocumentEdgesFromRgba } from '../utils/edgeDetection';
import {
  EMPTY_DETECTION_STATE,
  classifyDetection,
  computeFrameLuminance,
  createTracker,
  updateDetectionTracker,
  type DetectionState,
  type DetectionTracker,
} from '../utils/liveDetection';
import type { DetectionWorkerRequest, DetectionWorkerResponse } from '../workers/detectionWorker';

export interface LiveDetectionResult extends DetectionState {
  supported: boolean;
  frameCount: number;
}

interface UseLiveDocumentDetectionOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Run detection only while the live camera preview is visible. */
  active: boolean;
  /** Change this value to reset smoothing when the camera stream restarts. */
  restartKey?: string | number | null;
  onLuminance?: (luminance: number) => void;
}

// 256px frames take ~12 ms to analyze, keeping real-time detection fast on phones.
const DETECT_MAX_EDGE = 256;
const MIN_INTERVAL_MS = 140;
const MAX_INTERVAL_MS = 520;
const IDLE_VIDEO_WAIT_MS = 200;
const WORKER_WATCHDOG_MS = 1500;

const IDLE_RESULT: LiveDetectionResult = {
  ...EMPTY_DETECTION_STATE,
  supported: true,
  frameCount: 0,
};

/**
 * Real-time document edge detection for a live <video> preview.
 * Frames are downscaled, analyzed in a Web Worker (main-thread fallback when
 * workers are unavailable), smoothed over time, and classified into a guidance
 * state for the camera UI.
 */
export function useLiveDocumentDetection({
  videoRef,
  active,
  restartKey = null,
  onLuminance,
}: UseLiveDocumentDetectionOptions): LiveDetectionResult {
  const [result, setResult] = useState<LiveDetectionResult>(IDLE_RESULT);
  const onLuminanceRef = useRef(onLuminance);
  onLuminanceRef.current = onLuminance;

  useEffect(() => {
    if (!active) {
      setResult((prev) => (prev.frameCount === 0 && !prev.quad ? prev : IDLE_RESULT));
      return;
    }

    let disposed = false;
    let timer: number | null = null;
    let watchdog: number | null = null;
    let frameCount = 0;
    let tracker: DetectionTracker = createTracker();
    let worker: Worker | null = null;
    let nextId = 1;
    let inFlightId: number | null = null;
    let startedAt = 0;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const schedule = (delay: number) => {
      if (disposed) return;
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(tick, delay);
    };

    const clearWatchdog = () => {
      if (watchdog != null) {
        window.clearTimeout(watchdog);
        watchdog = null;
      }
    };

    const report = (
      res: { detected: boolean; quad: CropQuad; confidence: number },
      elapsedMs: number,
    ) => {
      if (disposed) return;
      inFlightId = null;
      clearWatchdog();
      const now = performance.now();
      tracker = updateDetectionTracker(tracker, res, now);
      const state = classifyDetection(tracker, now);
      frameCount += 1;
      setResult({ ...state, supported: true, frameCount });
      // Adapt the interval to device speed so slower phones never choke.
      schedule(Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, elapsedMs * 2.2)));
    };

    const tick = () => {
      if (disposed) return;
      timer = null;

      const video = videoRef.current;
      if (
        !ctx ||
        !video ||
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        video.videoHeight === 0
      ) {
        schedule(IDLE_VIDEO_WAIT_MS);
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        schedule(MAX_INTERVAL_MS);
        return;
      }
      if (inFlightId != null) {
        schedule(MIN_INTERVAL_MS);
        return;
      }

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scale = Math.min(1, DETECT_MAX_EDGE / Math.max(vw, vh));
      const w = Math.max(48, Math.round(vw * scale));
      const h = Math.max(48, Math.round(vh * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      try {
        ctx.drawImage(video, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        onLuminanceRef.current?.(computeFrameLuminance(imageData.data, 32));

        if (worker) {
          inFlightId = nextId++;
          startedAt = performance.now();
          const buffer = imageData.data.buffer as ArrayBuffer;
          const message: DetectionWorkerRequest = { id: inFlightId, buffer, width: w, height: h };
          worker.postMessage(message, [buffer]);
          clearWatchdog();
          watchdog = window.setTimeout(() => {
            if (disposed) return;
            watchdog = null;
            if (inFlightId != null) {
              inFlightId = null;
              schedule(MIN_INTERVAL_MS);
            }
          }, WORKER_WATCHDOG_MS);
        } else {
          // Main-thread fallback: yield first so the UI can paint between passes.
          const data = imageData.data;
          inFlightId = -1;
          startedAt = performance.now();
          window.setTimeout(() => {
            if (disposed) return;
            try {
              const res = detectDocumentEdgesFromRgba(data, w, h);
              report(
                { detected: res.detected, quad: res.quad, confidence: res.confidence },
                performance.now() - startedAt,
              );
            } catch {
              inFlightId = null;
              schedule(MAX_INTERVAL_MS);
            }
          }, 0);
        }
      } catch {
        inFlightId = null;
        schedule(MAX_INTERVAL_MS);
      }
    };

    if (typeof Worker !== 'undefined') {
      try {
        worker = new Worker(new URL('../workers/detectionWorker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (event: MessageEvent<DetectionWorkerResponse>) => {
          if (disposed) return;
          const data = event.data;
          if (data.id !== inFlightId) return;
          report(
            { detected: data.detected, quad: data.quad, confidence: data.confidence },
            performance.now() - startedAt,
          );
        };
        worker.onerror = () => {
          if (worker) {
            worker.terminate();
            worker = null;
          }
          clearWatchdog();
          if (inFlightId != null) {
            inFlightId = null;
            schedule(MIN_INTERVAL_MS);
          }
        };
      } catch {
        worker = null;
      }
    }

    schedule(40);

    return () => {
      disposed = true;
      if (timer != null) window.clearTimeout(timer);
      clearWatchdog();
      if (worker) worker.terminate();
    };
  }, [active, restartKey, videoRef]);

  return result;
}
