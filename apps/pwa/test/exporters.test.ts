/**
 * D-41 export withholding: marks-withheld JSON/CSV exports carry readings
 * only (no verdicts, no scores), stay schema-valid, and flag the desktop
 * to re-grade; mixed auto/off rows are handled per row.
 */
import { describe, expect, it } from "vitest";
import { scanResultSchema, type ScanResult } from "@iomr/schema";
import { readingsOnly, resultToJson, resultToCsvRows, resultsToCsv } from "../src/lib/exporters.js";

function result(o: { templateId: number; correct?: boolean | null; total?: number; shortCorrect?: boolean | null }): ScanResult {
  return scanResultSchema.parse({
    format: "iOMR scan result",
    version: 1,
    templateId: o.templateId,
    layoutHash: "b".repeat(64),
    paper: "A4",
    title: "Class Quiz 1",
    studentId: { digits: [1, 2, 3, 4, 5, 6, 7], uncertain: false },
    section: { digits: [0, 1, 2], uncertain: false },
    mcq: [
      { q: 1, marked: ["A"], fills: [0.6], zone: "AUTO_CONFIRMED", correct: o.correct ?? null },
      { q: 2, marked: [], fills: [0.01, 0.02], zone: "AUTO_CONFIRMED", correct: null },
    ],
    short: [{ q: 3, blank: false, literal: "council", zone: "REVIEW", correct: o.shortCorrect ?? null }],
    score: { mcqCorrect: o.total ?? 1, shortCorrect: o.total ?? 1, total: (o.total ?? 1) * 2, max: 3 },
    reviewCount: 1,
    gradedAt: "2026-12-24T08:00:00.000Z",
  });
}

const isWithheld = (r: ScanResult): boolean => r.templateId === 999;

describe("readingsOnly (marks withheld)", () => {
  it("strips verdicts and zeroes the score, keeping readings and shape", () => {
    const r = result({ templateId: 999, correct: true, total: 1, shortCorrect: false });
    const out = readingsOnly(r);
    // schema-valid
    expect(() => scanResultSchema.parse(out)).not.toThrow();
    // verdicts gone
    expect(out.mcq[0].correct).toBeNull();
    expect(out.short[0].correct).toBeNull();
    // score zeroed but max (question count) kept
    expect(out.score).toEqual({ mcqCorrect: 0, shortCorrect: 0, total: 0, max: 3 });
    // readings intact
    expect(out.mcq[0].marked).toEqual(["A"]);
    expect(out.short[0].literal).toBe("council");
    expect(out.reviewCount).toBe(1);
    // desktop re-grade flag
    expect((out.pipeline as Record<string, unknown>).marksWithheld).toBe(true);
    // the original is not mutated
    expect(r.mcq[0].correct).toBe(true);
    expect(r.score.total).toBe(2);
  });

  it("flows through resultToJson when the predicate withholds", () => {
    const r = result({ templateId: 999, correct: true });
    const json = resultToJson(r, isWithheld);
    const parsed = JSON.parse(json) as ScanResult;
    expect(parsed.score.total).toBe(0);
    expect(parsed.mcq[0].correct).toBeNull();
    expect(() => scanResultSchema.parse(parsed)).not.toThrow();
  });

  it("keeps full marks when the predicate does not withhold", () => {
    const r = result({ templateId: 777, correct: true, total: 1 });
    const parsed = JSON.parse(resultToJson(r, isWithheld)) as ScanResult;
    expect(parsed.score.total).toBe(2);
    expect(parsed.mcq[0].correct).toBe(true);
  });
});

describe("CSV withholding", () => {
  it("writes 'withheld' in the Score cell for withheld rows only", () => {
    const withheld = result({ templateId: 999, total: 1 });
    const graded = result({ templateId: 777, total: 1 });
    const rows = resultToCsvRows([withheld, graded], isWithheld);
    const header = rows[0];
    const scoreIdx = header.indexOf("Score");
    const withheldRow = rows[1];
    const gradedRow = rows[2];
    expect(withheldRow[scoreIdx]).toBe("withheld");
    expect(gradedRow[scoreIdx]).toBe(2);
    // readings still exported for the teacher
    expect(withheldRow[header.indexOf("Q1")]).toBe("A");
    expect(withheldRow[header.indexOf("W1")]).toBe("council");
  });

  it("omits withholding entirely when no predicate is given", () => {
    const r = result({ templateId: 999, total: 1 });
    const csv = resultsToCsv([r]);
    expect(csv).not.toContain("withheld");
    expect(csv).toContain("2");
  });
});
