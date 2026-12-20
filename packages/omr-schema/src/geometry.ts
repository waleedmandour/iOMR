/**
 * Pure projective geometry for the scan pipeline: 4-point homography (DLT)
 * + over-determined least-squares homography via normal equations, with a
 * tiny dependency-free linear solver. Runs in Node tests and in the PWA
 * worker unchanged.
 */

export interface Pt {
  x: number;
  y: number;
}

export type Homography = Float64Array; // 9 entries, row-major 3x3, [8] = 1

/** Gaussian elimination with partial pivoting; returns null if singular. */
export function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    }
    if (Math.abs(m[piv][col]) < 1e-12) return null;
    [m[col], m[piv]] = [m[piv], m[col]];
    const d = m[col][col];
    for (let c = col; c <= n; c++) m[col][c] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row) => row[n]);
}

/**
 * Exact homography from 4 point correspondences (src page-mm → dst image-px).
 * Points are TL, TR, BR, BL in matching order.
 */
export function homography4(src: Pt[], dst: Pt[]): Homography {
  if (src.length !== 4 || dst.length !== 4) throw new Error("need exactly 4 pairs");
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const s = solveLinear(A, b);
  if (!s) throw new Error("degenerate point set: homography undefined");
  return Float64Array.from([...s, 1]);
}

/** Least-squares homography from N ≥ 4 correspondences (normal equations). */
export function homographyLS(src: Pt[], dst: Pt[]): Homography {
  if (src.length < 4 || src.length !== dst.length) {
    throw new Error("need at least 4 matching pairs");
  }
  // Normal equations for the 8 unknowns.
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const atb = new Array<number>(8).fill(0);
  const addRow = (r: number[], w: number): void => {
    for (let i = 0; i < 8; i++) {
      atb[i] += r[i] * w;
      for (let j = 0; j < 8; j++) ata[i][j] += r[i] * r[j];
    }
  };
  for (let i = 0; i < src.length; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    addRow([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    addRow([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const s = solveLinear(ata, atb);
  if (!s) throw new Error("degenerate point set: homography undefined");
  return Float64Array.from([...s, 1]);
}

export function applyH(h: Homography, x: number, y: number): Pt {
  const den = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / den, y: (h[3] * x + h[4] * y + h[5]) / den };
}

/** Homography mapping dst → src (inverts the given mapping). */
export function invertH(h: Homography): Homography {
  const [a, b, c, d, e, f, g, i, j] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8]];
  // Adjugate of a 3x3 (projective inverse up to scale; renormalise h33 = 1).
  const A = e * j - f * i;
  const B = c * i - b * j;
  const C = b * f - c * e;
  const D = f * g - d * j;
  const E = a * j - c * g;
  const F = c * d - a * f;
  const G = d * i - e * g;
  const H = b * g - a * i;
  const I = a * e - b * d;
  const det = a * A + b * D + c * G;
  if (Math.abs(det) < 1e-12) throw new Error("homography is singular");
  return Float64Array.from([A / det, B / det, C / det, D / det, E / det, F / det, G / det, H / det, I / det]);
}

/** RMS reprojection error over the correspondence set. */
export function rmsResidual(h: Homography, src: Pt[], dst: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    const p = applyH(h, src[i].x, src[i].y);
    sum += (p.x - dst[i].x) ** 2 + (p.y - dst[i].y) ** 2;
  }
  return Math.sqrt(sum / src.length);
}

/** Convexity + aspect sanity for the page quad predicted by a homography. */
export function quadIsPlausible(h: Homography, pageW: number, pageH: number): boolean {
  const quad = [
    applyH(h, 0, 0),
    applyH(h, pageW, 0),
    applyH(h, pageW, pageH),
    applyH(h, 0, pageH),
  ];
  const cross = (o: Pt, a: Pt, b: Pt): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]);
    if (Math.abs(c) < 1e-6) return false;
    const s = Math.sign(c);
    if (sign === 0) sign = s;
    else if (s !== sign) return false; // non-convex
  }
  const dist = (p: Pt, q: Pt): number => Math.hypot(p.x - q.x, p.y - q.y);
  const sides = [
    dist(quad[0], quad[1]),
    dist(quad[1], quad[2]),
    dist(quad[2], quad[3]),
    dist(quad[3], quad[0]),
  ];
  const ratio = Math.min(sides[0], sides[2]) / Math.max(sides[0], sides[2]);
  if (ratio < 0.5) return false; // width/height sheared beyond recognition
  return true;
}
