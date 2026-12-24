/**
 * Pure-JS manifest rasterizer + camera-style warp. Node-testable (no
 * canvas): renders the pristine sheet (or a synthetically filled one) to a
 * grayscale Float32 image. Used by round-trip tests, the PWA e2e fixture
 * generator, and mini camera-sim checks — NOT by the product scanner.
 */
import type { SheetManifest } from "@iomr/schema";
import { markerBitsFor } from "./dicts.js";
import { qrMatrixFor } from "./qr.js";
import { packTemplateQr } from "@iomr/schema";
import { homography4, invertH, applyH, type Pt } from "@iomr/schema";

export interface FillSpec {
  /** Question fills: keys `${q}:${option}` e.g. "5:B". */
  questions?: Set<string>;
  /** Digit fills: keys `${grid}:${col}:${value}` e.g. "id:2:5". */
  digits?: Set<string>;
  /** Handwritten "ink" fraction drawn inside short-answer boxes (0..1). */
  shortInk?: Array<number>;
}

export interface RenderOptions {
  pxPerMm: number;
  fills?: FillSpec;
  /** Multiplicative illumination gradient strength (0..0.6). */
  illum?: number;
  /** Gaussian noise sigma (0..0.2). */
  noise?: number;
  /** PRNG seed (deterministic output). */
  seed?: number;
}

export interface GrayImage {
  w: number;
  h: number;
  data: Float32Array; // row-major, 1 = white
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function renderSheet(manifest: SheetManifest, opts: RenderOptions): GrayImage {
  const pxPerMm = opts.pxPerMm;
  const w = Math.round((manifest.page.w / 1000) * pxPerMm);
  const h = Math.round((manifest.page.h / 1000) * pxPerMm);
  const data = new Float32Array(w * h).fill(1);
  const rnd = mulberry32(opts.seed ?? 12345);
  const mm2px = (um: number): number => (um / 1000) * pxPerMm;
  const setPx = (x: number, y: number, v: number, overwrite = false): void => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return;
    data[yi * w + xi] = overwrite ? v : Math.min(data[yi * w + xi], v);
  };

  const disc = (cxUm: number, cyUm: number, rUm: number, v: number, overwrite = false): void => {
    const cx = mm2px(cxUm);
    const cy = mm2px(cyUm);
    const r = Math.max(1, mm2px(rUm));
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) setPx(x, y, v, overwrite);
      }
    }
  };

  const square = (x0Um: number, y0Um: number, sideUm: number, v: number, overwrite = false): void => {
    const x0 = mm2px(x0Um);
    const y0 = mm2px(y0Um);
    const x1 = mm2px(x0Um + sideUm);
    const y1 = mm2px(y0Um + sideUm);
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
        setPx(x, y, v, overwrite);
      }
    }
  };

  const ring = (cxUm: number, cyUm: number, rUm: number, strokeUm: number, v: number): void => {
    const cx = mm2px(cxUm);
    const cy = mm2px(cyUm);
    const rOut = mm2px(rUm + strokeUm / 2);
    const rIn = mm2px(Math.max(0.01, rUm - strokeUm / 2));
    const rOut2 = rOut * rOut;
    const rIn2 = rIn * rIn;
    for (let y = Math.floor(cy - rOut); y <= Math.ceil(cy + rOut); y++) {
      for (let x = Math.floor(cx - rOut); x <= Math.ceil(cx + rOut); x++) {
        const d2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (d2 <= rOut2 && d2 >= rIn2) setPx(x, y, v);
      }
    }
  };

  const rectStroke = (rect: [number, number, number, number], strokeUm: number, v: number): void => {
    const [x, y, bw, bh] = rect.map((v2) => mm2px(v2));
    const s = Math.max(0.6, mm2px(strokeUm));
    for (let yy = Math.round(y); yy <= Math.round(y + bh); yy++) {
      for (let xx = Math.round(x); xx <= Math.round(x + bw); xx++) {
        const onEdge =
          xx <= x + s || xx >= x + bw - s || yy <= y + s || yy >= y + bh - s;
        if (onEdge) setPx(xx, yy, v);
      }
    }
  };

  const hline = (x1Um: number, x2Um: number, yUm: number, strokeUm: number, v: number): void => {
    const y = mm2px(yUm);
    const s = Math.max(0.6, mm2px(strokeUm) / 2);
    for (let xx = Math.round(mm2px(x1Um)); xx <= Math.round(mm2px(x2Um)); xx++) {
      for (let yy = Math.round(y - s); yy <= Math.round(y + s); yy++) setPx(xx, yy, v);
    }
  };

  // markers (bit 1 = white cell, S-9)
  const bits = markerBitsFor(manifest.markers.map((m) => m.id));
  for (const m of manifest.markers) {
    const b = bits.find((x) => x.id === m.id);
    if (!b) throw new Error(`no bits for ${m.id}`);
    const x0 = m.center[0] - m.side / 2;
    const y0 = m.center[1] - m.side / 2;
    const cell = m.side / b.n;
    square(x0, y0, m.side, 0); // solid black square (exactly side mm)
    for (let r = 0; r < b.n; r++) {
      for (let c = 0; c < b.n; c++) {
        if (b.bits[r * b.n + c] === 1) {
          square(x0 + c * cell, y0 + r * cell, cell, 1, true);
        }
      }
    }
  }

  // template QR(s): two-up pages carry one per half-sheet
  const qrRects = manifest.qrs?.length ? manifest.qrs.map((q) => q.rect) : [manifest.qr.rect];
  for (const [qx, qy, qs] of qrRects) {
    const qr = qrMatrixFor(packTemplateQr(manifest.spec.templateId, manifest.layoutHash));
    const qmod = qs / qr.n;
    for (let r = 0; r < qr.n; r++) {
      for (let c = 0; c < qr.n; c++) {
        if (qr.modules[r * qr.n + c] === 1) {
          square(qx + c * qmod, qy + r * qmod, qmod, 0);
        }
      }
    }
  }

  // dashed cut line between two-up halves (kept clear of every marker)
  if (manifest.cutLine) {
    const cy = mm2px(manifest.cutLine.y);
    const step = 6;
    const seg = 3.5;
    for (let x = 14; x < manifest.page.w / 1000 - 14; x += step) {
      hline(x * 1000, Math.min(x + seg, manifest.page.w / 1000 - 14) * 1000, manifest.cutLine.y, 500, 0);
    }
  }

  // header boxes + digit write boxes + short-answer boxes
  rectStroke(manifest.header.nameBox.rect, 400, 0);
  rectStroke(manifest.header.collegeBox.rect, 400, 0);
  for (const wb of manifest.digitWriteBoxes) rectStroke(wb.rect, 400, 0);
  for (const t of manifest.textBoxes) {
    rectStroke(t.rect, 400, 0);
    hline(t.rect[0] + 1000, t.rect[0] + t.rect[2] - 1000, t.baselineY, 300, 0.55);
    const ink = opts.fills?.shortInk?.[t.index];
    if (ink) {
      // crude synthetic handwriting: dark blobs along the baseline
      const rnd2 = mulberry32(1000 + t.index);
      const n = Math.max(4, Math.round(ink * 60));
      for (let i = 0; i < n; i++) {
        const bx = t.rect[0] + 6000 + rnd2() * (t.rect[2] - 14000);
        const by = t.baselineY - 2500 + rnd2() * 3500;
        disc(bx, by, 900 + rnd2() * 500, 0.12);
      }
    }
  }

  // bubbles
  for (const b of manifest.bubbles) {
    if (b.filled) {
      disc(b.cx, b.cy, b.r * 0.85, 0.08);
    } else {
      ring(b.cx, b.cy, b.r, 250, 0.12);
    }
    if (b.kind === "question") {
      const key = `${b.q}:${b.option}`;
      if (opts.fills?.questions?.has(key)) disc(b.cx, b.cy, b.r * 0.85, 0.08);
    } else if (opts.fills?.digits?.has(`${b.grid}:${b.col}:${b.value}`)) {
      disc(b.cx, b.cy, b.r * 0.85, 0.08);
    }
  }

  // illumination gradient + sensor noise (S-10: no normalisation here —
  // the grader handles it inside the measurement step)
  if (opts.illum) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const f = 1 - opts.illum * ((x + y) / (w + h));
        data[y * w + x] *= f;
      }
    }
  }
  if (opts.noise) {
    for (let i = 0; i < data.length; i++) {
      const u = Math.max(1e-9, rnd());
      const n = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
      data[i] = Math.min(1, Math.max(0, data[i] + n * opts.noise));
    }
  }

  return { w, h, data };
}

/**
 * Camera-style warp: places the rendered page into an output frame at the
 * given corner positions (image px), simulating rotation/shear/scale.
 * Nearest-neighbour inverse mapping; background fills the rest.
 */
export function warpSheet(
  src: GrayImage,
  corners: [Pt, Pt, Pt, Pt], // where page TL, TR, BR, BL land in the output
  outW: number,
  outH: number,
  bg = 0.6,
  seed = 99,
): GrayImage {
  const out = new Float32Array(outW * outH).fill(bg);
  const rnd = mulberry32(seed);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, bg + (rnd() - 0.5) * 0.12));
  const srcCorners: [Pt, Pt, Pt, Pt] = [
    { x: 0, y: 0 },
    { x: src.w, y: 0 },
    { x: src.w, y: src.h },
    { x: 0, y: src.h },
  ];
  const H = homography4(srcCorners, corners);
  const Hinv = invertH(H);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const p = applyH(Hinv, x, y);
      const sx = Math.round(p.x);
      const sy = Math.round(p.y);
      if (sx >= 0 && sy >= 0 && sx < src.w && sy < src.h) {
        out[y * outW + x] = src.data[sy * src.w + sx];
      }
    }
  }
  return { w: outW, h: outH, data: out };
}

/** Convert a GrayImage to RGBA (js-aruco2 consumes RGBA). */
export function grayToRgba(img: GrayImage): Uint8ClampedArray {
  const out = new Uint8ClampedArray(img.w * img.h * 4);
  for (let i = 0; i < img.w * img.h; i++) {
    const v = Math.round(img.data[i] * 255);
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Bilinear grayscale sample at fractional pixel coordinates. */
export function sampleBilinear(img: GrayImage, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (xx: number, yy: number): number => {
    const xi = Math.min(img.w - 1, Math.max(0, xx));
    const yi = Math.min(img.h - 1, Math.max(0, yy));
    return img.data[yi * img.w + xi];
  };
  const v00 = at(x0, y0);
  const v10 = at(x0 + 1, y0);
  const v01 = at(x0, y0 + 1);
  const v11 = at(x0 + 1, y0 + 1);
  return v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy;
}

/**
 * Sample a bubble's measurement window through a page-mm → image-px
 * homography: inner disc 0.7 r (FILL_DISC_FACTOR) and annulus 1.15–1.55 r.
 */
export function sampleBubbleWindow(
  img: GrayImage,
  H: Float64Array,
  cxUm: number,
  cyUm: number,
  rUm: number,
  samplesPerRing = 48,
): { inner: number[]; annulus: number[] } {
  const inner: number[] = [];
  const annulus: number[] = [];
  const mm = (um: number) => um / 1000;
  const pt = (angle: number, radiusUm: number) => {
    const p = applyH(H, mm(cxUm) + Math.cos(angle) * mm(radiusUm), mm(cyUm) + Math.sin(angle) * mm(radiusUm));
    return p;
  };
  // inner disc: concentric rings at 0, 0.35r, 0.7r
  for (const rr of [0, 0.35, 0.7]) {
    const radiusUm = rUm * rr * 1.0;
    const n = rr === 0 ? 1 : samplesPerRing / 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rr;
      const p = pt(a, radiusUm);
      inner.push(sampleBilinear(img, p.x, p.y));
    }
  }
  // annulus 1.15r–1.55r in two rings
  for (const rr of [1.15, 1.55]) {
    for (let i = 0; i < samplesPerRing / 2; i++) {
      const a = (i / (samplesPerRing / 2)) * Math.PI * 2 + rr;
      const p = pt(a, rUm * rr);
      annulus.push(sampleBilinear(img, p.x, p.y));
    }
  }
  return { inner, annulus };
}
