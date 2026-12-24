/**
 * Re-grade imported readings (D-41). Student exports produced under
 * releaseGrades "off" carry readings only: per-question verdicts are null
 * and the score is zeroed (`pipeline.marksWithheld`). When the teacher's
 * machine holds the answer key for that template, the import re-grades
 * the readings locally and restores the full result; otherwise the result
 * stays ungraded and the dashboard says so instead of showing a false 0.
 */
import { gradeLiteral, scoreAnswers, type ScanResult } from "@iomr/schema";
import { loadTeacherKeys, type TeacherKeys } from "./teacher-keys.js";

/** True when the result was exported with marks withheld (D-41). */
export function isMarksWithheld(r: ScanResult): boolean {
  return (
    (r.pipeline as Record<string, unknown> | undefined)?.marksWithheld === true ||
    // zeroed score with null verdicts also identifies a withheld export
    (r.score.total === 0 &&
      r.mcq.every((m) => m.correct === null) &&
      r.short.every((s) => s.correct === null) &&
      (r.mcq.length > 0 || r.short.length > 0))
  );
}

/** True when the readings still need a key this machine does not have. */
export function needsTeacherKey(r: ScanResult): boolean {
  return isMarksWithheld(r) && (r.pipeline as Record<string, unknown> | undefined)?.graded !== true;
}

/**
 * Re-grade a withheld result against the teacher's key. Returns null when
 * the result is not withheld or the key does not cover the questions.
 */
export function regradeResult(r: ScanResult, keys: TeacherKeys | null): ScanResult | null {
  if (!keys || !isMarksWithheld(r)) return null;
  const covered = r.mcq.every((m) => Boolean(keys.mcqKeys[m.q]));
  const shortCovered = r.short.every((s) =>
    s.blank || keys.shortKeys[s.q] !== undefined ? true : false,
  );
  if (!covered || !shortCovered) return null;

  const mcq = r.mcq.map((m) => ({
    ...m,
    correct: m.marked.length === 1 ? m.marked[0] === keys.mcqKeys[m.q] : null,
  }));
  const short = r.short.map((s) => {
    const keyAnswer = keys.shortKeys[s.q] ?? "";
    const verdict = s.blank || s.literal === null ? { correct: null } : gradeLiteral(s.literal, keyAnswer);
    return { ...s, correct: verdict.correct };
  });
  const score = scoreAnswers({
    mcq: mcq.map((m) => ({
      q: m.q,
      option: m.marked.length === 1 ? m.marked[0] : null,
      key: keys.mcqKeys[m.q] ?? "",
    })),
    short: short.map((s) => ({
      q: s.q,
      literal: s.literal,
      key: keys.shortKeys[s.q] ?? "",
      blank: s.blank,
    })),
  });
  return {
    ...r,
    mcq,
    short,
    score,
    pipeline: { ...r.pipeline, marksWithheld: false, graded: true },
  };
}

/**
 * Import transform: re-grade withheld readings with the archived key for
 * their template; results without a local key pass through untouched so
 * the UI can flag them as "key needed" rather than inventing marks.
 */
export function regradeWithStoredKeys(r: ScanResult, storage?: Storage): ScanResult {
  const regraded = regradeResult(r, loadTeacherKeys(r.templateId, storage));
  return regraded ?? r;
}
