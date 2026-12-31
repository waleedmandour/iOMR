/**
 * Reader v2 unit tests (grader-v2.ts). Each pilot finding gets a
 * failing-then-passing pair: the v1 measurement reproduces the defect,
 * the v2 measurement/decision fixes it. All thresholds exercised here are
 * the provisional grader-v2 constants (HB-CALIBRATION-PROTOCOL).
 */
import { describe, expect, it } from "vitest";
import { measureFill, FILL_FAINT_THRESHOLD, FILL_MARKED_THRESHOLD } from "../src/grader.js";
import {
  measureBubbleV2,
  estimateBaselineV2,
  sheetReferenceMark,
  classifyBubbleV2,
  decideRowV2,
  decideDigitRowV2,
  rowEmptyRefV2,
  V2_EMPTY_MARGIN_DARK,
  V2_EMPTY_MARGIN_PEAK,
  V2_STRONG_MIN,
  type BubbleWindowV2,
  type MeasuredBubbleV2,
} from "../src/grader-v2.js";

const LETTERS = ["A", "B", "C", "D"];

/** mulberry32 — deterministic noise */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A bubble window as the pipeline delivers it to the grader: 64×64 patch
 * (rPx = 20, disc = 14 px) with an optional graphite mark at `level`
 * reflectance (1 = paper) covering `radiusFrac` of the bubble radius.
 */
function win(level: number | null, opts: { radiusFrac?: number; jitter?: number; paper?: number; noise?: number; seed?: number } = {}): BubbleWindowV2 {
  const { radiusFrac = 0.85, jitter = 0, paper = 1, noise = 0.02, seed = 1 } = opts;
  const side = 64;
  const rPx = 20;
  const data = new Float32Array(side * side);
  const r = rng(seed);
  for (let i = 0; i < data.length; i++) data[i] = paper - r() * noise;
  if (level !== null) {
    const cx = 31.5 + jitter * rPx;
    const cy = 31.5 - jitter * rPx;
    const rad = radiusFrac * rPx;
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) {
          const i = y * side + x;
          data[i] = Math.min(data[i], Math.max(0, level + (r() - 0.5) * 0.16));
        }
      }
    }
  }
  const annulus: number[] = [];
  for (const rr of [1.15, 1.55]) for (let i = 0; i < 16; i++) annulus.push(paper - r() * noise);
  return { patch: { w: side, h: side, data, rPx }, annulus };
}

/** v1's view: dense inner-disc samples fed to measureFill (same pixels the
 *  v1 pipeline sampled — it counted only pixels below 0.6 × paper). */
function v1Fill(w: BubbleWindowV2): number {
  const paper = Math.max(...w.annulus);
  const cx = (w.patch.w - 1) / 2;
  const cy = (w.patch.h - 1) / 2;
  const discR = w.patch.rPx * 0.7;
  const inner: number[] = [];
  for (let y = Math.floor(cy - discR); y <= Math.ceil(cy + discR); y++)
    for (let x = Math.floor(cx - discR); x <= Math.ceil(cx + discR); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= discR * discR) inner.push(w.patch.data[y * w.patch.w + x]);
  const annulus = [...w.annulus].sort((a, b) => a - b);
  return measureFill({ inner, annulus }).fill;
}

function empty(): MeasuredBubbleV2 {
  return { fill: 0, background: 1, meanDark: 0, darkPeak: 0, regionFrac: 0, regionDark: 0, ok: true };
}

describe("finding 1+2: light pencil marks (root cause: the 0.6 × paper cut-off)", () => {
  it("v1 measureFill cannot see marks lighter than the cut-off (reproduction)", () => {
    // v1 NEVER auto-confirms a light mark (fill stays under the marked
    // threshold) and levels ≤ 0.6 reflectance are entirely invisible —
    // on the real 33-point sampling pattern level 0.65 lands below the
    // faint threshold too, which is why the pilot saw 93 % silent blanks
    // (the pipeline-level test pins that end-to-end).
    const f65 = v1Fill(win(0.65));
    expect(f65).toBeLessThan(FILL_MARKED_THRESHOLD);
    expect(v1Fill(win(0.75))).toBeLessThan(FILL_FAINT_THRESHOLD);
    expect(v1Fill(win(0.85))).toBeLessThan(FILL_FAINT_THRESHOLD);
    // v1 never marks them either — silent blank with no review flag
    expect(measureFill({ inner: [0.7, 0.72, 0.68, 0.71], annulus: [1, 1, 1, 1] }).fill).toBe(0);
  });

  it("v2 measures light marks continuously (meanDark >> empty margins)", () => {
    for (const level of [0.65, 0.75, 0.85]) {
      const m = measureBubbleV2(win(level));
      expect(m.ok).toBe(true);
      expect(m.meanDark).toBeGreaterThan(V2_EMPTY_MARGIN_DARK + 0.02);
      expect(m.darkPeak).toBeGreaterThan(V2_EMPTY_MARGIN_PEAK + 0.02);
    }
    const emptyBubble = measureBubbleV2(win(null));
    expect(emptyBubble.meanDark).toBeLessThan(0.02);
  });

  it("a row of light marks auto-confirms (uniform light-pencil sheet)", () => {
    // all marks at level 0.65: no darker reference exists, so the absolute
    // floor (0.30) governs — a deliberate mark, not an erasure
    const measured = LETTERS.map((_, i) => measureBubbleV2(win(i === 2 ? 0.65 : null, { seed: 10 + i })));
    const baseline = estimateBaselineV2([measured]);
    expect(baseline.dark).toBeLessThan(0.02);
    const row = decideRowV2(LETTERS, measured, baseline, sheetReferenceMark(measured));
    expect(row.zone).toBe("AUTO_CONFIRMED");
    expect(row.markedOptions).toEqual(["C"]);
  });

  it("very light marks (0.75, 0.85) go to REVIEW — never a confident blank", () => {
    for (const level of [0.75, 0.85]) {
      const measured = LETTERS.map((_, i) => measureBubbleV2(win(i === 0 ? level : null, { seed: 20 + i })));
      const baseline = estimateBaselineV2([measured]);
      const row = decideRowV2(LETTERS, measured, baseline, sheetReferenceMark(measured));
      expect(row.zone).toBe("REVIEW");
      expect(row.markedOptions).toEqual(["A"]); // darkest bubble suggested
    }
  });

  it("the v1 threshold would still be invisible at 0.85 while v2 flags it", () => {
    // sanity: level 0.85 pixels are all ABOVE v1's ink cut-off
    expect(v1Fill(win(0.85))).toBe(0);
    expect(v1Fill(win(0.85))).toBeLessThan(FILL_MARKED_THRESHOLD);
    const m = measureBubbleV2(win(0.85));
    const baseline = estimateBaselineV2([[m, empty()]]);
    expect(classifyBubbleV2(m, baseline, null)).toBe("weak");
  });
});

describe("finding 4: small marks (radius 0.30 of the bubble) never silently blank", () => {
  it("v2 keeps a radius-0.30 mark out of confident blanks (review)", () => {
    const measured = LETTERS.map((_, i) => measureBubbleV2(win(i === 1 ? 0.25 : null, { radiusFrac: 0.3, seed: 30 + i })));
    const baseline = estimateBaselineV2([measured]);
    const row = decideRowV2(LETTERS, measured, baseline, sheetReferenceMark(measured));
    expect(row.zone).toBe("REVIEW"); // not auto-scored, not a confident blank
    expect(row.markedOptions).toEqual(["B"]);
    // and the bigger the disc coverage, the stronger the signal
    const full = measureBubbleV2(win(0.25, { radiusFrac: 0.85, seed: 31 }));
    expect(full.meanDark).toBeGreaterThan(measured[1].meanDark);
  });

  it("a dot / tick / cross (tiny solid region) is measurable ink", () => {
    const m = measureBubbleV2(win(0.25, { radiusFrac: 0.22, seed: 40 }));
    expect(m.meanDark).toBeLessThan(V2_STRONG_MIN); // too small to auto-confirm
    expect(m.darkPeak).toBeGreaterThan(V2_EMPTY_MARGIN_PEAK + 0.02);
    expect(m.regionDark).toBeGreaterThan(0.3);
    const baseline = estimateBaselineV2([[m, empty()]]);
    expect(classifyBubbleV2(m, baseline, null)).toBe("weak"); // → row review
  });
});

describe("finding 5: erasure traces and multiple marks", () => {
  it("an erasure trace with no new answer is REVIEW, never a scored answer", () => {
    // blank row where one bubble carries a ghost at 0.55 (meanDark ≈ 0.45)
    const measured = LETTERS.map((_, i) => measureBubbleV2(win(i === 3 ? 0.55 : null, { seed: 50 + i })));
    // sheet context: real marks elsewhere are dark (level 0.25 → meanDark ≈ 0.75)
    const darkRows: MeasuredBubbleV2[][] = [];
    for (let q = 0; q < 6; q++) darkRows.push(LETTERS.map((_, i) => measureBubbleV2(win(i === q % 4 ? 0.25 : null, { seed: 55 + q * 4 + i }))));
    const baseline = estimateBaselineV2([measured, ...darkRows]);
    const ref = sheetReferenceMark([...measured, ...darkRows.flat()]);
    expect(ref).not.toBeNull();
    const row = decideRowV2(LETTERS, measured, baseline, ref);
    expect(row.zone).toBe("REVIEW"); // v1 scored this as the ghost answer
    expect(row.markedOptions).toEqual(["D"]); // suggested, requiring review
  });

  it("two marks, one much darker: suggest the darker one, require review", () => {
    const measured = LETTERS.map((_, i) => measureBubbleV2(win(i === 0 ? 0.25 : i === 2 ? 0.55 : null, { seed: 60 + i })));
    const baseline = estimateBaselineV2([measured]);
    const row = decideRowV2(LETTERS, measured, baseline, sheetReferenceMark(measured));
    expect(row.zone).toBe("REVIEW");
    expect(row.markedOptions).toEqual(["A"]); // the darker mark
  });

  it("two similar marks: no suggestion, review", () => {
    const measured = LETTERS.map((_, i) => measureBubbleV2(win(i === 0 ? 0.3 : i === 2 ? 0.35 : null, { seed: 65 + i })));
    const baseline = estimateBaselineV2([measured]);
    const row = decideRowV2(LETTERS, measured, baseline, sheetReferenceMark(measured));
    expect(row.zone).toBe("REVIEW");
    expect(row.markedOptions).toEqual([]);
  });
});

describe("sheet context: baseline and reference mark", () => {
  it("baseline stays at paper level when 90% of bubbles are filled", () => {
    // 9 rows, each with one full mark — every row's minimum is an empty bubble
    const rows: MeasuredBubbleV2[][] = [];
    for (let q = 0; q < 9; q++) {
      rows.push(LETTERS.map((_, i) => measureBubbleV2(win(i === q % 4 ? 0.25 : null, { seed: 70 + q * 4 + i }))));
    }
    const baseline = estimateBaselineV2(rows);
    expect(baseline.dark).toBeLessThan(0.02);
    expect(baseline.peak).toBeLessThan(0.08);
  });

  it("the reference mark separates a light deliberate mark from an erasure", () => {
    // dark sheet (marks 0.25) with a 0.5-level trace: below ref − 0.10 → weak
    const dark = measureBubbleV2(win(0.25, { seed: 80 }));
    const trace = measureBubbleV2(win(0.5, { seed: 81 }));
    const baseline = estimateBaselineV2([[dark, empty()], [trace, empty()]]);
    const ref = sheetReferenceMark([dark, trace, ...Array.from({ length: 5 }, (_, i) => measureBubbleV2(win(0.25, { seed: 82 + i })))]);
    expect(ref).not.toBeNull();
    expect(classifyBubbleV2(dark, baseline, ref)).toBe("strong");
    expect(classifyBubbleV2(trace, baseline, ref)).toBe("weak");
    // a UNIFORM light sheet has no reference → absolute floor governs
    const lights = Array.from({ length: 6 }, (_, i) => measureBubbleV2(win(0.6, { seed: 90 + i })));
    expect(sheetReferenceMark(lights)).toBeNull();
    const b2 = estimateBaselineV2([lights]);
    expect(classifyBubbleV2(lights[0], b2, null)).toBe("strong");
  });

  it("invariant: a bubble measurably darker than the baseline never yields a confident blank", () => {
    const rows: MeasuredBubbleV2[][] = [];
    for (let q = 0; q < 8; q++) rows.push(LETTERS.map((_, i) => measureBubbleV2(win(i === 0 ? 0.25 : null, { seed: 100 + q * 4 + i }))));
    const baseline = estimateBaselineV2(rows);
    const ref = sheetReferenceMark(rows.flat());
    // probe bubbles across the lightness range
    for (const level of [0.4, 0.55, 0.65, 0.75, 0.85]) {
      const probe = LETTERS.map((_, i) => measureBubbleV2(win(i === 2 ? level : null, { seed: 130 + i })));
      const row = decideRowV2(LETTERS, probe, baseline, ref);
      if (row.zone === "AUTO_CONFIRMED") expect(row.markedOptions).toEqual(["C"]);
      else expect(row.zone).toBe("REVIEW");
      expect(row.markedOptions.length === 0 && row.zone === "AUTO_CONFIRMED").toBe(false);
    }
  });
});

describe("illumination gradient: row-local empty reference", () => {
  const bright = (): MeasuredBubbleV2 => empty(); // baseline-level empty

  it("empty bubbles at the dark end of a gradient stay empty (row reference)", () => {
    // sheet baseline comes from bright rows; this row sits in shadow
    const baseline = estimateBaselineV2([[bright(), bright(), bright(), bright()]]);
    const darkEmpty: MeasuredBubbleV2 = { ...empty(), meanDark: 0.05, darkPeak: 0.1 };
    const row = [darkEmpty, { ...darkEmpty, meanDark: 0.03, darkPeak: 0.07 }, { ...darkEmpty, meanDark: 0.04, darkPeak: 0.08 }, { ...darkEmpty, meanDark: 0.02, darkPeak: 0.06 }];
    const rowRef = rowEmptyRefV2(row)!;
    expect(classifyBubbleV2(row[0], baseline, null, rowRef)).toBe("empty"); // sheet test fails, row test passes
    // a faint mark in the same row is still weak (never empty)
    const faint = { ...darkEmpty, meanDark: 0.15, darkPeak: 0.14 };
    expect(classifyBubbleV2(faint, baseline, null, rowRef)).toBe("weak");
  });

  it("a row whose minimum is a mark or erasure trace gets NO row reference", () => {
    const baseline = estimateBaselineV2([[bright(), bright(), bright(), bright()]]);
    // every bubble in the row is measurable — the erasure trace IS the minimum
    const ghostRow = [
      { ...empty(), meanDark: 0.5, darkPeak: 0.49 },
      { ...empty(), meanDark: 0.52, darkPeak: 0.5 },
      { ...empty(), meanDark: 0.55, darkPeak: 0.53 },
      { ...empty(), meanDark: 0.45, darkPeak: 0.44 },
    ];
    const ref = rowEmptyRefV2(ghostRow)!; // the ghost is the row minimum
    expect(ref.meanDark).toBeCloseTo(0.45, 5);
    expect(ref.meanDark).toBeGreaterThan(baseline.dark + 0.1); // reference invalid
    // sheet context: real marks elsewhere are dark → the trace is lighter
    // than the sheet's reference mark → weak, and never "empty" via its
    // own row reference
    expect(classifyBubbleV2(ghostRow[3], baseline, 0.75, ref)).toBe("weak");
    // a fully-marked row likewise: no bubble may become "empty" via the
    // row reference, and the row stays REVIEW (never a confident blank)
    const markedRow = [0.75, 0.7, 0.72, 0.74].map((d) => ({ ...empty(), meanDark: d, darkPeak: d }));
    const ref2 = rowEmptyRefV2(markedRow)!;
    for (const m of markedRow) expect(classifyBubbleV2(m, baseline, 0.75, ref2)).not.toBe("empty");
    const markedDecision = decideRowV2(LETTERS, markedRow, baseline, 0.75);
    expect(markedDecision.zone).toBe("REVIEW");
    expect(markedDecision.markedOptions).toEqual([]); // no single darker mark
  });
});

describe("glare: saturated paper estimates", () => {
  const meas = (over: Partial<MeasuredBubbleV2>): MeasuredBubbleV2 => ({ fill: 0, background: 1, meanDark: 0, darkPeak: 0, regionFrac: 0, regionDark: 0, ok: true, ...over });

  it("a bubble at sensor saturation with sheet paper below it → review", () => {
    const baseline = { dark: 0.005, peak: 0.02 };
    const glareBubble = meas({ meanDark: 0.001, darkPeak: 0.01, background: 1 }); // looks perfectly empty
    expect(classifyBubbleV2(glareBubble, baseline, null, null, 0.9)).toBe("weak");
  });

  it("a fully saturated sheet disables the guard (no glare signature)", () => {
    const baseline = { dark: 0.005, peak: 0.02 };
    const bubble = meas({ meanDark: 0.001, darkPeak: 0.01, background: 1 });
    expect(classifyBubbleV2(bubble, baseline, null, null, 1)).toBe("empty");
    expect(classifyBubbleV2(bubble, baseline, null, null, undefined)).toBe("empty");
  });

  it("a saturated marked bubble never becomes a confident blank row", () => {
    const baseline = { dark: 0.005, peak: 0.02 };
    const glareRow = [meas({ background: 1 }), meas({ background: 0.9, meanDark: 0.001, darkPeak: 0.01 }), meas({ background: 0.9 }), meas({ background: 0.9 })];
    const row = decideRowV2(LETTERS, glareRow, baseline, null, 0.9);
    expect(row.zone).toBe("REVIEW"); // v1 scored these as blanks
  });
});

describe("digit grids (D-21 preserved)", () => {
  it("a blank identifier column stays uncertain (cannot be resolved)", () => {
    const measured = Array.from({ length: 10 }, (_, v) => measureBubbleV2(win(null, { seed: 140 + v })));
    const baseline = estimateBaselineV2([measured]);
    const d = decideDigitRowV2(measured, baseline, null);
    expect(d.uncertain).toBe(true);
    expect(d.digit).toBeNull();
  });

  it("a faint digit is flagged, never silently lost", () => {
    const measured = Array.from({ length: 10 }, (_, v) => measureBubbleV2(win(v === 7 ? 0.7 : null, { seed: 150 + v })));
    const baseline = estimateBaselineV2([measured]);
    const d = decideDigitRowV2(measured, baseline, null);
    expect(d.uncertain).toBe(true); // review, not a silent loss
    expect(d.digit).toBeNull();
  });

  it("a clear digit resolves exactly", () => {
    const measured = Array.from({ length: 10 }, (_, v) => measureBubbleV2(win(v === 4 ? 0.25 : null, { seed: 160 + v })));
    const baseline = estimateBaselineV2([measured]);
    const d = decideDigitRowV2(measured, baseline, null);
    expect(d.uncertain).toBe(false);
    expect(d.digit).toBe(4);
  });
});
