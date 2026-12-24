/** Result archive (canonical JSON) + teacher CSV (D-28 hygiene). */
import { toCsv, scanResultSchema, type ScanResult } from "@iomr/schema";

/**
 * Which rows carry marks the student must not see (releaseGrades "off",
 * D-34/D-41)? The export helpers strip verdicts and scores for those rows
 * only: readings (marked options, handwritten literals, review flags) stay,
 * because they are the student's own work — only the TEACHER-side judgement
 * (correct/wrong, score) is withheld.
 */
export type WithholdPredicate = (r: ScanResult) => boolean;

/**
 * Marks-withheld view of a result (D-41): per-question verdicts become
 * null and the score is zeroed, while the schema shape stays a valid
 * ScanResult so the teacher's desktop import keeps parsing it. The
 * `marksWithheld` pipeline flag tells the desktop to re-grade the readings
 * against its own answer key at import time.
 */
export function readingsOnly(result: ScanResult): ScanResult {
  return {
    ...result,
    mcq: result.mcq.map((m) => ({ ...m, correct: null })),
    short: result.short.map((s) => ({ ...s, correct: null })),
    score: { mcqCorrect: 0, shortCorrect: 0, total: 0, max: result.score.max },
    pipeline: { ...result.pipeline, marksWithheld: true },
  };
}

export function resultToJson(result: ScanResult, withhold?: WithholdPredicate): string {
  const out = withhold && withhold(result) ? readingsOnly(result) : result;
  return JSON.stringify(scanResultSchema.parse(out), null, 2);
}

/** CSV rows for the teacher: one line per finished scan. */
export function resultToCsvRows(
  results: ScanResult[],
  withhold?: WithholdPredicate,
): Array<Array<string | number | null>> {
  const mcqCount = results.length
    ? Math.max(...results.map((r) => r.mcq.length))
    : 0;
  const shortCount = results.length ? Math.max(...results.map((r) => r.short.length)) : 0;
  const header: Array<string | number | null> = ["Student ID", "Section", "ID uncertain", "Section uncertain"];
  for (let q = 1; q <= mcqCount; q++) header.push(`Q${q}`);
  for (let s = 0; s < shortCount; s++) header.push(`W${s + 1}`);
  header.push("Score", "Max", "Review items", "Graded at");
  const rows: Array<Array<string | number | null>> = [header];
  for (const r of results) {
    const row: Array<string | number | null> = [
      r.studentId.digits.map((d) => (d === null ? "?" : String(d))).join("") || "?",
      r.section.digits.map((d) => (d === null ? "?" : String(d))).join("") || "?",
      r.studentId.uncertain ? "yes" : "no",
      r.section.uncertain ? "yes" : "no",
    ];
    for (const m of r.mcq) {
      row.push(m.marked.length === 1 ? m.marked[0] : m.marked.length === 0 ? "" : m.marked.join("/"));
    }
    for (const s of r.short) {
      row.push(s.blank ? "" : (s.literal ?? "?"));
    }
    // D-41: teacher-release rows show "withheld" instead of the mark; the
    // desktop re-grades the imported JSON with its own answer key.
    const hidden = Boolean(withhold && withhold(r));
    row.push(hidden ? "withheld" : r.score.total, r.score.max, r.reviewCount, r.gradedAt);
    rows.push(row);
  }
  return rows;
}

export function resultsToCsv(results: ScanResult[], bom = true, withhold?: WithholdPredicate): string {
  return toCsv(resultToCsvRows(results, withhold), { bom });
}

export function download(filename: string, content: string, mime = "application/octet-stream"): void {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
