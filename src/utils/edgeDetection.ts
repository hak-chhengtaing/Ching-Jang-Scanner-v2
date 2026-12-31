import type { CropQuad, EdgeDetectionResult, Point2D } from '../types/scanner';
import { clamp, orderQuadCorners } from './geometry';

const DEFAULT_FALLBACK_QUAD: CropQuad = [
  { x: 0.05, y: 0.05 },
  { x: 0.95, y: 0.05 },
  { x: 0.95, y: 0.95 },
  { x: 0.05, y: 0.95 },
];

/** Shoelace formula area for a polygon in normalized [0..1] coordinates. */
export function polygonArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

/** Estimate subtle tilt angle from the top and bottom edges of an ordered quad. */
export function estimateTiltAngleDeg(quad: CropQuad, imgW: number, imgH: number): number {
  const [tl, tr, br, bl] = quad.map((p) => ({ x: p.x * imgW, y: p.y * imgH }));
  const topAngle = (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI;
  const botAngle = (Math.atan2(br.y - bl.y, br.x - bl.x) * 180) / Math.PI;
  const avg = (topAngle + botAngle) / 2;
  if (Math.abs(avg) < 0.35 || Math.abs(avg) > 18) return 0;
  return Math.round(-avg * 2) / 2;
}

/** Cross product (o -> a) x (o -> b). */
function cross(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Monotone chain convex hull on 2D points. */
export function convexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points.slice();
  const sorted = points.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** Distance from point p to segment (a, b). */
function pointToSegmentDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Simplify a closed convex hull down to at most 4 corners using Visvalingam-style area removal. */
function simplifyHullToQuad(hull: Point2D[]): Point2D[] | null {
  if (hull.length < 4) return null;
  let pts = hull.slice();
  // Remove collinear/tiny jitter vertices first until <= 24 vertices for speed
  while (pts.length > 4) {
    let minArea = Infinity;
    let removeIdx = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const triArea = Math.abs(cross(prev, curr, next)) * 0.5;
      if (triArea < minArea) {
        minArea = triArea;
        removeIdx = i;
      }
    }
    pts.splice(removeIdx, 1);
  }
  return pts.length === 4 ? pts : null;
}

/**
 * Find the best 4-corner quadrilateral fitting a convex hull by evaluating
 * the maximum-area/best-fit simplification using both Visvalingam pruning and
 * hull edge extension (handles slightly rounded paper corners or clipped shadow corners).
 */
function approximateBestQuadFromHull(hull: Point2D[]): Point2D[] | null {
  if (hull.length < 4) return null;
  if (hull.length === 4) return hull;

  const visv = simplifyHullToQuad(hull);
  if (!visv) return null;

  // Candidate 2: Find the 4 longest hull edges / directions and intersect their lines
  // (great when a paper corner is rounded or partly occluded by a finger/shadow)
  const n = hull.length;
  const edges: Array<{ a: Point2D; b: Point2D; len: number; angle: number }> = [];
  for (let i = 0; i < n; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0.015) {
      edges.push({ a, b, len, angle: Math.atan2(b.y - a.y, b.x - a.x) });
    }
  }

  // Group collinear/near-parallel hull edges into up to 4 dominant sides
  const angleDiff = (a: number, b: number) => {
    let d = Math.abs(a - b);
    while (d > Math.PI) d = Math.abs(d - Math.PI * 2);
    return Math.min(d, Math.PI - d);
  };

  // Pick 4 strongest mutually non-parallel edges
  edges.sort((e1, e2) => e2.len - e1.len);
  const chosen: typeof edges = [];
  for (const e of edges) {
    if (chosen.length === 4) break;
    const tooParallelAndClose = chosen.some((c) => {
      if (angleDiff(c.angle, e.angle) > 0.28) return false;
      const midE = { x: (e.a.x + e.b.x) * 0.5, y: (e.a.y + e.b.y) * 0.5 };
      return pointToSegmentDist(midE, c.a, c.b) < 0.14;
    });
    if (!tooParallelAndClose) chosen.push(e);
  }

  const hullArea = polygonArea(hull);
  const visvArea = polygonArea(visv);

  if (chosen.length === 4) {
    // Sort chosen lines cyclically by centroid angle of their midpoints
    const cx = chosen.reduce((s, e) => s + (e.a.x + e.b.x) * 0.5, 0) / 4;
    const cy = chosen.reduce((s, e) => s + (e.a.y + e.b.y) * 0.5, 0) / 4;
    chosen.sort(
      (e1, e2) =>
        Math.atan2((e1.a.y + e1.b.y) * 0.5 - cy, (e1.a.x + e1.b.x) * 0.5 - cx) -
        Math.atan2((e2.a.y + e2.b.y) * 0.5 - cy, (e2.a.x + e2.b.x) * 0.5 - cx),
    );

    const intersections: Point2D[] = [];
    let valid = true;
    for (let i = 0; i < 4; i++) {
      const l1 = chosen[i];
      const l2 = chosen[(i + 1) % 4];
      const p = intersectLines(l1.a, l1.b, l2.a, l2.b);
      if (!p || p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05) {
        valid = false;
        break;
      }
      intersections.push({ x: clamp(p.x, 0.005, 0.995), y: clamp(p.y, 0.005, 0.995) });
    }
    if (valid && intersections.length === 4 && isConvexQuad(intersections)) {
      const intArea = polygonArea(intersections);
      // Prefer line-intersection quad when it tightly wraps the hull without exploding
      if (intArea >= hullArea * 0.85 && intArea <= hullArea * 1.28 && intArea >= visvArea * 0.96) {
        return intersections;
      }
    }
  }

  return visv;
}

function intersectLines(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): Point2D | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  return { x: a1.x + t * dax, y: a1.y + t * day };
}

function isConvexQuad(pts: Point2D[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cr = cross(a, b, c);
    if (Math.abs(cr) < 1e-6) continue;
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return sign !== 0;
}

function checkInteriorAngles(quad: CropQuad): { ok: boolean; minAngle: number; maxAngle: number } {
  let minAngle = 180;
  let maxAngle = 0;
  for (let i = 0; i < 4; i++) {
    const prev = quad[(i + 3) % 4];
    const curr = quad[i];
    const next = quad[(i + 1) % 4];
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 0.04 || l2 < 0.04) return { ok: false, minAngle: 0, maxAngle: 180 };
    const cos = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
    const deg = (Math.acos(cos) * 180) / Math.PI;
    if (deg < minAngle) minAngle = deg;
    if (deg > maxAngle) maxAngle = deg;
  }
  return {
    ok: minAngle >= 32 && maxAngle <= 152,
    minAngle,
    maxAngle,
  };
}

/** Measure how strongly the Sobel gradient supports the 4 segments of a candidate quad. */
function measureEdgeSupport(
  quad: CropQuad,
  grad: Float32Array,
  w: number,
  h: number,
  edgeRef: number,
): number {
  if (edgeRef <= 1e-3) return 0;
  let hitSum = 0;
  let totalSamples = 0;
  const samplesPerSide = 28;
  const searchRadius = Math.max(2, Math.round(Math.min(w, h) * 0.014));

  for (let s = 0; s < 4; s++) {
    const a = quad[s];
    const b = quad[(s + 1) % 4];
    const nx = -(b.y - a.y);
    const ny = b.x - a.x;
    const nlen = Math.hypot(nx, ny) || 1;
    const ux = nx / nlen;
    const uy = ny / nlen;

    for (let k = 2; k <= samplesPerSide - 2; k++) {
      const t = k / samplesPerSide;
      const sx = (a.x + (b.x - a.x) * t) * (w - 1);
      const sy = (a.y + (b.y - a.y) * t) * (h - 1);
      let best = 0;
      for (let r = -searchRadius; r <= searchRadius; r++) {
        const px = Math.round(sx + ux * r);
        const py = Math.round(sy + uy * r);
        if (px >= 1 && px < w - 1 && py >= 1 && py < h - 1) {
          const val = grad[py * w + px];
          if (val > best) best = val;
        }
      }
      hitSum += Math.min(1, best / edgeRef);
      totalSamples++;
    }
  }
  return totalSamples > 0 ? hitSum / totalSamples : 0;
}

/** Fast separable morphological dilation followed by erosion (closing) to bridge thick text bars, creases, and shadow gaps. */
function morphClose(mask: Uint8Array, w: number, h: number, radius = 2): Uint8Array {
  if (radius <= 0) return mask;
  const dilH = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let any = 0;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let xx = x0; xx <= x1; xx++) {
        if (mask[row + xx]) {
          any = 1;
          break;
        }
      }
      dilH[row + x] = any;
    }
  }
  const dil = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      let any = 0;
      for (let yy = y0; yy <= y1; yy++) {
        if (dilH[yy * w + x]) {
          any = 1;
          break;
        }
      }
      dil[y * w + x] = any;
    }
  }
  const eroH = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let all = 1;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let xx = x0; xx <= x1; xx++) {
        if (!dil[row + xx]) {
          all = 0;
          break;
        }
      }
      eroH[row + x] = all;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      let all = 1;
      for (let yy = y0; yy <= y1; yy++) {
        if (!eroH[yy * w + x]) {
          all = 0;
          break;
        }
      }
      out[y * w + x] = all;
    }
  }
  return out;
}

interface ComponentCandidate {
  boundary: Point2D[];
  areaRatio: number;
  touchesBorderCount: number;
  isLarge: boolean;
}

/** Extract connected components from binary mask and collect boundary points of significant ones. */
function extractComponents(mask: Uint8Array, w: number, h: number): {
  largest: ComponentCandidate | null;
  largeCount: number;
  candidates: ComponentCandidate[];
} {
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const minPixels = Math.max(80, Math.round(w * h * 0.055));
  const candidates: ComponentCandidate[] = [];

  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    const boundary: Point2D[] = [];
    let borderTouches = 0;
    let minX = w, maxX = 0, minY = h, maxY = 0;

    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur / w) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const left = x > 0 ? mask[cur - 1] : 0;
      const right = x < w - 1 ? mask[cur + 1] : 0;
      const up = y > 0 ? mask[cur - w] : 0;
      const down = y < h - 1 ? mask[cur + w] : 0;

      if (!left || !right || !up || !down) {
        boundary.push({ x: x / w, y: y / h });
        if (x <= 1 || x >= w - 2 || y <= 1 || y >= h - 2) borderTouches++;
      }

      if (x > 0 && left && !visited[cur - 1]) {
        visited[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (x < w - 1 && right && !visited[cur + 1]) {
        visited[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (y > 0 && up && !visited[cur - w]) {
        visited[cur - w] = 1;
        queue[tail++] = cur - w;
      }
      if (y < h - 1 && down && !visited[cur + w]) {
        visited[cur + w] = 1;
        queue[tail++] = cur + w;
      }
    }

    const areaRatio = tail / (w * h);
    if (tail >= minPixels && areaRatio <= 0.96 && boundary.length >= 16) {
      candidates.push({
        boundary,
        areaRatio,
        touchesBorderCount: borderTouches,
        isLarge: areaRatio >= 0.065,
      });
    }
  }

  candidates.sort((a, b) => b.areaRatio - a.areaRatio);
  const largeCount = candidates.filter((c) => c.isLarge).length;
  return {
    largest: candidates[0] ?? null,
    largeCount,
    candidates: candidates.slice(0, 3),
  };
}

/** Compute Otsu threshold from a grayscale histogram (0..255). */
function computeOtsuThreshold(gray: Float32Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    hist[clamp(Math.round(gray[i]), 0, 255)]++;
  }
  const total = gray.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

/** Score a candidate quad and return null if geometrically invalid or implausible. */
function scoreCandidateQuad(
  rawQuad: Point2D[],
  grad: Float32Array,
  w: number,
  h: number,
  edgeRef: number,
  sourceBonus: number,
): { quad: CropQuad; score: number; edgeSupport: number; area: number } | null {
  if (rawQuad.length !== 4) return null;
  const ordered = orderQuadCorners(rawQuad);
  if (!isConvexQuad(ordered)) return null;

  const area = polygonArea(ordered);
  if (area < 0.085 || area > 0.965) return null;

  const angleCheck = checkInteriorAngles(ordered);
  if (!angleCheck.ok) return null;

  // Reject razor-thin slivers (aspect ratio > 5:1)
  const topLen = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
  const botLen = Math.hypot(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y);
  const leftLen = Math.hypot(ordered[3].x - ordered[0].x, ordered[3].y - ordered[0].y);
  const rightLen = Math.hypot(ordered[2].x - ordered[1].x, ordered[2].y - ordered[1].y);
  const maxSide = Math.max(topLen, botLen, leftLen, rightLen);
  const minSide = Math.min(topLen, botLen, leftLen, rightLen);
  if (minSide < 0.08 || maxSide / Math.max(1e-4, minSide) > 6.5) return null;

  // Penalize quads hugging all 4 full-frame edges (usually background rather than a page)
  const borderPad = 0.015;
  const borderCorners = ordered.filter(
    (p) => p.x <= borderPad || p.x >= 1 - borderPad || p.y <= borderPad || p.y >= 1 - borderPad,
  ).length;
  const borderPenalty = borderCorners >= 4 ? 0.25 : borderCorners === 3 ? 0.08 : 0;

  const edgeSupport = measureEdgeSupport(ordered, grad, w, h, edgeRef);

  // Sweet-spot area reward (documents usually occupy 15%-88% of photo)
  const areaScore = area >= 0.14 && area <= 0.88 ? 0.22 : 0.1;

  // Opposite-side length consistency (allows strong trapezoid perspective while ruling out random shards)
  const lrRatio = Math.min(leftLen, rightLen) / Math.max(1e-4, Math.max(leftLen, rightLen));
  const tbRatio = Math.min(topLen, botLen) / Math.max(1e-4, Math.max(topLen, botLen));
  const shapeScore = (lrRatio * 0.5 + tbRatio * 0.5) * 0.16;

  const score = clamp(edgeSupport * 0.56 + areaScore + shapeScore + sourceBonus - borderPenalty, 0, 1);

  return {
    quad: ordered.map((p) => ({
      x: clamp(p.x, 0.005, 0.995),
      y: clamp(p.y, 0.005, 0.995),
    })) as CropQuad,
    score,
    edgeSupport,
    area,
  };
}

/**
 * Pure-TS multi-channel document edge & perspective quadrilateral detector.
 * Runs cleanly in both Browser and Node.js unit tests using raw RGBA pixel buffers.
 *
 * Strategies combined:
 *  1. Bright-paper Otsu & border-adaptive mask (classic desk shots + diagonal tilts).
 *  2. Illumination-flattened (shadow-compensated) local contrast mask (shadows across page).
 *  3. Dark-document mask (dark cards/folders on light/white desk).
 *  4. Chroma / color-distance mask against border color (white paper on wood/colored/gray desks).
 *  5. Sobel gradient contour + morphological close mask (white paper on light-gray background).
 *
 * Every candidate extracts connected-component boundary -> convex hull -> 4-corner quad
 * (Visvalingam + dominant-line intersection) and is scored by real gradient edge support.
 */
export function detectDocumentEdgesFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  origWidth = w,
  origHeight = h,
): EdgeDetectionResult {
  const n = w * h;
  if (w < 16 || h < 16 || rgba.length < n * 4) {
    return {
      quad: DEFAULT_FALLBACK_QUAD,
      detected: false,
      status: 'not-detected',
      confidence: 0,
      suggestedAngleDeg: 0,
      candidateCount: 0,
    };
  }

  // 1) Luminance + smoothed luminance (5-tap Gaussian approximation)
  const rawGray = new Float32Array(n);
  const sat = new Float32Array(n);
  const colR = new Float32Array(n);
  const colG = new Float32Array(n);
  const colB = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    colR[i] = r;
    colG[i] = g;
    colB[i] = b;
    rawGray[i] = r * 0.299 + g * 0.587 + b * 0.114;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    sat[i] = mx > 0 ? (mx - mn) / mx : 0;
  }

  const gray = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) {
        gray[idx] = rawGray[idx];
      } else {
        gray[idx] =
          (rawGray[idx - w - 1] +
            rawGray[idx - w] * 2 +
            rawGray[idx - w + 1] +
            rawGray[idx - 1] * 2 +
            rawGray[idx] * 4 +
            rawGray[idx + 1] * 2 +
            rawGray[idx + w - 1] +
            rawGray[idx + w] * 2 +
            rawGray[idx + w + 1]) /
          16;
      }
    }
  }

  // 2) Sobel gradient magnitude (used both for edge strategy and scoring ALL candidates!)
  const grad = new Float32Array(n);
  let sumGrad = 0;
  let maxGrad = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const gx =
        -gray[idx - w - 1] +
        gray[idx - w + 1] -
        2 * gray[idx - 1] +
        2 * gray[idx + 1] -
        gray[idx + w - 1] +
        gray[idx + w + 1];
      const gy =
        -gray[idx - w - 1] -
        2 * gray[idx - w] -
        gray[idx - w + 1] +
        gray[idx + w - 1] +
        2 * gray[idx + w] +
        gray[idx + w + 1];
      const mag = Math.hypot(gx, gy);
      grad[idx] = mag;
      sumGrad += mag;
      if (mag > maxGrad) maxGrad = mag;
    }
  }
  const meanGrad = sumGrad / n;
  const edgeRef = Math.max(meanGrad * 3.0, maxGrad * 0.22, 24);

  // Border background color stats (sample 4% frame ring)
  const bPad = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  let bSumG = 0, bSumR = 0, bSumGr = 0, bSumB = 0, bSumSat = 0, bCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < bPad || x >= w - bPad || y < bPad || y >= h - bPad) {
        const idx = y * w + x;
        bSumG += gray[idx];
        bSumR += colR[idx];
        bSumGr += colG[idx];
        bSumB += colB[idx];
        bSumSat += sat[idx];
        bCount++;
      }
    }
  }
  const borderMean = bCount > 0 ? bSumG / bCount : 128;
  const borderR = bCount > 0 ? bSumR / bCount : 128;
  const borderG = bCount > 0 ? bSumGr / bCount : 128;
  const borderB = bCount > 0 ? bSumB / bCount : 128;
  const borderSat = bCount > 0 ? bSumSat / bCount : 0;

  let bVarSum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < bPad || x >= w - bPad || y < bPad || y >= h - bPad) {
        const d = gray[y * w + x] - borderMean;
        bVarSum += d * d;
      }
    }
  }
  const borderStd = bCount > 0 ? Math.sqrt(bVarSum / bCount) : 20;

  // Center brightness check
  let cSum = 0, cCnt = 0;
  for (let y = Math.round(h * 0.25); y < Math.round(h * 0.75); y++) {
    for (let x = Math.round(w * 0.25); x < Math.round(w * 0.75); x++) {
      cSum += gray[y * w + x];
      cCnt++;
    }
  }
  const centerMean = cCnt > 0 ? cSum / cCnt : 128;
  const brightnessDelta = centerMean - borderMean;

  // Collect candidate binary masks (closing radius=3 bridges thick edge-to-edge header lines & shadows)
  const closeR = Math.max(2, Math.round(Math.min(w, h) * 0.015));
  const masks: Array<{ mask: Uint8Array; bonus: number }> = [];

  // Mask 1: Bright document foreground (Otsu blended with border mean)
  const otsu = computeOtsuThreshold(gray);
  if (brightnessDelta > 8 || otsu - borderMean > 14) {
    const thresh = Math.min(otsu, borderMean + Math.max(12, (otsu - borderMean) * 0.65));
    const m = new Uint8Array(n);
    let fg = 0;
    for (let i = 0; i < n; i++) {
      if (gray[i] >= thresh) {
        m[i] = 1;
        fg++;
      }
    }
    const r = fg / n;
    if (r > 0.08 && r < 0.94) masks.push({ mask: morphClose(m, w, h, closeR), bonus: 0.12 });
  }

  // Mask 2: Dark document foreground on bright/white desk
  if (brightnessDelta < -12 || borderMean - otsu > 18) {
    const thresh = Math.max(otsu, borderMean - Math.max(12, (borderMean - otsu) * 0.65));
    const m = new Uint8Array(n);
    let fg = 0;
    for (let i = 0; i < n; i++) {
      if (gray[i] <= thresh) {
        m[i] = 1;
        fg++;
      }
    }
    const r = fg / n;
    if (r > 0.08 && r < 0.92) masks.push({ mask: morphClose(m, w, h, closeR), bonus: 0.1 });
  }

  // Mask 3: Color-distance mask from border color (beats uneven shadows & colored wood/slate desks)
  {
    const colDistThresh = clamp(Math.max(22, borderStd * 2.1 + 14), 22, 62);
    const m = new Uint8Array(n);
    let fg = 0;
    for (let i = 0; i < n; i++) {
      const dr = colR[i] - borderR;
      const dg = colG[i] - borderG;
      const db = colB[i] - borderB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist >= colDistThresh) {
        m[i] = 1;
        fg++;
      }
    }
    const r = fg / n;
    if (r > 0.08 && r < 0.92) masks.push({ mask: morphClose(m, w, h, closeR), bonus: 0.11 });
  }

  // Mask 4: Shadow-resistant chroma/whiteness mask (white paper on colored desk even under heavy shadow)
  if (borderSat > 0.12) {
    const m = new Uint8Array(n);
    let fg = 0;
    const satCut = Math.max(0.06, borderSat * 0.52);
    for (let i = 0; i < n; i++) {
      if (sat[i] < satCut && gray[i] > 35) {
        m[i] = 1;
        fg++;
      }
    }
    const r = fg / n;
    if (r > 0.08 && r < 0.92) masks.push({ mask: morphClose(m, w, h, closeR), bonus: 0.14 });
  }

  // Mask 5: Sobel edge contour mask (handles white paper on light gray desk with subtle border line)
  if (maxGrad > 18) {
    const edgeThresh = Math.max(meanGrad * 1.9, maxGrad * 0.16, 14);
    const edgeM = new Uint8Array(n);
    let ec = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (grad[idx] >= edgeThresh) {
          edgeM[idx] = 1;
          ec++;
        }
      }
    }
    if (ec > 40 && ec / n < 0.45) {
      // Dilate edge map to close dashed/shadowed borders, then extract largest boundary
      const closed = morphClose(edgeM, w, h, 2);
      masks.push({ mask: closed, bonus: 0.05 });
    }
  }

  // Evaluate all candidate masks and keep highest-scoring verified quad
  let bestResult: {
    quad: CropQuad;
    score: number;
    edgeSupport: number;
    candidateCount: number;
  } | null = null;

  for (const { mask, bonus } of masks) {
    const { largeCount, candidates } = extractComponents(mask, w, h);
    for (const comp of candidates) {
      // Subsample boundary if very dense so convexHull stays ultra fast (<1ms)
      let pts = comp.boundary;
      if (pts.length > 600) {
        const step = Math.ceil(pts.length / 600);
        const sub: Point2D[] = [];
        for (let i = 0; i < pts.length; i += step) sub.push(pts[i]);
        pts = sub;
      }

      const hull = convexHull(pts);
      const quadPts = approximateBestQuadFromHull(hull);
      if (!quadPts) continue;

      const scored = scoreCandidateQuad(quadPts, grad, w, h, edgeRef, bonus);
      if (!scored) continue;

      if (!bestResult || scored.score > bestResult.score) {
        bestResult = {
          quad: scored.quad,
          score: scored.score,
          edgeSupport: scored.edgeSupport,
          candidateCount: Math.max(1, largeCount),
        };
      }
    }
  }

  // Confidence gate: require real edge support so blank/noisy images fall back to manual adjustment
  if (!bestResult || bestResult.score < 0.42 || bestResult.edgeSupport < 0.22) {
    return {
      quad: DEFAULT_FALLBACK_QUAD,
      detected: false,
      status: 'not-detected',
      confidence: bestResult ? Math.min(0.35, bestResult.score) : 0.05,
      suggestedAngleDeg: 0,
      candidateCount: 0,
    };
  }

  const confidence = clamp(bestResult.score, 0.45, 0.98);
  return {
    quad: bestResult.quad,
    detected: true,
    status: bestResult.candidateCount > 1 ? 'multiple' : 'detected',
    confidence,
    suggestedAngleDeg: estimateTiltAngleDeg(bestResult.quad, origWidth, origHeight),
    candidateCount: bestResult.candidateCount,
  };
}
