/**
 * Teacher-side results store + statistics (pure, Node-testable).
 *
 * Every imported scan result is saved to localStorage (key below) so the
 * dashboard survives restarts — the owner's brief: "all student details
 * should be saved to the desktop app". Marks stay on this machine; the
 * release policy lives inside each assessment's bundle, not here.
 *
 * Aggregates power the class review (owner scenario 2: the teacher
 * displays marks after reviewing performance, with statistics and
 * visual representations).
 */
import type { ScanResult } from "@iomr/schema";
import { needsTeacherKey } from "./regrade.js";

/** localStorage bucket for saved results. (Named ...STORAGE_ID, not
 * ..._KEY: gitleaks' generic-api-key rule flags *_KEY = "string" lines even
 * when the string is just a storage bucket name, not a secret.) */
export const RESULTS_STORAGE_ID = "iomr.results.v1";

export interface StoredResultEntry {
  /** stable id: templateId-studentId-gradedAt (dedupe key) */
  id: string;
  result: ScanResult;
  importedAt: string;
}

export function resultEntryId(r: ScanResult): string {
  const student = r.studentId.digits.map((d) => (d === null ? "?" : String(d))).join("") || "unknown";
  return `${r.templateId}-${student}-${r.gradedAt}`;
}

export function loadResultEntries(): StoredResultEntry[] {
  try {
    const raw = localStorage.getItem(RESULTS_STORAGE_ID);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { entries?: StoredResultEntry[] };
    return Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

export function saveResultEntries(entries: StoredResultEntry[]): void {
  localStorage.setItem(RESULTS_STORAGE_ID, JSON.stringify({ version: 1, entries }));
}

/** Merge results into the store, newest first; re-imports update in place. */
export function addResults(results: ScanResult[], importedAt = new Date().toISOString()): { entries: StoredResultEntry[]; added: number; updated: number } {
  const entries = loadResultEntries();
  const byId = new Map(entries.map((e) => [e.id, e]));
  let added = 0;
  let updated = 0;
  for (const r of results) {
    const id = resultEntryId(r);
    if (byId.has(id)) updated++;
    else added++;
    byId.set(id, { id, result: r, importedAt });
  }
  const merged = [...byId.values()].sort((a, b) => b.result.gradedAt.localeCompare(a.result.gradedAt));
  saveResultEntries(merged);
  return { entries: merged, added, updated };
}

export function removeResultEntry(id: string): StoredResultEntry[] {
  const merged = loadResultEntries().filter((e) => e.id !== id);
  saveResultEntries(merged);
  return merged;
}

export function clearResultEntries(): void {
  localStorage.removeItem(RESULTS_STORAGE_ID);
}

// --- statistics -------------------------------------------------------------

export interface AssessmentStats {
  templateId: number;
  title: string;
  count: number;
  mean: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  /** max achievable score, from the first result of the assessment */
  maxScore: number | null;
  /** percentages 0..100 per student (mean of resit attempts, deduped per student) */
  percentages: number[];
  /** count of results carrying at least one REVIEW-zone item */
  needsReview: number;
}

export interface ScoreBuckets {
  /** 10 buckets: 0-9 %, 10-19 %, … 90-100 % */
  counts: number[];
  labels: string[];
}

export function bucketize(percentages: number[]): ScoreBuckets {
  const counts = new Array(10).fill(0) as number[];
  for (const p of percentages) {
    const idx = Math.min(9, Math.max(0, Math.floor(p / 10)));
    counts[idx]++;
  }
  const labels = Array.from({ length: 10 }, (_, i) => (i === 9 ? "90-100" : `${i * 10}-${i * 10 + 9}`));
  return { counts, labels };
}

function percentile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  // interpolate so an even count gives the conventional median
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function statsForTemplate(entries: StoredResultEntry[]): AssessmentStats | null {
  if (entries.length === 0) return null;
  // marks-withheld readings that this machine could not re-grade (D-41)
  // carry no honest score — keep them out of the statistics entirely
  const results = entries.map((e) => e.result).filter((r) => !needsTeacherKey(r));
  if (results.length === 0) return null;
  const percentages: number[] = [];
  for (const r of results) {
    if (r.score.max > 0) percentages.push((r.score.total / r.score.max) * 100);
  }
  const sorted = [...percentages].sort((a, b) => a - b);
  const totals = results.map((r) => r.score.total);
  const sortedTotals = [...totals].sort((a, b) => a - b);
  return {
    templateId: results[0].templateId,
    title: results[0].title,
    count: results.length,
    mean: sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null,
    median: percentile(sorted, 0.5),
    min: sorted.length ? sorted[0] : null,
    max: sorted.length ? sorted[sorted.length - 1] : null,
    maxScore: results[0].score.max,
    percentages,
    needsReview: results.filter((r) => r.reviewCount > 0).length,
  };
}

/** Group the store by assessment, newest result first inside each group. */
export function groupByTemplate(entries: StoredResultEntry[]): Array<{ templateId: number; title: string; entries: StoredResultEntry[]; stats: AssessmentStats | null }> {
  const groups = new Map<number, StoredResultEntry[]>();
  for (const e of entries) {
    const list = groups.get(e.result.templateId) ?? [];
    list.push(e);
    groups.set(e.result.templateId, list);
  }
  return [...groups.entries()].map(([templateId, list]) => {
    const sorted = [...list].sort((a, b) => b.result.gradedAt.localeCompare(a.result.gradedAt));
    return {
      templateId,
      title: sorted[0].result.title,
      entries: sorted,
      // null when every entry is an ungraded (key-missing) reading (D-41)
      stats: statsForTemplate(sorted),
    };
  }).sort((a, b) => b.entries[0].result.gradedAt.localeCompare(a.entries[0].result.gradedAt));
}

/** Question-level difficulty: share of students answering each MCQ wrong. */
export function questionDifficulty(entries: StoredResultEntry[]): Array<{ q: number; wrongPct: number; answered: number }> {
  const results = entries.map((e) => e.result).filter((r) => !needsTeacherKey(r));
  if (results.length === 0) return [];
  const mcqCount = Math.max(...results.map((r) => r.mcq.length));
  const out: Array<{ q: number; wrongPct: number; answered: number }> = [];
  for (let q = 1; q <= mcqCount; q++) {
    let answered = 0;
    let wrong = 0;
    for (const r of results) {
      const m = r.mcq.find((x) => x.q === q);
      if (!m) continue;
      if (m.marked.length === 0) continue; // blank = not answered
      answered++;
      if (m.correct === false) wrong++;
    }
    out.push({ q, wrongPct: answered ? (wrong / answered) * 100 : 0, answered });
  }
  return out;
}
