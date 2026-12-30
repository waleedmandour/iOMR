/**
 * Reader v2 — continuous darkness measurement with a per-sheet empty
 * baseline. rc.2 accuracy work (plan: "improve reading accuracy").
 *
 * Why v1 fails on light pencil: measureFill counts a pixel as ink only
 * below 0.6 × paper, so a graphite mark lighter than that cut-off is
 * literally invisible (pilot finding 2). v2 measures darkness
 * CONTINUOUSLY relative to the local paper level and decides each row by
 * comparing its bubbles against a per-sheet empty baseline and against
 * each other.
 *
 * Decision rule per row (review-first, plan §1):
 *   - exactly one clear mark, everything else indistinguishable from
 *     empty paper  → AUTO_CONFIRMED with that option;
 *   - everything indistinguishable from empty → confident blank;
 *   - anything in between → REVIEW (never a confident blank, never a
 *     silently accepted answer). Two measurable marks with one much
 *     darker → REVIEW with the darker one SUGGESTED via markedOptions.
 *
 * Invariant (plan §1): a bubble measurably darker than the sheet's empty
 * baseline can never be part of a confident blank row — classification
 * only yields "empty" within tight margins above the baseline.
 *
 * All thresholds are PROVISIONAL until calibrated on real HB pencil marks
 * (docs/HB-CALIBRATION-PROTOCOL.md, D-40). They are exported constants so
 * the calibration can move them in one place.
 */
import { FILL_DISC_FACTOR } from "./constants.js";
import type { Zone } from "./types.js";
import type { QuestionOutcome, DigitOutcome } from "./grader.js";

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 1;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function median(values: number[]): number {
  return quantile([...values].sort((a, b) => a - b), 0.5);
}

/** A bubble rectified into a small grayscale patch plus annulus samples. */
export interface BubblePatch {
  w: number;
  h: number;
  /** row-major grayscale in [0,1] (1 = paper white), half-width 1.6 r */
  data: Float32Array;
  /** printed bubble radius in PATCH pixels (patch side spans 3.2 r) */
  rPx: number;
}

export interface BubbleWindowV2 {
  patch: BubblePatch;
  /** samples in the 1.15 r–1.55 r annulus around the bubble (as v1). */
  annulus: number[];
}

export interface MeasuredBubbleV2 {
  /** v1-compatible dark-pixel fraction at 0.6 × paper (for comparison). */
  fill: number;
  /** robust local paper level (annulus 75th percentile, as v1). */
  background: number;
  /** mean relative darkness of the 0.7 r disc:
   *  mean over disc of max(0, (paper − v) / paper). Noise-robust, blur-
   *  robust, illumination-invariant; ~0 for empty bubbles. */
  meanDark: number;
  /** mean darkness of the darkest 12 % of disc pixels — catches small
   *  solid marks (dots, ticks, crosses) that barely move the mean. */
  darkPeak: number;
  /** fraction of the disc occupied by the largest connected dark region
   *  (pixels with darkness > V2_REGION_DARK_MIN). */
  regionFrac: number;
  /** mean darkness of that largest connected region (0 when none). */
  regionDark: number;
  ok: boolean;
}

// ---------------------------------------------------------------------------
// Provisional thresholds (HB-CALIBRATION-PROTOCOL; move only with the
// measured table attached, docs/DECISIONS.md D-40).
// ---------------------------------------------------------------------------

/** meanDark within baseline.dark + this (and darkPeak within its margin)
 *  is indistinguishable from empty paper. 0.035 ≈ 4× the empty-bubble
 *  mean-darkness noise floor (~0.008 at σ_noise = 0.02); must stay well
 *  below the darkness of a lightness-0.85 pencil mark (~0.15). */
export const V2_EMPTY_MARGIN_DARK = 0.035;
/** Same idea for darkPeak, whose empty floor is higher (noise tail). */
export const V2_EMPTY_MARGIN_PEAK = 0.06;
/** Absolute floor of the clear-mark test on meanDark. 0.30 corresponds to
 *  reflectance ≤ 0.70; deliberately set BELOW the darkness of a
 *  lightness-0.65 mark (~0.35) and ABOVE any plausible erasure-free noise. */
export const V2_STRONG_MIN = 0.3;
/** A bubble at least this much DARKER than the sheet's reference mark
 *  darkness is treated as a clear mark even below V2_STRONG_MIN. */
export const V2_REF_DROP = 0.1;
/** seed threshold for the sheet reference mark (median of bubbles at or
 *  above this darkness defines the sheet's "normal mark"). */
export const V2_REF_SEED = 0.5;
/** minimum number of seed bubbles for the reference to be trusted. */
export const V2_REF_MIN_COUNT = 4;
/** A connected region darker than this is ink, not paper texture. */
export const V2_REGION_DARK_MIN = 0.35;
/** Smallest connected dark region (as a fraction of the disc) that counts
 *  as measurable ink — a dot/tick/cross, not paper grain. */
export const V2_REGION_MIN_FRAC = 0.02;
/** Darkness gap for "one mark much darker than the other" (suggestion). */
export const V2_SUGGEST_GAP = 0.12;
/** A row's minimum bubble may serve as a LOCAL empty reference (illumi-
 *  nation gradients make the sheet-wide baseline too bright for rows at
 *  the dark end) only when it is itself within this margin of the sheet
 *  baseline — a row whose minimum is a mark or an erasure trace gets no
 *  row reference. */
export const V2_ROW_REF_VALID = 0.1;
/** Row-relative empty margins over the row reference (same reasoning as
 *  the sheet margins; slightly wider for the noise tail). */
export const V2_ROW_MARGIN_DARK = 0.035;
export const V2_ROW_MARGIN_PEAK = 0.06;
/** A bubble whose paper estimate is at sensor saturation while the
 *  sheet's typical paper is below saturation (specular glare) cannot be
 *  measured — it is never "empty" (a washed-out mark must not become a
 *  confident blank) and never "strong"; it forces review. */
export const V2_SATURATED_BACKGROUND = 0.995;
export const V2_SATURATED_SHEET_PAPER = 0.99;

/** Measure one bubble from its rectified patch + annulus samples. */
export function measureBubbleV2(win: BubbleWindowV2): MeasuredBubbleV2 {
  const annulus = [...win.annulus].sort((a, b) => a - b);
  const background = quantile(annulus, 0.75);
  const { w, h, data, rPx } = win.patch;
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const discR = rPx * FILL_DISC_FACTOR;
  const base = { fill: 0, background, meanDark: 0, darkPeak: 0, regionFrac: 0, regionDark: 0, ok: false };
  if (w < 9 || h < 9 || rPx < 2 || annulus.length < 4 || background <= 0.3) return base;

  // darkness map over the 0.7 r disc (FILL_DISC_FACTOR, LAYOUT-CONTRACT §3)
  const darkMap = new Float32Array(w * h);
  const disc: number[] = []; // darkness per disc pixel (order: row-major)
  const discIdx: number[] = [];
  const threshold = background * 0.6;
  let darkCount = 0;
  for (let y = Math.floor(cy - discR); y <= Math.ceil(cy + discR); y++) {
    if (y < 0 || y >= h) continue;
    for (let x = Math.floor(cx - discR); x <= Math.ceil(cx + discR); x++) {
      if (x < 0 || x >= w) continue;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > discR * discR) continue;
      const i = y * w + x;
      const d = Math.min(1, Math.max(0, (background - data[i]) / background));
      darkMap[i] = d;
      disc.push(d);
      discIdx.push(i);
      if (data[i] < threshold) darkCount++;
    }
  }
  const n = disc.length;
  if (n < 20) return base; // too few disc pixels to measure anything

  const sorted = [...disc].sort((a, b) => a - b);
  const meanDark = disc.reduce((a, v) => a + v, 0) / n;
  // darkest 12 % (largest darkness values — sorted ascending)
  const k = Math.max(1, Math.round(n * 0.12));
  let peakSum = 0;
  for (let i = n - k; i < n; i++) peakSum += sorted[i];
  const darkPeak = peakSum / k;

  // largest connected dark region (4-connectivity, iterative flood fill)
  let bestSize = 0;
  let bestSum = 0;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (const start of discIdx) {
    if (seen[start] || darkMap[start] <= V2_REGION_DARK_MIN) continue;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    let size = 0;
    let sum = 0;
    while (stack.length > 0) {
      const i = stack.pop()!;
      size++;
      sum += darkMap[i];
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0 && !seen[i - 1] && darkMap[i - 1] > V2_REGION_DARK_MIN) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && !seen[i + 1] && darkMap[i + 1] > V2_REGION_DARK_MIN) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && !seen[i - w] && darkMap[i - w] > V2_REGION_DARK_MIN) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && !seen[i + w] && darkMap[i + w] > V2_REGION_DARK_MIN) { seen[i + w] = 1; stack.push(i + w); }
    }
    if (size > bestSize) { bestSize = size; bestSum = sum; }
  }

  return {
    fill: darkCount / n,
    background,
    meanDark,
    darkPeak,
    regionFrac: bestSize / n,
    regionDark: bestSize > 0 ? bestSum / bestSize : 0,
    ok: true,
  };
}

// ---------------------------------------------------------------------------
// Sheet context: empty baseline + reference mark darkness
// ---------------------------------------------------------------------------

export interface SheetBaselineV2 {
  /** median over rows of the row's minimum meanDark. */
  dark: number;
  /** median over rows of the row's minimum darkPeak. */
  peak: number;
}

/**
 * Empty-bubble baseline for one sheet, robust to sheets where MOST bubbles
 * are filled: every MCQ row (4-5 options) and digit column (10 digits) is
 * expected to contain at least one empty bubble, so each row's MINIMUM is
 * an empty-paper sample and the median over rows survives rows that have
 * none (e.g. everything erased into one row).
 */
export function estimateBaselineV2(rows: MeasuredBubbleV2[][]): SheetBaselineV2 {
  const darks: number[] = [];
  const peaks: number[] = [];
  for (const row of rows) {
    const usable = row.filter((m) => m.ok);
    if (usable.length === 0) continue;
    darks.push(Math.min(...usable.map((m) => m.meanDark)));
    peaks.push(Math.min(...usable.map((m) => m.darkPeak)));
  }
  if (darks.length === 0) return { dark: 0, peak: 0 };
  return { dark: median(darks), peak: median(peaks) };
}

/**
 * The sheet's reference (typical deliberate-mark) darkness: the median
 * meanDark of bubbles at or above V2_REF_SEED. null when the sheet has too
 * few dark bubbles — then only the absolute floor applies. This is what
 * separates "a light deliberate mark on an all-light sheet" from "an
 * erasure trace lighter than the sheet's real marks".
 */
export function sheetReferenceMark(all: MeasuredBubbleV2[]): number | null {
  const seed = all.filter((m) => m.ok && m.meanDark >= V2_REF_SEED).map((m) => m.meanDark);
  if (seed.length < V2_REF_MIN_COUNT) return null;
  return median(seed);
}

export type BubbleClassV2 = "empty" | "strong" | "weak";

/** Row-local empty reference: the darkest bubble of the row, when it is
 *  itself sheet-level empty (see V2_ROW_REF_VALID). */
export interface RowEmptyRefV2 {
  meanDark: number;
  darkPeak: number;
}

/**
 * Classify one measured bubble against the sheet context:
 *  - "empty": indistinguishable from empty paper — by the sheet baseline
 *    OR by a valid row-local reference (illumination gradients);
 *  - "strong": conclusively a deliberate mark (clear-mark test on meanDark
 *    against max(V2_STRONG_MIN, refMark − V2_REF_DROP));
 *  - "weak": measurably darker than empty but not conclusive — review.
 *
 * A solid dark region (dot/tick/cross) always prevents "empty"; it makes
 * the bubble weak (→ review) unless the clear-mark test passes. A
 * saturated paper estimate (glare) also prevents both — review.
 */
export function classifyBubbleV2(
  m: MeasuredBubbleV2,
  baseline: SheetBaselineV2,
  refMark: number | null,
  rowRef?: RowEmptyRefV2 | null,
  paperP75?: number,
): BubbleClassV2 {
  if (!m.ok) return "weak"; // broken sampling → review-first, never guess
  const hasRegion = m.regionFrac >= V2_REGION_MIN_FRAC && m.regionDark >= V2_REGION_DARK_MIN;
  // specular glare: the paper estimate hit sensor saturation while the
  // sheet's typical paper did not — the measurement is unusable
  const saturated =
    m.background >= V2_SATURATED_BACKGROUND &&
    paperP75 !== undefined &&
    paperP75 < V2_SATURATED_SHEET_PAPER;
  if (saturated) return "weak";
  const emptySheet =
    m.meanDark <= baseline.dark + V2_EMPTY_MARGIN_DARK &&
    m.darkPeak <= baseline.peak + V2_EMPTY_MARGIN_PEAK;
  // rows at the dark end of an illumination gradient compare against
  // their own darkest bubble — but only when that bubble is itself
  // sheet-level empty (so a row of marks/erasure traces has no reference)
  let emptyRow = false;
  if (rowRef && rowRef.meanDark <= baseline.dark + V2_ROW_REF_VALID && rowRef.darkPeak <= baseline.peak + V2_ROW_REF_VALID) {
    emptyRow =
      m.meanDark <= rowRef.meanDark + V2_ROW_MARGIN_DARK &&
      m.darkPeak <= rowRef.darkPeak + V2_ROW_MARGIN_PEAK;
  }
  if ((emptySheet || emptyRow) && !hasRegion) return "empty";
  const floor = refMark !== null ? Math.max(V2_STRONG_MIN, refMark - V2_REF_DROP) : V2_STRONG_MIN;
  if (m.meanDark >= floor) return "strong";
  return "weak";
}

/**
 * The row-local empty reference for `measured`: its darkest bubble, when
 * the row has at least 3 bubbles (MCQ rows and digit columns always do).
 */
export function rowEmptyRefV2(measured: MeasuredBubbleV2[]): RowEmptyRefV2 | null {
  const usable = measured.filter((m) => m.ok);
  if (usable.length < 3) return null;
  let best: MeasuredBubbleV2 | null = null;
  for (const m of usable) if (!best || m.meanDark < best.meanDark) best = m;
  return best ? { meanDark: best.meanDark, darkPeak: best.darkPeak } : null;
}

export interface RowDecisionV2 {
  zone: Zone;
  /** confirmed answers on AUTO_CONFIRMED rows; on REVIEW rows the
   *  suggestion (the one mark that is much darker than the others), if any. */
  markedOptions: string[];
  fills: number[];
  classes: BubbleClassV2[];
}

/**
 * Row rule (plan §1-§2). `letters` maps bubble index → option letter.
 * REVIEW suggestion: the darkest measurable bubble when it beats the
 * second-darkest by ≥ V2_SUGGEST_GAP ("two marks, one much darker:
 * suggest the darker one, but require review"); otherwise no suggestion.
 */
export function decideRowV2(letters: string[], measured: MeasuredBubbleV2[], baseline: SheetBaselineV2, refMark: number | null, paperP75?: number): RowDecisionV2 {
  const rowRef = rowEmptyRefV2(measured);
  const classes = measured.map((m) => classifyBubbleV2(m, baseline, refMark, rowRef, paperP75));
  const strongIdx: number[] = [];
  for (let i = 0; i < classes.length; i++) if (classes[i] === "strong") strongIdx.push(i);
  const fills = measured.map((m) => +m.fill.toFixed(3));
  const common = { fills, classes };
  if (classes.every((c) => c === "empty")) {
    return { zone: "AUTO_CONFIRMED", markedOptions: [], ...common };
  }
  if (strongIdx.length === 1 && classes.every((c, i) => c === "empty" || i === strongIdx[0])) {
    return { zone: "AUTO_CONFIRMED", markedOptions: [letters[strongIdx[0]]], ...common };
  }
  // REVIEW — build the suggestion over the measurable (non-empty) bubbles
  const measurable = measured
    .map((m, i) => ({ i, meanDark: m.ok ? m.meanDark : 0, cls: classes[i] }))
    .filter((x) => x.cls !== "empty")
    .sort((a, b) => b.meanDark - a.meanDark);
  let suggestion: string[] = [];
  if (
    measurable.length >= 1 &&
    (measurable.length === 1 || measurable[0].meanDark >= measurable[1].meanDark + V2_SUGGEST_GAP)
  ) {
    suggestion = [letters[measurable[0].i]];
  }
  return { zone: "REVIEW", markedOptions: suggestion, ...common };
}

/**
 * Digit-grid rule (D-21): exactly one clear mark and everything else
 * indistinguishable from empty resolves the digit; anything else —
 * including a fully blank column — stays uncertain ⇒ review. A blank
 * identifier cannot be resolved.
 */
export function decideDigitRowV2(measured: MeasuredBubbleV2[], baseline: SheetBaselineV2, refMark: number | null, paperP75?: number): DigitOutcome & { classes: BubbleClassV2[] } {
  const rowRef = rowEmptyRefV2(measured);
  const classes = measured.map((m) => classifyBubbleV2(m, baseline, refMark, rowRef, paperP75));
  const strongIdx: number[] = [];
  for (let i = 0; i < classes.length; i++) if (classes[i] === "strong") strongIdx.push(i);
  const certain = strongIdx.length === 1 && classes.every((c, i) => c === "empty" || i === strongIdx[0]);
  return {
    col: -1,
    digit: certain ? strongIdx[0] : null,
    uncertain: !certain,
    fills: measured.map((m) => +m.fill.toFixed(3)),
    classes,
  };
}

// ---------------------------------------------------------------------------
// Sheet-level orchestration
// ---------------------------------------------------------------------------

export interface SheetRowsV2 {
  questions: Array<{ q: number; windows: BubbleWindowV2[] }>;
  idCols: Array<{ windows: BubbleWindowV2[] }>;
  sectionCols: Array<{ windows: BubbleWindowV2[] }>;
}

export interface DecidedSheetV2 {
  questions: QuestionOutcome[];
  idDigits: DigitOutcome[];
  sectionDigits: DigitOutcome[];
  baseline: SheetBaselineV2;
  refMark: number | null;
  /** every bubble's raw measurements, in question/id/section order — for
   *  threshold studies (plan §6: export every bubble's measurements). */
  measurements: MeasuredBubbleV2[];
}

/** Letters per option index (matches pipeline.ts gradeSheet). */
export const V2_LETTERS = ["A", "B", "C", "D", "E"];

/**
 * Decide a whole sheet at once: measure → baseline → reference mark →
 * per-row decisions. Digit outcomes get their real col assigned by the
 * caller's ordering (idCols/sectionCols are given in column order).
 */
export function decideSheetV2(rows: SheetRowsV2): DecidedSheetV2 {
  const qMeasured = rows.questions.map((r) => r.windows.map(measureBubbleV2));
  const idMeasured = rows.idCols.map((r) => r.windows.map(measureBubbleV2));
  const secMeasured = rows.sectionCols.map((r) => r.windows.map(measureBubbleV2));
  const all = [...qMeasured.flat(), ...idMeasured.flat(), ...secMeasured.flat()];
  const baseline = estimateBaselineV2([...qMeasured, ...idMeasured, ...secMeasured]);
  const refMark = sheetReferenceMark(all);
  // sheet paper level (75th percentile of bubble backgrounds) for the
  // glare saturation guard
  const paperP75 = quantile(
    all.filter((m) => m.ok).map((m) => m.background).sort((a, b) => a - b),
    0.75,
  );
  const questions = rows.questions.map((r, i) => {
    const d = decideRowV2(V2_LETTERS, qMeasured[i], baseline, refMark, paperP75);
    return { q: r.q, markedOptions: d.markedOptions, fills: d.fills, zone: d.zone };
  });
  const idDigits = idMeasured.map((m, i) => ({ ...decideDigitRowV2(m, baseline, refMark, paperP75), col: i }));
  const sectionDigits = secMeasured.map((m, i) => ({ ...decideDigitRowV2(m, baseline, refMark, paperP75), col: i }));
  return {
    questions,
    idDigits,
    sectionDigits,
    baseline,
    refMark,
    measurements: [...qMeasured.flat(), ...idMeasured.flat(), ...secMeasured.flat()],
  };
}
