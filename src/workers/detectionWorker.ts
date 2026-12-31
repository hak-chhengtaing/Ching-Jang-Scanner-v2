import type { CropQuad } from '../types/scanner';
import { detectDocumentEdgesFromRgba } from '../utils/edgeDetection';

export interface DetectionWorkerRequest {
  id: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
}

export interface DetectionWorkerResponse {
  id: number;
  detected: boolean;
  quad: CropQuad;
  confidence: number;
  elapsedMs: number;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<DetectionWorkerRequest>) => void) | null;
  postMessage: (message: DetectionWorkerResponse) => void;
};

workerScope.onmessage = (event: MessageEvent<DetectionWorkerRequest>) => {
  const { id, buffer, width, height } = event.data;
  const startedAt = performance.now();
  const result = detectDocumentEdgesFromRgba(
    new Uint8ClampedArray(buffer),
    width,
    height,
  );
  workerScope.postMessage({
    id,
    detected: result.detected,
    quad: result.quad,
    confidence: result.confidence,
    elapsedMs: performance.now() - startedAt,
  });
};
