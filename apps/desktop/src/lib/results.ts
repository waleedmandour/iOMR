/** Results import: student result JSONs → teacher table rows + CSV (D-28). */
import { scanResultSchema, toCsv, type ScanResult } from "@iomr/schema";
import { regradeWithStoredKeys } from "./regrade.js";

export interface ParsedResults {
  results: ScanResult[];
  rows: Array<Array<string | number | null>>;
}

export async function resultRowsFromJsonFiles(files: FileList): Promise<ParsedResults> {
  const results: ScanResult[] = [];
  for (const file of Array.from(files)) {
    const text = await file.text();
    try {
      const parsed = scanResultSchema.parse(JSON.parse(text));
      // D-41: marks-withheld exports (readings only) are re-graded with the
      // teacher's archived key when this machine has it.
      results.push(regradeWithStoredKeys(parsed));
    } catch {
      // skip non-result JSONs rather than failing the whole import
      continue;
    }
  }
  if (results.length === 0) {
    throw new Error("no valid iOMR result files found (students export JSON from their app)");
  }
  return { results, rows: resultRows(results) };
}

export function resultRows(results: ScanResult[]): Array<Array<string | number | null>> {
  const mcqCount = results.length ? Math.max(...results.map((r) => r.mcq.length)) : 0;
  const shortCount = results.length ? Math.max(...results.map((r) => r.short.length)) : 0;
  const header: Array<string | number | null> = [
    "Student ID",
    "Section",
    "ID uncertain",
    "Section uncertain",
  ];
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
    // pad to the widest result so Score/Max stay aligned across mixed imports
    for (let q = 0; q < mcqCount; q++) {
      const m = r.mcq[q];
      row.push(m ? (m.marked.length === 1 ? m.marked[0] : m.marked.length === 0 ? "" : m.marked.join("/")) : null);
    }
    for (let s = 0; s < shortCount; s++) {
      const sc = r.short[s];
      row.push(sc ? (sc.blank ? "" : (sc.literal ?? "?")) : null);
    }
    row.push(r.score.total, r.score.max, r.reviewCount, r.gradedAt);
    rows.push(row);
  }
  return rows;
}

export function resultsToCsv(results: ScanResult[], bom = true): string {
  return toCsv(resultRows(results), { bom });
}
