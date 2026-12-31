import type { CropPreset, CropQuad, PdfOrientation, PdfPageSize, Point2D } from '../types/scanner';

/** Clamp a numeric value within [min, max]. */
export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Order 4 arbitrary points consistently as:
 * [topLeft, topRight, bottomRight, bottomLeft].
 */
export function orderQuadCorners(points: Point2D[]): CropQuad {
  if (points.length !== 4) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
  }

  const sortedBySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = sortedBySum[0];
  const br = sortedBySum[3];

  const sortedByDiff = [...points].sort((a, b) => a.y - a.x - (b.y - b.x));
  const tr = sortedByDiff[0];
  const bl = sortedByDiff[3];

  // Fallback if degenerate collinear case collides
  const unique = new Set([tl, tr, br, bl]);
  if (unique.size < 4) {
    const cx = points.reduce((s, p) => s + p.x, 0) / 4;
    const cy = points.reduce((s, p) => s + p.y, 0) / 4;
    const byAngle = [...points].sort(
      (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
    );
    return [byAngle[0], byAngle[1], byAngle[2], byAngle[3]];
  }

  return [tl, tr, br, bl];
}

/** Euclidean distance between two 2D points. */
export function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Estimate output pixel dimensions for a normalized crop quad on an image of (imgW x imgH). */
export function computeWarpedDimensions(
  quad: CropQuad,
  imgW: number,
  imgH: number,
): { width: number; height: number } {
  const [tl, tr, br, bl] = quad.map((p) => ({ x: p.x * imgW, y: p.y * imgH }));
  const topW = dist2D(tl, tr);
  const botW = dist2D(bl, br);
  const leftH = dist2D(tl, bl);
  const rightH = dist2D(tr, br);

  const width = Math.max(32, Math.round(Math.max(topW, botW)));
  const height = Math.max(32, Math.round(Math.max(leftH, rightH)));
  return { width, height };
}

/** Create a centered normalized crop quad with the specified aspect ratio preset. */
export function getPresetCropQuad(
  preset: CropPreset,
  imgW: number,
  imgH: number,
): CropQuad {
  if (preset === 'free' || preset === 'custom') {
    return [
      { x: 0.04, y: 0.04 },
      { x: 0.96, y: 0.04 },
      { x: 0.96, y: 0.96 },
      { x: 0.04, y: 0.96 },
    ];
  }

  // Standard portrait ratios (width / height)
  const portraitRatio =
    preset === 'letter' ? 8.5 / 11 : 1 / Math.SQRT2; // A4 & A5 share ISO sqrt(2)

  // Match image orientation
  const isLandscape = imgW > imgH * 1.05;
  const targetRatio = isLandscape ? 1 / portraitRatio : portraitRatio;
  const imgRatio = imgW / Math.max(1, imgH);

  let nw = 0.92;
  let nh = 0.92;

  if (targetRatio > imgRatio) {
    nw = 0.92;
    nh = (nw * imgRatio) / targetRatio;
  } else {
    nh = 0.92;
    nw = (nh * targetRatio) / imgRatio;
  }

  nw = clamp(nw, 0.1, 1);
  nh = clamp(nh, 0.1, 1);
  const x0 = (1 - nw) / 2;
  const y0 = (1 - nh) / 2;

  return [
    { x: x0, y: y0 },
    { x: x0 + nw, y: y0 },
    { x: x0 + nw, y: y0 + nh },
    { x: x0, y: y0 + nh },
  ];
}

/**
 * Solve an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting.
 * Used to compute exact projective homography coefficients.
 */
function solve8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Compute 3x3 projective homography matrix mapping 4 source points -> 4 dest points.
 * Returned as flat 9-element row-major array [h00, h01, h02, h10, h11, h12, h20, h21, 1].
 */
export function computeHomography(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D],
): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);

    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const h = solve8x8(A, b);
  if (!h) return null;
  return [...h, 1];
}

/** Map a 2D point using a 3x3 homography matrix. */
export function applyHomography(H: number[], p: Point2D): Point2D {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  const invW = Math.abs(w) < 1e-12 ? 1 : 1 / w;
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) * invW,
    y: (H[3] * p.x + H[4] * p.y + H[5]) * invW,
  };
}

/** Check if a quad is close to the full uncropped image rectangle. */
export function isFullQuad(quad: CropQuad, epsilon = 0.005): boolean {
  return (
    Math.abs(quad[0].x) < epsilon &&
    Math.abs(quad[0].y) < epsilon &&
    Math.abs(quad[1].x - 1) < epsilon &&
    Math.abs(quad[1].y) < epsilon &&
    Math.abs(quad[2].x - 1) < epsilon &&
    Math.abs(quad[2].y - 1) < epsilon &&
    Math.abs(quad[3].x) < epsilon &&
    Math.abs(quad[3].y - 1) < epsilon
  );
}

/** Convert millimeters to PDF points (1 inch = 25.4 mm = 72 pt). */
export function mmToPt(mm: number): number {
  return (mm * 72) / 25.4;
}

/** Get PDF page dimensions in points for the selected size and orientation. */
export function getPdfPageSizePt(
  size: PdfPageSize,
  orientation: PdfOrientation,
  customWidthMm: number,
  customHeightMm: number,
  imgWidth?: number,
  imgHeight?: number,
): { width: number; height: number } {
  let wMm = 210;
  let hMm = 297;

  switch (size) {
    case 'a3':
      wMm = 297;
      hMm = 420;
      break;
    case 'a4':
      wMm = 210;
      hMm = 297;
      break;
    case 'a5':
      wMm = 148;
      hMm = 210;
      break;
    case 'letter':
      wMm = 215.9;
      hMm = 279.4;
      break;
    case 'legal':
      wMm = 215.9;
      hMm = 355.6;
      break;
    case 'custom':
      wMm = clamp(customWidthMm || 210, 40, 1200);
      hMm = clamp(customHeightMm || 297, 40, 1200);
      break;
  }

  const isLandscape =
    orientation === 'landscape' ||
    (orientation === 'auto' && imgWidth && imgHeight ? imgWidth > imgHeight : false);

  if (isLandscape && wMm < hMm) {
    const tmp = wMm;
    wMm = hMm;
    hMm = tmp;
  } else if (!isLandscape && orientation === 'portrait' && wMm > hMm) {
    const tmp = wMm;
    wMm = hMm;
    hMm = tmp;
  }

  return { width: mmToPt(wMm), height: mmToPt(hMm) };
}

/** Return the 4 edge midpoints in order: [top, right, bottom, left]. */
export function getQuadEdgeMidpoints(quad: CropQuad): [Point2D, Point2D, Point2D, Point2D] {
  const mid = (a: Point2D, b: Point2D): Point2D => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  return [
    mid(quad[0], quad[1]), // top: TL -> TR
    mid(quad[1], quad[2]), // right: TR -> BR
    mid(quad[2], quad[3]), // bottom: BR -> BL
    mid(quad[3], quad[0]), // left: BL -> TL
  ];
}

/** Return the geometric centroid (average of 4 corners) of a crop quad. */
export function getQuadCentroid(quad: CropQuad): Point2D {
  return {
    x: (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4,
    y: (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4,
  };
}

/**
 * Translate the entire 4-sided quad by (dx, dy) while strictly preserving
 * its shape, rotation, and dimensions. Clamps dx/dy so every corner stays inside [0, 1].
 */
export function translateQuad(quad: CropQuad, dx: number, dy: number): CropQuad {
  const minX = Math.min(...quad.map((p) => p.x));
  const maxX = Math.max(...quad.map((p) => p.x));
  const minY = Math.min(...quad.map((p) => p.y));
  const maxY = Math.max(...quad.map((p) => p.y));

  const safeDx = clamp(dx, -minX, 1 - maxX);
  const safeDy = clamp(dy, -minY, 1 - maxY);

  return quad.map((p) => ({
    x: clamp(p.x + safeDx, 0, 1),
    y: clamp(p.y + safeDy, 0, 1),
  })) as CropQuad;
}

/**
 * Move one edge of the quad (0=top, 1=right, 2=bottom, 3=left) by (dx, dy),
 * shifting its two connected corners together while keeping the edge inside [0, 1]
 * and maintaining a minimum size gap from the opposite edge.
 */
export function moveQuadEdge(
  quad: CropQuad,
  edgeIdx: 0 | 1 | 2 | 3,
  dx: number,
  dy: number,
  minSpan = 0.06,
): CropQuad {
  const next = quad.map((p) => ({ ...p })) as CropQuad;
  const edgePairs: ReadonlyArray<[number, number]> = [
    [0, 1], // top
    [1, 2], // right
    [2, 3], // bottom
    [3, 0], // left
  ];
  const oppPairs: ReadonlyArray<[number, number]> = [
    [3, 2], // opposite of top is bottom
    [0, 3], // opposite of right is left
    [0, 1], // opposite of bottom is top
    [1, 2], // opposite of left is right
  ];

  const [iA, iB] = edgePairs[edgeIdx];
  const [oA, oB] = oppPairs[edgeIdx];
  const a = next[iA];
  const b = next[iB];

  // For top/bottom edges move along Y; for left/right move along X.
  // Project cleanly along the edge's outward/inward axis so straight & tilted edges behave naturally.
  let shiftX = 0;
  let shiftY = 0;

  if (edgeIdx === 0 || edgeIdx === 2) {
    const oppMinY = Math.min(next[oA].y, next[oB].y);
    const oppMaxY = Math.max(next[oA].y, next[oB].y);
    if (edgeIdx === 0) {
      const maxAllowedDy = oppMinY - minSpan - Math.max(a.y, b.y);
      const minAllowedDy = -Math.min(a.y, b.y);
      shiftY = clamp(dy, minAllowedDy, Math.max(minAllowedDy, maxAllowedDy));
    } else {
      const minAllowedDy = oppMaxY + minSpan - Math.min(a.y, b.y);
      const maxAllowedDy = 1 - Math.max(a.y, b.y);
      shiftY = clamp(dy, Math.min(maxAllowedDy, minAllowedDy), maxAllowedDy);
    }
    // Allow subtle horizontal slide along with top/bottom drag for tilted quads
    const minAllowedX = -Math.min(a.x, b.x);
    const maxAllowedX = 1 - Math.max(a.x, b.x);
    shiftX = clamp(dx * 0.25, minAllowedX, maxAllowedX);
  } else {
    const oppMinX = Math.min(next[oA].x, next[oB].x);
    const oppMaxX = Math.max(next[oA].x, next[oB].x);
    if (edgeIdx === 3) {
      const maxAllowedDx = oppMinX - minSpan - Math.max(a.x, b.x);
      const minAllowedDx = -Math.min(a.x, b.x);
      shiftX = clamp(dx, minAllowedDx, Math.max(minAllowedDx, maxAllowedDx));
    } else {
      const minAllowedDx = oppMaxX + minSpan - Math.min(a.x, b.x);
      const maxAllowedDx = 1 - Math.max(a.x, b.x);
      shiftX = clamp(dx, Math.min(maxAllowedDx, minAllowedDx), maxAllowedDx);
    }
    const minAllowedY = -Math.min(a.y, b.y);
    const maxAllowedY = 1 - Math.max(a.y, b.y);
    shiftY = clamp(dy * 0.25, minAllowedY, maxAllowedY);
  }

  next[iA] = {
    x: clamp(a.x + shiftX, 0, 1),
    y: clamp(a.y + shiftY, 0, 1),
  };
  next[iB] = {
    x: clamp(b.x + shiftX, 0, 1),
    y: clamp(b.y + shiftY, 0, 1),
  };
  return next;
}

