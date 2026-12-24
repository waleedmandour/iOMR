/**
 * Results store + statistics: persistence, dedupe, aggregation, buckets and
 * question difficulty — the desktop dashboard engine (pure, Node-testable).
 */
import { afterEach, describe, expect, it } from "vitest";
import { scanResultSchema, type ScanResult } from "@iomr/schema";
import {
  addResults,
  bucketize,
  clearResultEntries,
  groupByTemplate,
  loadResultEntries,
  questionDifficulty,
  removeResultEntry,
  resultEntryId,
  statsForTemplate,
} from "../src/lib/results-store.js";

// minimal localStorage shim (vitest node environment)
const store = new Map<string, string>();
const g: Record<string, unknown> = globalThis as Record<string, unknown>;
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
} as Storage;

function result(o: {
  templateId: number;
  studentId: number;
  total: number;
  max?: number;
  reviewCount?: number;
  correct?: boolean | null;
  gradedAt?: string;
  title?: string;
}): ScanResult {
  return scanResultSchema.parse({
    format: "iOMR scan result",
    version: 1,
    templateId: o.templateId,
    layoutHash: "a".repeat(64),
    paper: "A4",
    title: o.title ?? "Class Quiz 1",
    studentId: { digits: [o.studentId], uncertain: false },
    section: { digits: [1], uncertain: false },
    mcq: [{ q: 1, marked: ["A"], fills: [0.6], zone: "AUTO_CONFIRMED", correct: o.correct ?? null }],
    short: [],
    score: { mcqCorrect: o.total, shortCorrect: 0, total: o.total, max: o.max ?? 10 },
    reviewCount: o.reviewCount ?? 0,
    gradedAt: o.gradedAt ?? "2026-12-24T08:00:00.000Z",
  });
}

afterEach(() => clearResultEntries());

describe("results store", () => {
  it("persists results and dedupes identical re-imports", () => {
    const r = result({ templateId: 101, studentId: 1234567, total: 7 });
    const first = addResults([r], "2026-12-24T09:00:00.000Z");
    expect(first.added).toBe(1);
    expect(first.updated).toBe(0);
    const second = addResults([r], "2026-12-24T09:05:00.000Z");
    expect(second.added).toBe(0);
    expect(second.updated).toBe(1);
    expect(loadResultEntries().length).toBe(1);
    expect(loadResultEntries()[0].importedAt).toBe("2026-12-24T09:05:00.000Z");
    expect(resultEntryId(r)).toBe("101-1234567-2026-12-24T08:00:00.000Z");
  });

  it("removes single entries and clears everything", () => {
    const a = result({ templateId: 1, studentId: 1, total: 5 });
    const b = result({ templateId: 1, studentId: 2, total: 6 });
    const { entries } = addResults([a, b]);
    expect(entries.length).toBe(2);
    const after = removeResultEntry(entries[0].id);
    expect(after.length).toBe(1);
    expect(after[0].result.studentId.digits[0]).toBe(2);
    clearResultEntries();
    expect(loadResultEntries()).toEqual([]);
  });

  it("sorts newest first and keeps entries when localStorage has garbage", () => {
    store.set("iomr.results.v1", "not json at all");
    expect(loadResultEntries()).toEqual([]);
    addResults([
      result({ templateId: 1, studentId: 1, total: 5, gradedAt: "2026-12-01T10:00:00.000Z" }),
      result({ templateId: 1, studentId: 2, total: 6, gradedAt: "2026-12-20T10:00:00.000Z" }),
    ]);
    const entries = loadResultEntries();
    expect(entries[0].result.gradedAt).toBe("2026-12-20T10:00:00.000Z");
  });
});

describe("statistics", () => {
  it("computes mean, median, range and review counts", () => {
    const store2 = [
      { result: result({ templateId: 9, studentId: 1, total: 4, max: 10 }), id: "a", importedAt: "x" },
      { result: result({ templateId: 9, studentId: 2, total: 6, max: 10 }), id: "b", importedAt: "x" },
      { result: result({ templateId: 9, studentId: 3, total: 8, max: 10 }), id: "c", importedAt: "x" },
      { result: result({ templateId: 9, studentId: 4, total: 2, max: 10, reviewCount: 2 }), id: "d", importedAt: "x" },
    ];
    const s = statsForTemplate(store2)!;
    expect(s.count).toBe(4);
    expect(s.mean).toBeCloseTo(50, 5); // (40+60+80+20)/4
    expect(s.median).toBe(50);
    expect(s.min).toBe(20);
    expect(s.max).toBe(80);
    expect(s.maxScore).toBe(10);
    expect(s.needsReview).toBe(1);
  });

  it("returns null without entries and groups by template newest first", () => {
    expect(statsForTemplate([])).toBeNull();
    const { entries } = addResults([
      result({ templateId: 2, studentId: 1, total: 5, gradedAt: "2026-12-02T09:00:00.000Z", title: "Mock B" }),
      result({ templateId: 1, studentId: 1, total: 3, gradedAt: "2026-12-10T09:00:00.000Z", title: "Quiz A" }),
    ]);
    const groups = groupByTemplate(entries);
    expect(groups.map((g) => g.templateId)).toEqual([1, 2]); // newest gradedAt first
    expect(groups[0].title).toBe("Quiz A");
  });

  it("buckets percentages into ten 10 % bands", () => {
    const b = bucketize([0, 5, 10, 19.9, 20, 95, 100]);
    expect(b.counts[0]).toBe(2);
    expect(b.counts[1]).toBe(2);
    expect(b.counts[2]).toBe(1);
    expect(b.counts[9]).toBe(2);
    expect(b.counts.reduce((a, x) => a + x, 0)).toBe(7);
    expect(b.labels[9]).toBe("90-100");
  });

  it("computes per-question difficulty from marked answers", () => {
    const r1 = result({ templateId: 3, studentId: 1, total: 0, correct: false });
    const r2 = result({ templateId: 3, studentId: 2, total: 1, correct: true });
    const entries = [
      { result: r1, id: "1", importedAt: "x" },
      { result: r2, id: "2", importedAt: "x" },
    ];
    const diff = questionDifficulty(entries);
    expect(diff.length).toBe(1);
    // r1: marked A, correct false (total 0) — r2: marked A, correct true (total 1)
    expect(diff[0].answered).toBe(2);
    expect(diff[0].wrongPct).toBeCloseTo(50, 5);
  });
});
