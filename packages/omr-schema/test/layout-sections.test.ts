import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { APP_MAX_SECTIONS } from "../src/constants.js";
import { computeLayout, resolveSections } from "../src/layout.js";
import { canonicalize } from "../src/canonical-json.js";
import { assessmentSpecSchema } from "../src/types.js";
import type { AssessmentSpec } from "../src/types.js";

const BASE: AssessmentSpec = {
  title: "Mock Exam",
  templateId: 9,
  paper: "A4",
  mcqCount: 30,
  optionsPerQuestion: 4,
  shortAnswerCount: 0,
};

describe("resolveSections", () => {
  it("returns [] for section-less specs", () => {
    expect(resolveSections(BASE)).toEqual([]);
  });

  it("derives contiguous ranges from the running sum", () => {
    const out = resolveSections({
      ...BASE,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10, optionsPerQuestion: 5 },
        { id: "vocab", title: "Vocabulary", mcqCount: 10 },
      ],
    });
    expect(out.map((s) => [s.from, s.to, s.options])).toEqual([
      [1, 10, 4],
      [11, 20, 5],
      [21, 30, 4],
    ]);
  });

  it("allows a partially covered sheet (tail unsectioned)", () => {
    const out = resolveSections({ ...BASE, sections: [{ id: "r", title: "Reading", mcqCount: 5 }] });
    expect(out[0].to).toBe(5);
  });

  it("throws a teacher-facing error when parts exceed the sheet", () => {
    expect(() =>
      resolveSections({
        ...BASE,
        mcqCount: 20,
        sections: [
          { id: "a", title: "A", mcqCount: 15 },
          { id: "b", title: "B", mcqCount: 15 },
        ],
      }),
    ).toThrow(/sheet design allows at most 20/);
  });
});

describe("computeLayout with sections", () => {
  it("keeps section-less geometry byte-identical (golden regression)", () => {
    const goldenSpecs: Array<[string, AssessmentSpec]> = [
      [
        "a4-20q-4opt-2short",
        { title: "Class Quiz 1", templateId: 101, paper: "A4", mcqCount: 20, optionsPerQuestion: 4, shortAnswerCount: 2 },
      ],
      [
        "a4-40q-5opt-0short",
        { title: "Full Mock", templateId: 7, paper: "A4", mcqCount: 40, optionsPerQuestion: 5, shortAnswerCount: 0 },
      ],
      [
        "letter-12q-4opt-4short",
        { title: "Letter Quiz", templateId: 55, paper: "Letter", mcqCount: 12, optionsPerQuestion: 4, shortAnswerCount: 4 },
      ],
    ];
    for (const [name, spec] of goldenSpecs) {
      const golden = readFileSync(fileURLToPath(new URL(`./golden/${name}.json`, import.meta.url)), "utf8");
      const m = computeLayout(spec);
      expect(canonicalize(m), name).toBe(golden);
      expect(m.sectionBands, name).toBeUndefined();
    }
  });

  it("emits one band per part and one band title label", () => {
    const m = computeLayout({
      ...BASE,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10 },
        { id: "vocab", title: "Vocabulary", mcqCount: 10 },
      ],
    });
    expect(m.sectionBands?.length).toBe(3);
    const titles = m.labelBoxes.filter((l) => l.text.startsWith("Part "));
    expect(titles.map((l) => l.text)).toEqual([
      "Part 1 · READING (Questions 1-10)",
      "Part 2 · LISTENING (Questions 11-20)",
      "Part 3 · VOCABULARY (Questions 21-30)",
    ]);
    // every band title sits inside its band
    for (let i = 0; i < 3; i++) {
      const b = m.sectionBands![i];
      const t = titles[i];
      expect(t.rect[0]).toBeGreaterThanOrEqual(b.rect[0]);
      expect(t.rect[0] + t.rect[2]).toBeLessThanOrEqual(b.rect[0] + b.rect[2]);
      expect(t.rect[1]).toBeGreaterThanOrEqual(b.rect[1]);
      expect(t.rect[1] + t.rect[3]).toBeLessThanOrEqual(b.rect[1] + b.rect[3]);
    }
  });

  it("honours per-part option overrides (A-D reading, A-E listening)", () => {
    const m = computeLayout({
      ...BASE,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10, optionsPerQuestion: 5 },
        { id: "vocab", title: "Vocabulary", mcqCount: 10 },
      ],
    });
    const optionsOf = (q: number): string[] =>
      m.bubbles
        .filter((b) => b.kind === "question" && b.q === q)
        .map((b) => (b as { option: string }).option);
    expect(optionsOf(1).join("")).toBe("ABCD");
    expect(optionsOf(15).join("")).toBe("ABCDE");
    expect(optionsOf(30).join("")).toBe("ABCD");
  });

  it("shifts rows below a boundary and keeps bands out of bubble windows", () => {
    const m = computeLayout({
      ...BASE,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10 },
        { id: "vocab", title: "Vocabulary", mcqCount: 10 },
      ],
    });
    const cyOf = (q: number): number =>
      (m.bubbles.find((b) => b.kind === "question" && b.q === q) as { cy: number }).cy;
    // rows shift down as the bands are inserted
    expect(cyOf(1)).toBeLessThan(cyOf(10));
    expect(cyOf(11) - cyOf(10)).toBeGreaterThan(6500); // band gap between parts
    expect(cyOf(12) - cyOf(11)).toBeGreaterThan(5500); // tighter pitch, no gap
    // computeLayout runs checkLayout internally — reaching this point means
    // every band kept its quiet zones, margins and bubble windows.
  });

  it("passes the linter for boundary plans on both papers", () => {
    const plans: Array<{ sections: Array<{ id: string; title: string; mcqCount: number }> }> = [
      // boundary at Q2 (row 1 — the tightest single-column case)
      { sections: [{ id: "r", title: "Reading", mcqCount: 1 }, { id: "l", title: "Listening", mcqCount: 19 }] },
      // boundary mid-column and at the second-column top
      { sections: [{ id: "r", title: "Reading", mcqCount: 7 }, { id: "l", title: "Listening", mcqCount: 13 }] },
    ];
    for (const paper of ["A4", "Letter"] as const) {
      for (const plan of plans) {
        expect(() => computeLayout({ ...BASE, mcqCount: 20, shortAnswerCount: 4, paper, ...plan })).not.toThrow();
      }
    }
    // 40-question two-column plans with a boundary at the column top (Q21)
    expect(() =>
      computeLayout({
        ...BASE,
        mcqCount: 40,
        sections: [
          { id: "r", title: "Reading", mcqCount: 20 },
          { id: "l", title: "Listening", mcqCount: 20 },
        ],
      }),
    ).not.toThrow();
    expect(() =>
      computeLayout({
        ...BASE,
        paper: "Letter",
        mcqCount: 40,
        shortAnswerCount: 4,
        sections: [
          { id: "r", title: "Reading", mcqCount: 15 },
          { id: "l", title: "Listening", mcqCount: 15 },
          { id: "w", title: "Writing", mcqCount: 10 },
        ],
      }),
    ).not.toThrow();
  });

  it("keeps option letter headers consistent with mixed option counts", () => {
    const m = computeLayout({
      ...BASE,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10, optionsPerQuestion: 5 },
        { id: "vocab", title: "Vocabulary", mcqCount: 10 },
      ],
    });
    // column 0 hosts a 5-option part → header shows A–E
    const col0Letters = m.labelBoxes.filter(
      (l) => ["A", "B", "C", "D", "E"].includes(l.text) && l.rect[0] < 100000 && l.rect[1] < 140000,
    );
    expect(col0Letters.map((l) => l.text).sort().join("")).toBe("ABCDE");
  });

  it("caps parts at the design limit", () => {
    expect(APP_MAX_SECTIONS).toBe(6);
    const tooMany = Array.from({ length: 7 }, (_, i) => ({ id: `s${i}`, title: `P${i}`, mcqCount: 1 }));
    expect(() =>
      assessmentSpecSchema.parse({ ...BASE, mcqCount: 40, sections: tooMany }),
    ).toThrow();
  });

  it("schema rejects specs whose parts exceed mcqCount", () => {
    expect(() =>
      assessmentSpecSchema.parse({
        ...BASE,
        mcqCount: 20,
        sections: [
          { id: "a", title: "A", mcqCount: 15 },
          { id: "b", title: "B", mcqCount: 15 },
        ],
      }),
    ).toThrow(/sections cover 30 questions but the sheet defines 20/);
  });
});
