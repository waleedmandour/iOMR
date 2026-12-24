/**
 * Grade a Teacher Mode scan on the desktop (v0.3 Phase 1). The phone sent
 * readings only (no verdicts, no score, no answer key); the desktop holds
 * the answer key (archived at export, see teacher-keys.ts) and grades
 * here. When the key is missing the readings still arrive but stay
 * "not graded" — the same honest D-41 handling as student JSON imports.
 */
import { scoreAnswers, scanResultSchema, type AssessmentSpec, type ScanResult, type TeacherScan } from "@iomr/schema";
import type { TeacherKeys } from "./teacher-keys.js";

export interface GradedScan {
  result: ScanResult;
  /** true when the archived key could not grade every question */
  keyNeeded: boolean;
}

export function gradeTeacherScan(scan: TeacherScan, keys: TeacherKeys | null, spec?: AssessmentSpec | null): GradedScan {
  const mcq = scan.questions.map((q) => {
    const key = keys?.mcqKeys[q.q];
    const correct = q.marked.length === 1 && key !== undefined ? q.marked[0] === key : null;
    return {
      q: q.q,
      marked: q.marked,
      fills: q.fills,
      zone: q.zone,
      correct,
    };
  });
  const short = scan.short.map((s) => {
    return {
      q: s.q,
      blank: s.blank,
      literal: null, // handwriting literals are decided on the desktop from the crop
      zone: "REVIEW" as const,
      correct: null,
    };
  });

  const keyNeeded =
    !keys ||
    mcq.some((m) => keys?.mcqKeys[m.q] === undefined) ||
    short.some((s) => !s.blank && keys?.shortKeys[s.q] === undefined);

  const score = keyNeeded
    ? { mcqCorrect: 0, shortCorrect: 0, total: 0, max: mcq.length + short.length }
    : scoreAnswers({
        mcq: mcq.map((m) => ({
          q: m.q,
          option: m.marked.length === 1 ? m.marked[0] : null,
          key: keys!.mcqKeys[m.q] ?? "",
        })),
        short: short.map((s) => ({ q: s.q, literal: null, key: keys!.shortKeys[s.q] ?? "", blank: s.blank })),
      });

  const result = scanResultSchema.parse({
    format: "iOMR scan result",
    version: 1,
    templateId: scan.templateId,
    layoutHash: scan.layoutHash,
    paper: spec?.paper ?? "A4",
    title: scan.title || `Template ${scan.templateId}`,
    studentId: scan.studentId,
    section: scan.section,
    mcq,
    short,
    score,
    reviewCount:
      mcq.filter((m) => m.zone === "REVIEW").length +
      (scan.studentId.uncertain ? 1 : 0) +
      (scan.section.uncertain ? 1 : 0),
    gradedAt: scan.scannedAt,
    pipeline: {
      source: "teacher-scan",
      marksWithheld: keyNeeded,
      graded: !keyNeeded,
      deviceName: scan.deviceName,
    },
  });
  return { result, keyNeeded };
}
