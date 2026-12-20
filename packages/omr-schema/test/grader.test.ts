import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  decideDigit,
  decideQuestion,
  gradeBubbles,
  gradeLiteral,
  isBlank,
  measureFill,
  normalizeLiteral,
  scoreAnswers,
  variantsOfKey,
  BLANK_INK_THRESHOLD,
  FILL_MARKED_THRESHOLD,
} from "../src/grader.js";
import type { BubbleWindow } from "../src/grader.js";

function window(fillLevel: number, bg = 0.95, n = 40): BubbleWindow {
  // inner: mix of ink (fillLevel fraction dark) and paper
  const inner: number[] = [];
  for (let i = 0; i < n; i++) {
    inner.push(i < Math.round(fillLevel * n) ? 0.05 + Math.random() * 0.1 : bg - Math.random() * 0.08);
  }
  // annulus: paper with printed-ring shadows
  const annulus: number[] = [];
  for (let i = 0; i < n; i++) {
    annulus.push(i < n * 0.1 ? 0.35 : bg - Math.random() * 0.05);
  }
  return { inner, annulus };
}

describe("measureFill", () => {
  it("reads a filled bubble as marked and an empty bubble as unmarked", () => {
    const filled = measureFill(window(0.9));
    const empty = measureFill(window(0.02));
    expect(filled.fill).toBeGreaterThan(FILL_MARKED_THRESHOLD);
    expect(empty.fill).toBeLessThan(0.1);
  });

  it("is illumination-invariant: scaling paper level by 0.7 keeps the decision", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 1.0, noNaN: true }), fc.double({ min: 0.3, max: 0.95, noNaN: true }), (scale, fillLevel) => {
        const w = window(fillLevel, 0.95);
        const scaled: BubbleWindow = {
          inner: w.inner.map((v) => v * scale),
          annulus: w.annulus.map((v) => v * scale),
        };
        const a = measureFill(w);
        const b = measureFill(scaled);
        expect(b.ok).toBe(true);
        // decisions must agree when not near the threshold
        if (Math.abs(a.fill - FILL_MARKED_THRESHOLD) > 0.15 && Math.abs(b.fill - FILL_MARKED_THRESHOLD) > 0.15) {
          expect(a.fill >= FILL_MARKED_THRESHOLD).toBe(b.fill >= FILL_MARKED_THRESHOLD);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("flags broken sampling (no paper) as not ok", () => {
    const m = measureFill({ inner: [0, 0], annulus: [0, 0] });
    expect(m.ok).toBe(false);
    expect(m.fill).toBe(0);
  });
});

describe("question and digit decision rules", () => {
  it("blank or one mark → AUTO_CONFIRMED; two marks → REVIEW", () => {
    const letters = ["A", "B", "C", "D"];
    const one = gradeBubbles([window(0.02), window(0.9), window(0.03), window(0.02)]);
    expect(decideQuestion(1, letters, one).zone).toBe("AUTO_CONFIRMED");
    expect(decideQuestion(1, letters, one).markedOptions).toEqual(["B"]);
    // a confident blank is AUTO_CONFIRMED for questions (digit grids differ)
    const zero = gradeBubbles([window(0.02), window(0.03), window(0.02), window(0.01)]);
    expect(decideQuestion(2, letters, zero).zone).toBe("AUTO_CONFIRMED");
    expect(decideQuestion(2, letters, zero).markedOptions).toEqual([]);
    const two = gradeBubbles([window(0.9), window(0.9), window(0.02), window(0.02)]);
    expect(decideQuestion(3, letters, two).zone).toBe("REVIEW");
    expect(decideQuestion(3, letters, two).markedOptions).toEqual(["A", "B"]);
  });

  it("digit grid: 0 or ≥ 2 shaded ⇒ uncertain, never guessed", () => {
    const rows = Array.from({ length: 10 }, (_, i) => window(i === 5 ? 0.9 : 0.02));
    const good = decideDigit(2, gradeBubbles(rows));
    expect(good.uncertain).toBe(false);
    expect(good.digit).toBe(5);
    const none = decideDigit(0, gradeBubbles(rows.map((w) => window(0.02))));
    expect(none.uncertain).toBe(true);
    expect(none.digit).toBeNull();
    const double = decideDigit(1, gradeBubbles(rows.map((w, i) => window(i === 3 || i === 7 ? 0.9 : 0.02))));
    expect(double.uncertain).toBe(true);
  });
});

describe("bubble order invariance (property)", () => {
  it("shuffling the window order permutes results, never changes marks", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 1 }), { minLength: 4, maxLength: 10 }),
        (fills) => {
          const windows = fills.map((f) => window(f > 0.7 ? 0.9 : 0.02));
          const a = gradeBubbles(windows).map((g) => g.marked);
          const shuffled = [...windows].sort(() => Math.random() - 0.5);
          const b = gradeBubbles(shuffled).map((g) => g.marked);
          expect(a.slice().sort()).toEqual(b.slice().sort());
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("literal grading (HANDWRITING-POLICY §1-§2)", () => {
  it("grades exactly, ignoring case/trailing period/extra spaces", () => {
    expect(gradeLiteral("Colour ", "colour").correct).toBe(true);
    expect(gradeLiteral("colour.", "colour").correct).toBe(true);
    expect(gradeLiteral("COL  OUR", "colour").correct).toBe(false); // internal space = misspelling
    expect(gradeLiteral("colours", "colour").correct).toBe(false); // no silent stemming
  });

  it("expands UK/US variants on the KEY side only", () => {
    expect(gradeLiteral("color", "colour").correct).toBe(true);
    expect(gradeLiteral("colour", "color").correct).toBe(true);
    expect(variantsOfKey("centre")).toContain("center");
    expect(gradeLiteral("centres", "centre").correct).toBe(false);
  });

  it("numbers are byte-exact; hyphenated keys never gain deletions", () => {
    expect(gradeLiteral("1,250", "1250").correct).toBe(false);
    expect(gradeLiteral("1250", "1250").correct).toBe(true);
    expect(gradeLiteral("motherinlaw", "mother-in-law").correct).toBe(false);
    expect(gradeLiteral("mother-in-law", "mother-in-law").correct).toBe(true);
  });

  it("blank literal → null verdict; review zone is the default", () => {
    expect(gradeLiteral(null, "council").correct).toBeNull();
    expect(gradeLiteral("", "council").correct).toBeNull();
  });

  it("normalization never mutates the displayed literal", () => {
    expect(normalizeLiteral("Harbour.")).toBe("harbour");
  });

  it("blank gate uses excess-ink threshold (policy §5)", () => {
    expect(isBlank(0.001)).toBe(true);
    expect(isBlank(BLANK_INK_THRESHOLD)).toBe(false);
    expect(isBlank(0.05)).toBe(false);
  });
});

describe("scoreAnswers", () => {
  it("sums MCQ and literal marks against the key", () => {
    const out = scoreAnswers({
      mcq: [
        { q: 1, option: "B", key: "B" },
        { q: 2, option: "A", key: "C" },
        { q: 3, option: null, key: "D" },
      ],
      short: [
        { q: 4, literal: "Colour", key: "colour", blank: false },
        { q: 5, literal: "wrong", key: "holiday", blank: false },
      ],
    });
    expect(out).toEqual({ mcqCorrect: 1, shortCorrect: 1, total: 2, max: 5 });
  });
});
