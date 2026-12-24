/**
 * Scan pipeline library — pure functions shared by the scan worker and the
 * Node tests. Implements the STUDENT SCAN PIPELINE from the repo docs:
 *   1. search copy (short edge 1200 px, S-8) → js-aruco2 detection
 *   2. expected-ids + phantom filter (largest quad per id, S-11)
 *      + page-quad plausibility via homography fit (capture page C-01 upgrade)
 *   3. full-resolution homography page mm → image px
 *   4. illumination-normalized bubble measurement (0.7 r disc, S-10)
 *   5. decision zones: bubbles per-question rule, digit grids per D-21
 */
import { AR } from "@iomr/render/detector";
import {
  applyH,
  homography4,
  quadIsPlausible,
  gradeBubbles,
  decideQuestion,
  decideDigit,
  type Pt,
  type QuestionOutcome,
  type DigitOutcome,
  type BubbleWindow,
} from "@iomr/schema";
import type { SheetManifest } from "@iomr/schema";

export interface ArucoModule {
  AR: {
    Detector: new (opts?: { dictionaryName?: string }) => {
      detectImage: (
        w: number,
        h: number,
        data: Uint8ClampedArray | Uint8Array,
      ) => Array<{ id: number; corners: Array<{ x: number; y: number }> }>;
    };
  };
}
void (0 as unknown as ArucoModule);

export const SEARCH_SHORT_EDGE = 1200; // px, S-8
export const BUBBLE_GATE_PXMM = 8;
export const HANDWRITING_GATE_PXMM = 11.8;

export interface GrayView {
  w: number;
  h: number;
  /** grayscale 0..1, 1 = white, row-major */
  data: Float32Array;
}

export interface DetectedMarkers {
  /** page-mm → full-res image px homography */
  H: Float64Array;
  pxPerMm: number;
  centers: Array<Pt>;
  searchFound: number;
  candidatesKept: number;
}

export type DetectionOutcome =
  | { ok: true; markers: DetectedMarkers }
  | {
      ok: false;
      reason: "no-markers" | "wrong-template" | "low-resolution" | "degenerate";
      detail: string;
    };

/**
 * One printable sheet on the page: full-page sheets use marker ids 0-3
 * (v6); two-up pages carry TWO groups (ids 0-3 top half, 4-7 bottom half,
 * v7). Marker centres and expected ids come from the MANIFEST (v0.3 brief:
 * no hardcoding) — centres in PAGE MM, y-range limits which bubbles belong
 * to this sheet.
 */
export interface SheetGroup {
  index: number;
  markerIds: number[];
  /** page-mm quad in markerIds order (TL, TR, BR, BL per manifest order) */
  pageQuadMm: Array<Pt>;
  /** full-page µm y range of this sheet's bubbles */
  yRange: [number, number];
}

export function sheetGroups(manifest: SheetManifest): SheetGroup[] {
  if (manifest.sheets?.length) {
    const h = manifest.page.h;
    return manifest.sheets.map((sh, index) => {
      const pageQuadMm = sh.markerIds.map((id) => {
        const m = manifest.markers.find((x) => x.id === id);
        if (!m) throw new Error(`manifest has no marker id ${id}`);
        return { x: m.center[0] / 1000, y: m.center[1] / 1000 };
      });
      const originY = sh.origin[1];
      const nextOrigin = manifest.sheets![index + 1]?.origin[1] ?? h;
      return { index, markerIds: [...sh.markerIds], pageQuadMm, yRange: [originY, nextOrigin] };
    });
  }
  // v6 single sheet: manifest order (ids 0-3), full page
  const pageQuadMm = manifest.markers.map((m) => ({ x: m.center[0] / 1000, y: m.center[1] / 1000 }));
  return [{ index: 0, markerIds: manifest.markers.map((m) => m.id), pageQuadMm, yRange: [0, manifest.page.h] }];
}

export interface DetectedGroup {
  index: number;
  H: Float64Array;
  pxPerMm: number;
  centers: Array<Pt>;
}

export interface GroupsDetection {
  groups: DetectedGroup[];
  searchFound: number;
  candidatesKept: number;
}

export type GroupsOutcome =
  | { ok: true; found: GroupsDetection }
  | {
      ok: false;
      reason: "no-markers" | "wrong-template" | "low-resolution" | "degenerate";
      detail: string;
    };

/**
 * Detect the corner markers of EVERY printable sheet group on the page
 * (one group for full-page sheets, two for two-up) and fit a homography
 * per complete group. Marker centres and expected ids come from the
 * manifest — no hardcoded insets, no id ceiling.
 */
export function detectSheetGroups(
  rgba: Uint8ClampedArray,
  fullW: number,
  fullH: number,
  manifest: SheetManifest,
): GroupsOutcome {
  const scale = Math.min(1, SEARCH_SHORT_EDGE / Math.min(fullW, fullH));
  const dw = Math.max(32, Math.round(fullW * scale));
  const dh = Math.max(32, Math.round(fullH * scale));
  const small = downscaleRgba(rgba, fullW, fullH, dw, dh);
  const detector = new AR.Detector({ dictionaryName: "ARUCO_MIP_36h12" });
  const found = detector.detectImage(dw, dh, small);

  const groups = sheetGroups(manifest);
  const expectedIds = new Set(groups.flatMap((g) => g.markerIds));

  // keep, per expected id, the LARGEST quad (phantoms sit inside real
  // markers and are smaller — S-11 measured behaviour)
  const byId = new Map<number, { corners: Array<{ x: number; y: number }>; area: number }>();
  for (const m of found) {
    if (!expectedIds.has(m.id)) continue;
    const area = quadArea(m.corners);
    const prev = byId.get(m.id);
    if (!prev || area > prev.area) byId.set(m.id, { corners: m.corners, area });
  }
  // area-consistency guard across ALL detected ids (phantom rejection, S-11)
  if (byId.size >= 4) {
    const areas = [...byId.values()].map((v) => v.area).sort((a, b) => a - b);
    const median = (areas[Math.floor(areas.length / 2 - 1)] + areas[Math.floor(areas.length / 2)]) / 2;
    for (const [id, v] of [...byId]) {
      if (v.area < 0.25 * median || v.area > 4 * median) byId.delete(id);
    }
  }

  const inv = 1 / scale;
  const foundGroups: DetectedGroup[] = [];
  for (const g of groups) {
    const quads = g.markerIds.map((id) => byId.get(id));
    if (quads.some((q) => !q)) continue; // this sheet is not fully visible
    const fullCenters = quads.map((q) => {
      const cs = q!.corners;
      return {
        x: (cs.reduce((a, p) => a + p.x, 0) / 4) * inv,
        y: (cs.reduce((a, p) => a + p.y, 0) / 4) * inv,
      };
    });
    let H: Float64Array;
    try {
      H = homography4(g.pageQuadMm, fullCenters);
    } catch (e) {
      return { ok: false, reason: "degenerate", detail: String((e as Error).message) };
    }
    if (!quadIsPlausible(H, manifest.page.w / 1000, manifest.page.h / 1000)) {
      return {
        ok: false,
        reason: "degenerate",
        detail: "The corner markers do not form a plausible page quad. Retake the photo straight-on, with all dark corner squares visible.",
      };
    }
    // px/mm by least squares over the six marker-pair distances
    let num = 0;
    let den = 0;
    for (let i = 0; i < g.pageQuadMm.length; i++) {
      for (let j = i + 1; j < g.pageQuadMm.length; j++) {
        const dmm = Math.hypot(g.pageQuadMm[i].x - g.pageQuadMm[j].x, g.pageQuadMm[i].y - g.pageQuadMm[j].y);
        const dpx = Math.hypot(fullCenters[i].x - fullCenters[j].x, fullCenters[i].y - fullCenters[j].y);
        num += dpx * dmm;
        den += dmm * dmm;
      }
    }
    foundGroups.push({ index: g.index, H, pxPerMm: num / den, centers: fullCenters });
  }

  if (foundGroups.length === 0) {
    return {
      ok: false,
      reason: "no-markers",
      detail: `Found ${byId.size}/${expectedIds.size} corner markers. Fill more of the frame, avoid shadows and glare, hold the phone parallel to the sheet, then retake.`,
    };
  }
  return { ok: true, found: { groups: foundGroups, searchFound: found.length, candidatesKept: byId.size } };
}

/** RGBA (Uint8ClampedArray) → grayscale view. */
export function toGray(data: Uint8ClampedArray | Uint8Array, w: number, h: number): GrayView {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    out[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return { w, h, data: out };
}

export function bilinear(img: GrayView, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (xx: number, yy: number): number => {
    const xi = Math.min(img.w - 1, Math.max(0, xx));
    const yi = Math.min(img.h - 1, Math.max(0, yy));
    return img.data[yi * img.w + xi];
  };
  return (
    at(x0, y0) * (1 - fx) * (1 - fy) +
    at(x0 + 1, y0) * fx * (1 - fy) +
    at(x0, y0 + 1) * (1 - fx) * fy +
    at(x0 + 1, y0 + 1) * fx * fy
  );
}

function quadArea(c: Array<{ x: number; y: number }>): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = c[i];
    const q = c[(i + 1) % 4];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
}

/**
 * Detect the four corner markers and fit the page→image homography.
 * Runs on a search copy (short edge 1200) then scales up to full res.
 */
export function detectSheet(
  rgba: Uint8ClampedArray,
  fullW: number,
  fullH: number,
  pageWmm: number,
  pageHmm: number,
): DetectionOutcome {
  const scale = Math.min(1, SEARCH_SHORT_EDGE / Math.min(fullW, fullH));
  const dw = Math.max(32, Math.round(fullW * scale));
  const dh = Math.max(32, Math.round(fullH * scale));
  const small = downscaleRgba(rgba, fullW, fullH, dw, dh);
  const detector = new AR.Detector({ dictionaryName: "ARUCO_MIP_36h12" });
  const found = detector.detectImage(dw, dh, small);

  // keep, per expected id, the LARGEST quad (phantoms sit inside real
  // markers and are smaller — S-11 measured behaviour)
  const byId = new Map<number, { corners: Array<{ x: number; y: number }>; area: number }>();
  for (const m of found) {
    if (m.id < 0 || m.id > 3) continue;
    const area = quadArea(m.corners);
    const prev = byId.get(m.id);
    if (!prev || area > prev.area) byId.set(m.id, { corners: m.corners, area });
  }
  // area-consistency guard: phantoms decoded INSIDE real markers are much
  // smaller than the real marker quads (S-11). A real marker set must have
  // comparable areas; a phantom filling in for a missing corner is rejected.
  if (byId.size === 4) {
    const areas = [...byId.values()].map((v) => v.area).sort((a, b) => a - b);
    const median = (areas[1] + areas[2]) / 2;
    for (const [id, v] of [...byId]) {
      if (v.area < 0.25 * median || v.area > 4 * median) byId.delete(id);
    }
  }
  if (byId.size < 4) {
    return {
      ok: false,
      reason: "no-markers",
      detail: `Found ${byId.size}/4 corner markers. Fill more of the frame, avoid shadows and glare, hold the phone parallel to the sheet, then retake.`,
    };
  }

  const searchCenters = [0, 1, 2, 3].map((id) => {
    const cs = byId.get(id)!.corners;
    return {
      x: cs.reduce((a, p) => a + p.x, 0) / 4,
      y: cs.reduce((a, p) => a + p.y, 0) / 4,
    };
  });

  const inv = 1 / scale;
  const fullCenters = searchCenters.map((p) => ({ x: p.x * inv, y: p.y * inv }));

  const pageQuad: Array<Pt> = markerCentersMm(pageWmm, pageHmm);
  let H: Float64Array;
  try {
    H = homography4(pageQuad, fullCenters);
  } catch (e) {
    return { ok: false, reason: "degenerate", detail: String((e as Error).message) };
  }
  if (!quadIsPlausible(H, pageWmm, pageHmm)) {
    return {
      ok: false,
      reason: "degenerate",
      detail: "The four corner markers do not form a plausible page quad. Retake the photo straight-on, with all four dark squares visible.",
    };
  }

  // px/mm by least squares over the six marker-pair distances (capture page)
  let num = 0;
  let den = 0;
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const dmm = Math.hypot(pageQuad[i].x - pageQuad[j].x, pageQuad[i].y - pageQuad[j].y);
      const dpx = Math.hypot(fullCenters[i].x - fullCenters[j].x, fullCenters[i].y - fullCenters[j].y);
      num += dpx * dmm;
      den += dmm * dmm;
    }
  }
  const pxPerMm = num / den;

  return {
    ok: true,
    markers: {
      H,
      pxPerMm,
      centers: fullCenters,
      searchFound: found.length,
      candidatesKept: byId.size,
    },
  };
}

export function markerCentersMm(pageWmm: number, pageHmm: number): Array<Pt> {
  const c = 20; // inset 12 mm + side/2 8 mm
  return [
    { x: c, y: c },
    { x: pageWmm - c, y: c },
    { x: pageWmm - c, y: pageHmm - c },
    { x: c, y: pageHmm - c },
  ];
}

/** Simple box-filter downscale of RGBA. */
export function downscaleRgba(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dw * dh * 4);
  const xs = sw / dw;
  const ys = sh / dh;
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * ys);
    const y1 = Math.min(sh, Math.max(y0 + 1, Math.floor((y + 1) * ys)));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * xs);
      const x1 = Math.min(sw, Math.max(x0 + 1, Math.floor((x + 1) * xs)));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * sw + xx) * 4;
          r += src[i];
          g += src[i + 1];
          b += src[i + 2];
          n++;
        }
      }
      const o = (y * dw + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Sample one bubble's measurement window through the homography. */
export function sampleWindow(
  img: GrayView,
  H: Float64Array,
  cxUm: number,
  cyUm: number,
  rUm: number,
): BubbleWindow {
  const inner: number[] = [];
  const annulus: number[] = [];
  const mm = (um: number) => um / 1000;
  const at = (xMm: number, yMm: number): number => {
    const p = applyH(H, xMm, yMm);
    return bilinear(img, p.x, p.y);
  };
  inner.push(at(mm(cxUm), mm(cyUm)));
  for (const rr of [0.35, 0.7]) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rr;
      inner.push(at(mm(cxUm) + Math.cos(a) * mm(rUm * rr), mm(cyUm) + Math.sin(a) * mm(rUm * rr)));
    }
  }
  for (const rr of [1.15, 1.55]) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rr;
      annulus.push(at(mm(cxUm) + Math.cos(a) * mm(rUm * rr), mm(cyUm) + Math.sin(a) * mm(rUm * rr)));
    }
  }
  return { inner, annulus };
}

export interface GradedSheet {
  questions: QuestionOutcome[];
  idDigits: Array<DigitOutcome>;
  sectionDigits: Array<DigitOutcome>;
}

/** Grade all bubbles of a manifest on the sampled image. `yRange` limits
 * the bubbles to one printed sheet (two-up pages carry two). */
export function gradeSheet(manifest: SheetManifest, img: GrayView, H: Float64Array, yRange?: [number, number]): GradedSheet {
  const inRange = (cy: number): boolean =>
    !yRange || (cy >= yRange[0] && cy < yRange[1]);
  const questionBubbles = manifest.bubbles.filter(
    (b): b is Extract<(typeof manifest.bubbles)[number], { kind: "question" }> => b.kind === "question" && inRange(b.cy),
  );
  const letters = ["A", "B", "C", "D", "E"];
  const questions: QuestionOutcome[] = [];
  const qnums = [...new Set(questionBubbles.map((b) => b.q))].sort((a, b) => a - b);
  for (const q of qnums) {
    const row = questionBubbles.filter((b) => b.q === q);
    const windows = row.map((b) => sampleWindow(img, H, b.cx, b.cy, b.r));
    questions.push(decideQuestion(q, letters, gradeBubbles(windows)));
  }

  const digitBubbles = manifest.bubbles.filter(
    (b): b is Extract<(typeof manifest.bubbles)[number], { kind: "digit" }> => b.kind === "digit" && inRange(b.cy),
  );
  const idDigits: DigitOutcome[] = [];
  for (let col = 0; col < manifest.header.studentIdGrid.cols; col++) {
    const row = digitBubbles.filter((b) => b.grid === "id" && b.col === col);
    const windows = row.map((b) => sampleWindow(img, H, b.cx, b.cy, b.r));
    idDigits.push(decideDigit(col, gradeBubbles(windows)));
  }
  const sectionDigits: DigitOutcome[] = [];
  for (let col = 0; col < manifest.header.sectionGrid.cols; col++) {
    const row = digitBubbles.filter((b) => b.grid === "section" && b.col === col);
    const windows = row.map((b) => sampleWindow(img, H, b.cx, b.cy, b.r));
    sectionDigits.push(decideDigit(col, gradeBubbles(windows)));
  }
  return { questions, idDigits, sectionDigits };
}

/**
 * Rectify a handwritten answer box into an upright grayscale crop.
 * The blank gate uses the inner ROI excluding ±1 mm bands (policy §5).
 */
export interface RectifiedBox {
  w: number;
  h: number;
  gray: Float32Array;
  inkFraction: number;
}

export function rectifyBox(
  img: GrayView,
  H: Float64Array,
  rectUm: [number, number, number, number],
  pxPerMmOut: number,
): RectifiedBox {
  const [xUm, yUm, wUm, hUm] = rectUm;
  const w = Math.max(8, Math.round((wUm / 1000) * pxPerMmOut));
  const h = Math.max(8, Math.round((hUm / 1000) * pxPerMmOut));
  const gray = new Float32Array(w * h);
  const mm = (um: number) => um / 1000;
  const x0mm = mm(xUm);
  const y0mm = mm(yUm);
  const stepXmm = (wUm / 1000) / w;
  const stepYmm = (hUm / 1000) / h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = applyH(H, x0mm + (x + 0.5) * stepXmm, y0mm + (y + 0.5) * stepYmm);
      gray[y * w + x] = bilinear(img, p.x, p.y);
    }
  }
  const band = Math.max(1, Math.round(pxPerMmOut * 1.0));
  let ink = 0;
  let n = 0;
  let white = 0;
  for (let y = band; y < h - band * 2; y++) {
    for (let x = band; x < w - band * 2; x++) {
      const v = gray[y * w + x];
      if (v > white) white = v;
      n++;
    }
  }
  const t = Math.max(0.45, white * 0.72);
  for (let y = band; y < h - band * 2; y++) {
    for (let x = band; x < w - band * 2; x++) {
      if (gray[y * w + x] < t) ink++;
    }
  }
  return { w, h, gray, inkFraction: n > 0 ? ink / n : 0 };
}
