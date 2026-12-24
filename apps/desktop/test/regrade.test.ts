/**
 * D-41 re-grading: student exports produced under releaseGrades "off"
 * (readings only) are re-graded with the teacher's archived key at import;
 * results without a usable key stay ungraded and are flagged, and the
 * dashboard statistics exclude them.
 */
import { afterEach, describe, expect, it } from "vitest";
import { scanResultSchema, type ScanResult } from "@iomr/schema";
import { regradeResult, regradeWithStoredKeys, isMarksWithheld, needsTeacherKey } from "../src/lib/regrade.js";
import { deleteTeacherKeys, saveTeacherKeys, loadTeacherKeys } from "../src/lib/teacher-keys.js";
import { addResults, clearResultEntries, groupByTemplate, loadResultEntries, statsForTemplate } from "../src/lib/results-store.js";

// minimal localStorage shim (vitest node environment)
const backing = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.localStorage = {
  getItem: (k: string) => backing.get(k) ?? null,
  setItem: (k: string, v: string) => void backing.set(k, v),
  removeItem: (k: string) => void backing.delete(k),
  clear: () => backing.clear(),
} as Storage;

function readings(o: { templateId: number; marked?: "A" | "B"; literal?: string | null; blank?: boolean }): ScanResult {
  return scanResultSchema.parse({
    format: "iOMR scan result",
    version: 1,
    templateId: o.templateId,
    layoutHash: "c".repeat(64),
    paper: "A4",
    title: "Class Quiz 1",
    studentId: { digits: [9, 9], uncertain: false },
    section: { digits: [1], uncertain: false },
    mcq: [{ q: 1, marked: o.marked ? [o.marked] : [], fills: [0.6], zone: "AUTO_CONFIRMED", correct: null }],
    short: [
      {
        q: 2,
        blank: o.blank ?? false,
        literal: o.literal ?? null,
        zone: "REVIEW",
        correct: null,
      },
    ],
    score: { mcqCorrect: 0, shortCorrect: 0, total: 0, max: 2 },
    reviewCount: 1,
    gradedAt: "2026-12-24T08:00:00.000Z",
    pipeline: { marksWithheld: true },
  });
}

const KEYS = { templateId: 500, mcqKeys: { 1: "A" }, shortKeys: { 2: "colour" }, savedAt: "2026-12-24T07:00:00.000Z" };

afterEach(() => {
  backing.clear();
  clearResultEntries();
});

describe("teacher keys store", () => {
  it("saves, loads and deletes keys per template", () => {
    saveTeacherKeys({ templateId: 500, mcqKeys: { 1: "A" }, shortKeys: { 2: "colour" } });
    const loaded = loadTeacherKeys(500);
    expect(loaded?.mcqKeys[1]).toBe("A");
    expect(loaded?.shortKeys[2]).toBe("colour");
    saveTeacherKeys({ templateId: 501, mcqKeys: { 1: "B" }, shortKeys: {} });
    expect(loadTeacherKeys(501)?.mcqKeys[1]).toBe("B");
    expect(loadTeacherKeys(500)).not.toBeNull();
    deleteTeacherKeys(500);
    expect(loadTeacherKeys(500)).toBeNull();
    expect(loadTeacherKeys(501)).not.toBeNull();
  });
});

describe("regrade", () => {
  it("flags a withheld export and restores verdicts + score with the key", () => {
    const r = readings({ templateId: 500, marked: "A", literal: "color" });
    expect(isMarksWithheld(r)).toBe(true);
    expect(needsTeacherKey(r)).toBe(true);
    const out = regradeResult(r, KEYS);
    expect(out).not.toBeNull();
    expect(out!.mcq[0].correct).toBe(true);
    // literal grading honours the UK/US variant expansion
    expect(out!.short[0].correct).toBe(true);
    expect(out!.score).toEqual({ mcqCorrect: 1, shortCorrect: 1, total: 2, max: 2 });
    expect(needsTeacherKey(out!)).toBe(false);
    expect((out!.pipeline as Record<string, unknown>).graded).toBe(true);
  });

  it("marks wrong answers wrong and keeps the literal text", () => {
    const r = readings({ templateId: 500, marked: "B", literal: "kolour" });
    const out = regradeResult(r, KEYS)!;
    expect(out.mcq[0].correct).toBe(false);
    expect(out.short[0].correct).toBe(false);
    expect(out.short[0].literal).toBe("kolour");
    expect(out.score.total).toBe(0);
  });

  it("refuses to grade when the key does not cover the questions", () => {
    const r = readings({ templateId: 500, marked: "A", literal: "color" });
    expect(regradeResult(r, { ...KEYS, mcqKeys: {} })).toBeNull();
    expect(regradeResult(r, { ...KEYS, shortKeys: {} })).toBeNull();
    expect(regradeResult(r, null)).toBeNull();
  });

  it("treats a blank written answer as neutral (no verdict, not wrong)", () => {
    const r = readings({ templateId: 500, marked: "A", blank: true, literal: null });
    const out = regradeResult(r, KEYS)!;
    expect(out.short[0].correct).toBeNull();
    expect(out.score).toEqual({ mcqCorrect: 1, shortCorrect: 0, total: 1, max: 2 });
  });

  it("regrades from the stored key at import time and passes through unknown templates", () => {
    saveTeacherKeys({ templateId: 500, mcqKeys: { 1: "A" }, shortKeys: { 2: "colour" } });
    const graded = regradeWithStoredKeys(readings({ templateId: 500, marked: "A", literal: "colour" }));
    expect(graded.score.total).toBe(2);
    // a template with no archived key passes through untouched (flag stays)
    const unknown = readings({ templateId: 601, marked: "A", literal: "colour" });
    const passed = regradeWithStoredKeys(unknown);
    expect(passed.score.total).toBe(0);
    expect(needsTeacherKey(passed)).toBe(true);
  });

  it("never re-grades a full (auto-release) export even if a key exists", () => {
    const full = readings({ templateId: 500, marked: "A", literal: "colour" });
    const graded = regradeResult(
      { ...full, mcq: full.mcq.map((m) => ({ ...m, correct: false })), score: { mcqCorrect: 0, shortCorrect: 1, total: 1, max: 2 }, pipeline: {} },
      KEYS,
    );
    expect(graded).toBeNull();
  });
});

describe("dashboard statistics exclude ungraded readings", () => {
  it("statsForTemplate ignores key-missing rows but keeps graded ones", () => {
    const graded = regradeResult(readings({ templateId: 500, marked: "A", literal: "colour" }), KEYS)!;
    const ungraded = readings({ templateId: 700, marked: "A", literal: "colour" });
    const entries = addResults([graded, ungraded]).entries;
    const stats = statsForTemplate(entries);
    expect(stats?.count).toBe(1);
    expect(stats?.mean).toBeCloseTo(100);
  });

  it("a group of only ungraded rows reports null stats", () => {
    addResults([readings({ templateId: 700, marked: "A", literal: "x" })]);
    const groups = groupByTemplate(loadResultEntries().filter((e) => e.result.templateId === 700));
    expect(groups[0].stats).toBeNull();
  });
});
