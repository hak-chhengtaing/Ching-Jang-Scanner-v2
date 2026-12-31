export type AppLanguage = 'en' | 'km';
export type ThemeMode = 'light' | 'dark' | 'system';

export type AppView =
  | 'landing'
  | 'dashboard'
  | 'scanner'
  | 'editor'
  | 'pdf-tools'
  | 'sign-pdf'
  | 'converter'
  | 'ocr'
  | 'settings'
  | 'about';

export type FilterPreset =
  | 'original'
  | 'auto-enhance'
  | 'clean-background'
  | 'remove-shadows'
  | 'denoise'
  | 'whiten-paper'
  | 'text-clarity'
  | 'sharpen-text'
  | 'color-correction'
  | 'doc-restoration'
  | 'magic-color'
  | 'document-clear'
  | 'bw'
  | 'grayscale'
  | 'high-contrast'
  | 'ink-saver'
  | 'natural-color'
  | 'photo-enhance';

export type CropPreset = 'free' | 'a4' | 'a5' | 'letter' | 'custom';

export interface Point2D {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

/** Ordered quad corners: [topLeft, topRight, bottomRight, bottomLeft] */
export type CropQuad = [Point2D, Point2D, Point2D, Point2D];

export type EdgeDetectionStatus = 'detected' | 'multiple' | 'not-detected';

export interface EdgeDetectionResult {
  quad: CropQuad;
  detected: boolean;
  status: EdgeDetectionStatus;
  confidence: number; // 0..1
  suggestedAngleDeg: number; // minor tilt correction hint (-15..15)
  candidateCount: number;
}

export interface ImageAdjustments {
  brightness: number;          // -100 to 100
  contrast: number;            // -100 to 100
  saturation: number;          // -100 to 100
  sharpness: number;           // 0 to 100
  exposure: number;            // -100 to 100
  highlights: number;          // -100 to 100
  shadows: number;             // -100 to 100
  gamma: number;               // 0.2 to 3.0 (default 1.0)
  temperature: number;         // -100 to 100
  blackPoint: number;          // 0 to 100
  whitePoint: number;          // 0 to 100
  backgroundWhiteness?: number; // 0 to 100 (Clean & Enhance)
  noiseReduction?: number;      // 0 to 100 (Clean & Enhance)
  blur?: number;                // 0 to 20 (Image Editing)
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  sharpness: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  gamma: 1.0,
  temperature: 0,
  blackPoint: 0,
  whitePoint: 100,
  backgroundWhiteness: 0,
  noiseReduction: 0,
  blur: 0,
};

/** Non-destructive "Clean Document" options applied before filters and adjustments. */
export interface DocumentCleanOptions {
  denoise: boolean;
  reduceShadows: boolean;
  whitenPaper: boolean;
  textClarity: boolean;
  preserveInk: boolean;
  strength: number; // 0 to 100
}

export const DEFAULT_CLEAN_OPTIONS: DocumentCleanOptions = {
  denoise: false,
  reduceShadows: false,
  whitenPaper: false,
  textClarity: false,
  preserveInk: true,
  strength: 60,
};

export const FULL_QUAD: CropQuad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export type AnnotationType = 'pen' | 'highlighter' | 'text' | 'rect' | 'signature' | 'watermark';

export interface AnnotationItem {
  id: string;
  type: AnnotationType;
  color: string;
  strokeWidth: number;
  opacity: number;
  points?: Point2D[];      // normalized 0..1 for pen/highlighter
  x?: number;              // normalized 0..1 for text/rect/signature/watermark
  y?: number;
  width?: number;          // normalized
  height?: number;
  text?: string;
  fontSize?: number;       // relative to 1000px doc height
  dataUrl?: string;        // signature image
  rotation?: number;       // degrees
}

export interface PageEditState {
  filter: FilterPreset;
  adjustments: ImageAdjustments;
  rotation: number;        // 0, 90, 180, 270
  straighten: number;      // -15 to 15 degrees
  flipH?: boolean;         // horizontal mirror
  flipV?: boolean;         // vertical mirror
  backgroundColor?: string; // canvas fill color behind rotated/cropped image
  cropQuad: CropQuad;
  cropApplied: boolean;
  cropPreset: CropPreset;
  annotations: AnnotationItem[];
  /** Optional clean-document pipeline (applied before filter + adjustments). */
  clean?: DocumentCleanOptions;
}

export const DEFAULT_EDIT_STATE: PageEditState = {
  filter: 'original',
  adjustments: { ...DEFAULT_ADJUSTMENTS },
  rotation: 0,
  straighten: 0,
  flipH: false,
  flipV: false,
  backgroundColor: '#ffffff',
  cropQuad: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ],
  cropApplied: false,
  cropPreset: 'free',
  annotations: [],
};

export interface ScannedPage {
  id: string;
  originalDataUrl: string;
  thumbnailDataUrl: string;
  width: number;
  height: number;
  edits: PageEditState;
  /** Original capture source metadata (format + byte size) when known. */
  sourceMime?: string;
  sourceBytes?: number;
  ocrText?: string;
  createdAt: number;
}

export type ReviewExportFormat = 'image/jpeg' | 'image/png' | 'image/webp';
export type ReviewExportResolution = 'original' | 'high' | 'standard';

export interface ReviewExportSettings {
  format: ReviewExportFormat;
  quality: number; // 0.4..1.0 (ignored for lossless PNG)
  resolution: ReviewExportResolution;
}

export const DEFAULT_REVIEW_EXPORT_SETTINGS: ReviewExportSettings = {
  format: 'image/jpeg',
  quality: 0.94,
  resolution: 'original',
};

/** In-memory scan used by the Review Scan screen. Original is never overwritten. */
export interface ReviewScanItem {
  id: string;
  originalDataUrl: string;
  originalWidth: number;
  originalHeight: number;
  mime: string;
  bytes: number;
  thumbUrl: string;
  edits: PageEditState;
  createdAt: number;
}

export interface DocumentFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface ScanDocument {
  id: string;
  name: string;
  folderId: string | null;
  pages: ScannedPage[];
  createdAt: number;
  updatedAt: number;
  sizeBytes: number;
}

export interface SavedSignature {
  id: string;
  name: string;
  dataUrl: string;
  /** Preserved untouched original uploaded image (before background removal or recoloring). */
  originalDataUrl?: string;
  color?: string | null;
  bgRemoved?: boolean;
  bgThreshold?: number;
  createdAt: number;
}

export type PdfPageSize = 'a4' | 'a5' | 'a3' | 'letter' | 'legal' | 'custom';
export type PdfOrientation = 'portrait' | 'landscape' | 'auto';
export type PdfCompression = 'low' | 'medium' | 'high';

export interface PdfExportSettings {
  pageSize: PdfPageSize;
  customWidthMm: number;
  customHeightMm: number;
  orientation: PdfOrientation;
  marginMm: number;
  compression: PdfCompression;
  quality: number; // 0.35 - 0.95
  dpi: number; // 96, 150, 200, 300
  backgroundColor: string;
  includePageNumbers: boolean;
  title: string;
  watermarkText: string;
  watermarkOpacity: number;
  selectedOnly?: boolean;
}

export const DEFAULT_PDF_SETTINGS: PdfExportSettings = {
  pageSize: 'a4',
  customWidthMm: 210,
  customHeightMm: 297,
  orientation: 'portrait',
  marginMm: 8,
  compression: 'medium',
  quality: 0.82,
  dpi: 150,
  backgroundColor: '#ffffff',
  includePageNumbers: false,
  title: '',
  watermarkText: '',
  watermarkOpacity: 0.16,
};

export type OcrLanguage = 'eng' | 'khm' | 'eng+khm';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

export type SortField = 'updatedAt' | 'createdAt' | 'name';
export type SortDirection = 'asc' | 'desc';

export type PdfToolTab =
  | 'images-to-pdf'
  | 'pdf-to-images'
  | 'merge'
  | 'split'
  | 'extract'
  | 'organize'
  | 'edit-sign'
  | 'compress'
  | 'unlock'
  | 'txt-to-pdf';

export type PdfSignItemType = 'signature' | 'date' | 'text' | 'initials' | 'checkmark' | 'cross';

export interface PdfSignOverlayItem {
  id: string;
  pageNumber: number; // 1-based
  type: PdfSignItemType;
  x: number;          // normalized 0..1 from top-left
  y: number;          // normalized 0..1 from top-left
  width: number;      // normalized fraction of page width
  height: number;     // normalized fraction of page height
  rotation: number;   // degrees
  color: string;
  opacity: number;
  text?: string;
  fontSize?: number;  // normalized fraction of page height or pt scaled
  dataUrl?: string;   // PNG/JPG dataUrl for signature (processed)
  /** Preserved untouched original signature image for non-destructive recolor / bg removal. */
  originalDataUrl?: string;
  bgRemoved?: boolean;
  bgThreshold?: number;
  tintHex?: string | null;
  keepAspect?: boolean;
  aspectRatio?: number;
}

export type ImageOutputFormat = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/bmp' | 'image/avif';
