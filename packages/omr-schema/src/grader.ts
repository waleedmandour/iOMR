/**
 * Pure OMR grading — deterministic, illumination-normalized, review-first.
 * The PWA samples pixels and hands the grader raw grayscale windows; every
 * decision below is testable in Node without a browser.
 *
 * Zones (D-26 / HANDWRITING-POLICY §3): the product default is two zones —
 * AUTO_CONFIRMED and REVIEW. Silent auto-accept of handwriting stays
 * DISABLED until a real-writer risk-coverage study proves ≥ 99.5 %
 * precision at useful coverage; every handwriting literal is REVIEW.
 */
import { FILL_DISC_FACTOR } from "./constants.js";
import type { Zone } from "./types.js";

/** Grayscale samples in [0,1] where 1 = paper white, 0 = black ink. */
export interface BubbleWindow {
  /** Samples inside the 0.7 r fill disc (LAYOUT-CONTRACT §3). */
  inner: number[];
  /** Samples in the 1.15 r–1.55 r annulus around the bubble. */
  annulus: number[];
}

export interface MeasuredFill {
  fill: number; // 0..1 dark-pixel fraction of the inner disc
  background: number; // robust local paper-white estimate
  ok: boolean; // false when sampling looks broken (no paper detected)
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 1;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Illumination-normalized fill measurement (policy: normalisation lives
 * INSIDE the bubble measurement step, S-10). The local paper level comes
 * from the 75th percentile of the annulus (robust against the printed
 * ring, pen overshoot and shadows); a pixel is ink below 0.6 × paper.
 */
export function measureFill(win: BubbleWindow): MeasuredFill {
  const annulus = [...win.annulus].sort((a, b) => a - b);
  const background = quantile(annulus, 0.75);
  const ok = win.inner.length >= 4 && win.annulus.length >= 4 && background > 0.3;
  if (!ok) return { fill: 0, background, ok: false };
  const threshold = background * 0.6;
  let dark = 0;
  for (const v of win.inner) if (v < threshold) dark++;
  return { fill: dark / win.inner.length, background, ok: true };
}

/** A bubble counts as marked above this fill (empty ring ≈ 0.00–0.05). */
export const FILL_MARKED_THRESHOLD = 0.4;

/**
 * A bubble at or above this fill but below FILL_MARKED_THRESHOLD is
 * "faint or partly erased" (provisional threshold — see
 * docs/HB-CALIBRATION-PROTOCOL.md; pencil marks are much lighter than the
 * pen ink the original ROC assumed, and an erasure leaves graphite residue).
 * A faint bubble never counts as marked (no guessing) but flags its row for
 * review instead of silently recording a confident blank.
 */
export const FILL_FAINT_THRESHOLD = 0.15;

export interface GradedBubble {
  index: number;
  fill: number;
  marked: boolean;
  /** Faint or partly erased mark: below the marked threshold, above the
   * faint threshold. Sends the row to review (never auto-scored). */
  faint: boolean;
}

export function gradeBubbles(windows: BubbleWindow[]): GradedBubble[] {
  return windows.map((w, index) => {
    const m = measureFill(w);
    const marked = m.ok && m.fill >= FILL_MARKED_THRESHOLD;
    const faint = m.ok && !marked && m.fill >= FILL_FAINT_THRESHOLD;
    return { index, fill: m.fill, marked, faint };
  });
}

export interface QuestionOutcome {
  q: number;
  markedOptions: string[]; // e.g. ["B"]
  fills: number[];
  zone: Zone;
}

/**
 * Question rule: 0 marks = a confident blank (AUTO_CONFIRMED), exactly one
 * mark = AUTO_CONFIRMED with that answer; ≥ 2 marks ⇒ uncertain ⇒ REVIEW,
 * never guessed. A faint or partly erased bubble also sends the row to
 * REVIEW (a light pencil mark must never be recorded as a confident blank).
 * (The stricter 0-marks ⇒ review rule applies to IDENTIFIER
 * digit grids only, D-21 — a blank identifier cannot be resolved.)
 */
export function decideQuestion(q: number, letters: string[], bubbles: GradedBubble[]): QuestionOutcome {
  const marked = bubbles.filter((b) => b.marked);
  const faint = bubbles.some((b) => b.faint);
  const zone: Zone = marked.length > 1 || faint ? "REVIEW" : "AUTO_CONFIRMED";
  return {
    q,
    markedOptions: marked.map((b) => letters[b.index]),
    fills: bubbles.map((b) => +b.fill.toFixed(3)),
    zone,
  };
}

export interface DigitOutcome {
  col: number;
  digit: number | null;
  uncertain: boolean;
  fills: number[];
}

/** Digit-grid rule (D-21): 0 or ≥ 2 shaded digits ⇒ uncertain ⇒ review;
 * a faint or partly erased bubble also forces review. */
export function decideDigit(col: number, bubbles: GradedBubble[]): DigitOutcome {
  const marked = bubbles.filter((b) => b.marked);
  const uncertain = marked.length !== 1 || bubbles.some((b) => b.faint);
  return {
    col,
    digit: marked.length === 1 ? marked[0].index : null,
    uncertain,
    fills: bubbles.map((b) => +b.fill.toFixed(3)),
  };
}

// ---------------------------------------------------------------------------
// Literal handwriting grading (HANDWRITING-POLICY §1-§2): literal reading,
// no spell correction; normalisation is used for comparison only.
// ---------------------------------------------------------------------------

/** UK → US spelling pairs (both directions expand the KEY side only). */
export const UK_US_VARIANTS: ReadonlyArray<readonly [string, string]> = [
  ["colour", "color"], ["harbour", "harbor"], ["favour", "favor"],
  ["behaviour", "behavior"], ["labour", "labor"], ["centre", "center"],
  ["metre", "meter"], ["theatre", "theater"], ["fibre", "fiber"],
  ["litre", "liter"], ["recognise", "recognize"], ["organise", "organize"],
  ["apologise", "apologize"], ["realise", "realize"], ["specialise", "specialize"],
  ["criticise", "criticize"], ["analyse", "analyze"], ["paralyse", "paralyze"],
  ["defence", "defense"], ["licence", "license"], ["offence", "offense"],
  ["practise", "practice"], ["travelling", "traveling"], ["cancelled", "canceled"],
  ["modelled", "modeled"], ["labelled", "labeled"], ["jewellery", "jewelry"],
  ["programme", "program"], ["enrolment", "enrollment"], ["fulfil", "fulfill"],
  ["skilful", "skillful"], ["cheque", "check"], ["grey", "gray"], ["tyre", "tire"],
  ["aeroplane", "airplane"], ["aluminium", "aluminum"], ["catalogue", "catalog"],
  ["dialogue", "dialog"], ["civilisation", "civilization"], ["sizes", "sizes"],
];

const VARIANT_MAP: Map<string, string[]> = (() => {
  const m = new Map<string, string[]>();
  for (const [uk, us] of UK_US_VARIANTS) {
    if (!m.has(uk)) m.set(uk, []);
    if (!m.has(us)) m.set(us, []);
    m.get(uk)!.push(us);
    m.get(us)!.push(uk);
  }
  return m;
})();

/** Normalise a literal for comparison (never the displayed text). */
export function normalizeLiteral(s: string): string {
  return s
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\.$/, ""); // trailing period stripped from both sides
}

/**
 * Variant expansion of the KEY side only (policy §2). Numeric keys are
 * byte-exact; hyphenated keys never gain deletion variants.
 */
export function variantsOfKey(key: string): string[] {
  const norm = normalizeLiteral(key);
  if (/^\d+([.,]\d+)?$/.test(norm)) return [norm]; // numbers: byte-exact only
  const out = new Set<string>([norm]);
  for (const part of norm.split(" ")) {
    const alts = VARIANT_MAP.get(part);
    if (!alts) continue;
    for (const alt of alts) out.add(norm.replace(part, alt));
  }
  return [...out];
}

export interface LiteralVerdict {
  correct: boolean | null; // null = blank
  matchedVariant: string | null;
}

/** Compare a recognised literal against the key (comparison-only rules). */
export function gradeLiteral(literal: string | null, key: string): LiteralVerdict {
  if (literal === null || normalizeLiteral(literal) === "") {
    return { correct: null, matchedVariant: null };
  }
  const lit = normalizeLiteral(literal);
  for (const v of variantsOfKey(key)) {
    if (lit === v) return { correct: true, matchedVariant: v };
  }
  return { correct: false, matchedVariant: null };
}

/**
 * Blank detection (policy §5): excess ink above the printed template, not
 * a naive 1 % whole-crop gate. `inkFraction` is measured over an inner ROI
 * that excludes the box border and baseline (± 1 mm bands).
 */
export const BLANK_INK_THRESHOLD = 0.015;
export function isBlank(inkFraction: number): boolean {
  return inkFraction < BLANK_INK_THRESHOLD;
}

/**
 * Score a finished scan against an answer key. mcqAnswers maps question
 * numbers to the (already review-confirmed) marked option or null.
 */
export interface ScoreInput {
  mcq: Array<{ q: number; option: string | null; key: string }>;
  short: Array<{ q: number; literal: string | null; key: string; blank: boolean }>;
}

export interface ScoreOutput {
  mcqCorrect: number;
  shortCorrect: number;
  total: number;
  max: number;
}

export function scoreAnswers(input: ScoreInput): ScoreOutput {
  let mcqCorrect = 0;
  for (const m of input.mcq) {
    if (m.option !== null && m.option.toUpperCase() === m.key.toUpperCase()) mcqCorrect++;
  }
  let shortCorrect = 0;
  for (const s of input.short) {
    if (!s.blank && s.literal !== null && gradeLiteral(s.literal, s.key).correct) shortCorrect++;
  }
  return {
    mcqCorrect,
    shortCorrect,
    total: mcqCorrect + shortCorrect,
    max: input.mcq.length + input.short.length,
  };
}
