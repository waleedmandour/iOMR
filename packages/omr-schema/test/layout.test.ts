import { describe, expect, it } from "vitest";
import { computeLayout, finalizeManifest, layoutHashOf, questionColumns } from "../src/layout.js";
import { packTemplateQr, unpackTemplateQr, layoutHashMatches } from "../src/qr-payload.js";
import type { AssessmentSpec } from "../src/types.js";

const FIXTURE: AssessmentSpec = {
  title: "IELTS-style Practice Test",
  templateId: 42,
  paper: "A4",
  mcqCount: 40,
  optionsPerQuestion: 4,
  shortAnswerCount: 2,
};

describe("computeLayout", () => {
  it("mirrors fixture v3 bubble counts (160 question + 100 digit bubbles)", () => {
    const m = computeLayout(FIXTURE);
    const q = m.bubbles.filter((b) => b.kind === "question");
    const d = m.bubbles.filter((b) => b.kind === "digit");
    expect(q.length).toBe(40 * 4);
    expect(d.length).toBe(100);
    expect(m.spec.templateId).toBe(42);
    expect(m.dictionary).toBe("ARUCO_MIP_36h12");
  });

  it("places 40 questions in two columns of 20 (A4, like fixture v3)", () => {
    const m = computeLayout(FIXTURE);
    const col0 = m.bubbles.filter((b) => b.kind === "question" && b.cx < 100000);
    const col1 = m.bubbles.filter((b) => b.kind === "question" && b.cx > 100000);
    const q0 = new Set(col0.map((b) => (b as { q: number }).q));
    const q1 = new Set(col1.map((b) => (b as { q: number }).q));
    for (let i = 1; i <= 20; i++) expect(q0.has(i)).toBe(true);
    for (let i = 21; i <= 40; i++) expect(q1.has(i)).toBe(true);
  });

  it("separates the personal details from the items with a full-width rule", () => {
    const m = computeLayout(FIXTURE);
    expect(m.rules.length).toBe(1);
    const [x, y, w] = m.rules[0].rect;
    expect(x).toBeLessThanOrEqual(21000);
    expect(w).toBeGreaterThan(150000);
    // the rule sits below the digit grids and above the question block
    const gridBottom = Math.max(
      ...m.bubbles.filter((b) => b.kind === "digit").map((b) => b.cy + b.r),
    );
    const qTop = Math.min(
      ...m.bubbles.filter((b) => b.kind === "question").map((b) => b.cy - b.r),
    );
    expect(y).toBeGreaterThan(gridBottom);
    expect(y).toBeLessThan(qTop);
  });

  it("stacks the name box above the college box on the right of the grids", () => {
    const m = computeLayout(FIXTURE);
    const name = m.header.nameBox.rect;
    const college = m.header.collegeBox.rect;
    // stacked vertically, same right-hand column
    expect(college[1]).toBeGreaterThan(name[1] + name[3]);
    expect(name[0]).toBe(college[0]);
    // right of both digit grids
    const gridRight = Math.max(
      ...m.bubbles.filter((b) => b.kind === "digit").map((b) => b.cx + b.r),
    );
    expect(name[0]).toBeGreaterThan(gridRight);
    // QR sits below the college box on the right side
    expect(m.qr.rect[1]).toBeGreaterThan(college[1] + college[3]);
    expect(m.qr.rect[0]).toBeGreaterThan(college[0] + college[2] - m.qr.rect[2]);
  });

  it("single column for ≤ 10 questions, two columns for 11-40", () => {
    const m = computeLayout({ ...FIXTURE, mcqCount: 8, shortAnswerCount: 1 });
    const cols = new Set(
      m.bubbles.filter((b) => b.kind === "question").map((b) => (b as { cx: number }).cx),
    );
    // all bubbles share the first column origin (32000 µm)
    expect(cols.size).toBe(4);
    expect(m.textBoxes.length).toBe(1);
    expect(m.textBoxes[0].q).toBe(9);
    const m12 = computeLayout({ ...FIXTURE, mcqCount: 12 });
    const colOrigins = new Set(
      m12.bubbles
        .filter((b) => b.kind === "question")
        .map((b) => Math.floor((b as { cx: number }).cx / 1000)),
    );
    expect(colOrigins.size).toBe(8); // 4 option x-positions per column × 2 columns
  });

  it("5-option layout passes the linter on both papers", () => {
    for (const paper of ["A4", "Letter"] as const) {
      const m = computeLayout({ ...FIXTURE, optionsPerQuestion: 5, paper });
      expect(m.bubbles.filter((b) => b.kind === "question").length).toBe(200);
    }
  });

  it("4 short answers use a 2x2 grid and keep the 6 mm footer margin", () => {
    for (const paper of ["A4", "Letter"] as const) {
      const m = computeLayout({ ...FIXTURE, shortAnswerCount: 4, paper });
      expect(m.textBoxes.length).toBe(4);
      const bottoms = m.textBoxes.map((t) => t.rect[1] + t.rect[3]);
      expect(Math.max(...bottoms)).toBeLessThan(m.footerY);
    }
  });

  it("Letter layout passes the linter (the audit C-03 overflow stays fixed)", () => {
    expect(() => computeLayout({ ...FIXTURE, paper: "Letter" })).not.toThrow();
  });

  it("rejects out-of-range specs", () => {
    expect(() => computeLayout({ ...FIXTURE, mcqCount: 41 })).toThrow(/mcqCount/);
    expect(() => computeLayout({ ...FIXTURE, shortAnswerCount: 5 })).toThrow(/shortAnswerCount/);
    expect(() => computeLayout({ ...FIXTURE, optionsPerQuestion: 3 as 4 })).toThrow(/optionsPerQuestion/);
  });

  it("sanitizes the title to printable glyphs", () => {
    const m = computeLayout({ ...FIXTURE, title: "Math ★ quiz  <1>" });
    expect(m.spec.title).toBe("Math quiz <1>");
  });

  it("centres every digit write-box on its bubble column (owner fix 2026-12)", () => {
    for (const paper of ["A4", "Letter"] as const) {
      const m = computeLayout({ ...FIXTURE, paper });
      const digitBubbles = m.bubbles.filter((b) => b.kind === "digit");
      for (const wb of m.digitWriteBoxes) {
        const bubbles = digitBubbles.filter(
          (b) => b.kind === "digit" && b.grid === wb.grid && b.col === wb.col,
        );
        expect(bubbles.length).toBeGreaterThan(0);
        const cx = bubbles[0].cx;
        // all ten bubbles in the column share the same cx
        expect(bubbles.every((b) => b.cx === cx)).toBe(true);
        const boxCenter = wb.rect[0] + wb.rect[2] / 2;
        expect(boxCenter).toBe(cx); // square sits exactly above the bubble column
      }
    }
  });

  it("instructs HB-pencil-only use on the sheet", () => {
    const m = computeLayout(FIXTURE);
    const instr1 = m.textBlocks.find((t) => t.id === "instr1");
    expect(instr1?.text).toMatch(/HB pencil/i);
    expect(instr1?.text).toMatch(/erase it completely/i);
    expect(instr1?.text).not.toMatch(/black or dark blue pen/i);
  });

  it("layout is version 6 (erase instruction changed the sheet)", () => {
    expect(computeLayout(FIXTURE).layoutVersion).toBe(6);
    expect(computeLayout({ ...FIXTURE, paper: "Letter" }).layoutVersion).toBe(6);
  });

  it("strips releaseGrades from the manifest so the hash stays geometry-only", async () => {
    const withPolicy = await layoutHashOf(computeLayout({ ...FIXTURE, releaseGrades: "auto" }));
    const withoutPolicy = await layoutHashOf(computeLayout(FIXTURE));
    expect(withPolicy).toBe(withoutPolicy);
    expect("releaseGrades" in computeLayout({ ...FIXTURE, releaseGrades: "auto" }).spec).toBe(false);
  });

  it("column plan: ≤ 10 → 1 column, 11-40 → 2 balanced columns", () => {
    expect(questionColumns(10)).toEqual({ count: 1, rowsPerColumn: 10 });
    expect(questionColumns(11)).toEqual({ count: 2, rowsPerColumn: 6 });
    expect(questionColumns(21)).toEqual({ count: 2, rowsPerColumn: 11 });
    expect(questionColumns(35)).toEqual({ count: 2, rowsPerColumn: 18 });
  });
});

describe("layout hash (RFC 8785 over integer µm)", () => {
  it("is stable across calls and independent of object key order", async () => {
    const m = computeLayout(FIXTURE);
    const h1 = await layoutHashOf(m);
    const h2 = await layoutHashOf(m);
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs when geometry changes (different paper)", async () => {
    const a4 = await layoutHashOf(computeLayout(FIXTURE));
    const letter = await layoutHashOf(computeLayout({ ...FIXTURE, paper: "Letter" }));
    expect(a4).not.toBe(letter);
  });

  it("template QR carries a 128-bit hash prefix and round-trips", async () => {
    const manifest = await finalizeManifest(computeLayout(FIXTURE));
    const payload = packTemplateQr(manifest.spec.templateId, manifest.layoutHash);
    expect(payload.length).toBe(24);
    const parsed = unpackTemplateQr(payload);
    expect(parsed.templateId).toBe(42);
    expect(parsed.dictionaryCode).toBe(1);
    expect(layoutHashMatches(manifest.layoutHash, parsed.layoutHashPrefix)).toBe(true);
    expect(layoutHashMatches("0".repeat(64), parsed.layoutHashPrefix)).toBe(false);
  });
});
