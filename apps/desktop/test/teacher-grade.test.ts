/**
 * Teacher-scan grading on the desktop + class-list CSV parsing.
 * The phone sends readings only; grading happens here with the archived
 * key, or stays "not graded" when the key is missing (D-41 handling).
 */
import { describe, expect, it } from "vitest";
import { computeLayout, finalizeManifest, scanResultSchema, teacherScanSchema, type TeacherScan } from "@iomr/schema";
import { gradeTeacherScan } from "../src/lib/teacher-grade.js";
import { parseClassListCsv } from "../src/lib/results-db.js";
import { needsTeacherKey } from "../src/lib/regrade.js";

const SPEC = { title: "Relay Quiz", templateId: 424, paper: "A4" as const, mcqCount: 5, optionsPerQuestion: 4 as const, shortAnswerCount: 0 };
const KEYS = { templateId: 424, mcqKeys: { 1: "A", 2: "B", 3: "C", 4: "D", 5: "A" }, shortKeys: {}, savedAt: "2026-12-24T07:00:00.000Z" };

async function scan(o?: Partial<TeacherScan>): Promise<TeacherScan> {
  const manifest = await finalizeManifest(computeLayout(SPEC));
  return teacherScanSchema.parse({
    format: "iOMR teacher scan",
    v: 1,
    templateId: SPEC.templateId,
    title: SPEC.title,
    scannedAt: "2026-12-24T09:00:00.000Z",
    source: "teacher",
    layoutHash: manifest.layoutHash,
    studentId: { digits: [1, 2, 3, 4, 5, 6, 7], uncertain: false },
    section: { digits: [1, 0, 1], uncertain: false },
    questions: [
      { q: 1, marked: ["A"], fills: [0.6], zone: "AUTO_CONFIRMED" },
      { q: 2, marked: ["C"], fills: [0.55], zone: "AUTO_CONFIRMED" },
      { q: 3, marked: ["C"], fills: [0.6], zone: "AUTO_CONFIRMED" },
      { q: 4, marked: [], fills: [0.01], zone: "AUTO_CONFIRMED" },
      { q: 5, marked: ["A"], fills: [0.65], zone: "AUTO_CONFIRMED" },
    ],
    short: [],
    deviceName: "Test phone",
    ...o,
  });
}

describe("gradeTeacherScan", () => {
  it("grades readings with the archived key", async () => {
    const { result, keyNeeded } = gradeTeacherScan(await scan(), KEYS, SPEC);
    expect(keyNeeded).toBe(false);
    expect(result.mcq.map((m) => m.correct)).toEqual([true, false, true, null, true]);
    expect(result.score).toEqual({ mcqCorrect: 3, shortCorrect: 0, total: 3, max: 5 });
    expect(needsTeacherKey(result)).toBe(false);
    expect(result.studentId.digits).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // schema-valid so the dashboard accepts it like any import
    expect(() => scanResultSchema.parse(result)).not.toThrow();
  });

  it("stays not graded (D-41) when the key is missing", async () => {
    const { result, keyNeeded } = gradeTeacherScan(await scan(), null, SPEC);
    expect(keyNeeded).toBe(true);
    expect(result.score.total).toBe(0);
    expect(result.mcq.every((m) => m.correct === null)).toBe(true);
    expect(needsTeacherKey(result)).toBe(true);
    expect((result.pipeline as Record<string, unknown>).marksWithheld).toBe(true);
  });

  it("flags review zones and uncertain identifiers into reviewCount", async () => {
    const s = await scan({
      studentId: { digits: [1, null, 3, 4, 5, 6, 7], uncertain: true },
      questions: [
        { q: 1, marked: ["A", "B"], fills: [0.5, 0.5], zone: "REVIEW" },
        { q: 2, marked: ["B"], fills: [0.6], zone: "AUTO_CONFIRMED" },
        { q: 3, marked: ["C"], fills: [0.6], zone: "AUTO_CONFIRMED" },
        { q: 4, marked: ["D"], fills: [0.6], zone: "AUTO_CONFIRMED" },
        { q: 5, marked: ["A"], fills: [0.6], zone: "AUTO_CONFIRMED" },
      ],
    });
    const { result } = gradeTeacherScan(s, KEYS, SPEC);
    expect(result.reviewCount).toBe(2); // double-marked Q1 + uncertain ID
  });
});

describe("parseClassListCsv", () => {
  it("parses header and bare rows, preserving leading zeros", () => {
    const rows = parseClassListCsv("Student ID,name\n1010203,Ahmed Al Balushi\n1010204,Fatma said\n");
    expect(rows).toEqual([
      { studentId: "1010203", name: "Ahmed Al Balushi" },
      { studentId: "1010204", name: "Fatma said" },
    ]);
  });

  it("handles quoted names containing commas", () => {
    const rows = parseClassListCsv('"Student ID","name"\n"2020304","Salma, Ruwa"');
    expect(rows.length).toBe(1);
    expect(rows[0].name).toBe("Salma, Ruwa");
    expect(parseClassListCsv("one line only")).toEqual([]);
  });
});
