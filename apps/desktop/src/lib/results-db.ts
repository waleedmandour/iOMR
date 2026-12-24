/**
 * Desktop results store — IndexedDB (v0.3 Phase 1): whole classes, answer
 * images and the class list, replacing the localStorage bucket. The old
 * localStorage entries (iomr.results.v1) are migrated once on first open
 * and kept as a backup until the migration is confirmed.
 *
 * Entries carry an optional source ("teacher" = live scan from a paired
 * phone, "student" = imported JSON) and optional answer images (crops of
 * the handwritten boxes) so the dashboard can show them for review.
 */
import { scanResultSchema, type ScanResult } from "@iomr/schema";
import { resultEntryId, type StoredResultEntry } from "./results-store.js";

const DB_NAME = "iomr-teacher";
const DB_VERSION = 1;
const LS_LEGACY = "iomr.results.v1";

export interface TeacherResultEntry extends StoredResultEntry {
  source?: "student" | "teacher";
  /** crops of the handwritten answer boxes (data URLs), teacher scans */
  answerImages?: Array<{ q: number; dataUrl: string }>;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("results")) db.createObjectStore("results", { keyPath: "id" });
      if (!db.objectStoreNames.contains("classlist")) db.createObjectStore("classlist", { keyPath: "studentId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

function parseEntry(raw: unknown): TeacherResultEntry | null {
  try {
    const e = raw as StoredResultEntry & { source?: "student" | "teacher"; answerImages?: Array<{ q: number; dataUrl: string }> };
    const result = scanResultSchema.parse(e.result);
    return { ...e, result, source: e.source ?? "student" };
  } catch {
    return null;
  }
}

export async function loadEntries(): Promise<TeacherResultEntry[]> {
  const db = await openDb();
  const all = await new Promise<unknown[]>((resolve, reject) => {
    const t = db.transaction("results", "readonly");
    const req = t.objectStore("results").getAll();
    req.onsuccess = () => resolve((req.result ?? []) as unknown[]);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
  const entries = all.map(parseEntry).filter((e): e is TeacherResultEntry => e !== null);
  if (entries.length === 0) await migrateLegacyLocalStorage();
  return entries.sort((a, b) => b.result.gradedAt.localeCompare(a.result.gradedAt));
}

/** One-time migration: localStorage → IndexedDB (kept in place as backup). */
async function migrateLegacyLocalStorage(): Promise<void> {
  try {
    const raw = localStorage.getItem(LS_LEGACY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { entries?: Array<StoredResultEntry & { source?: "student" }> };
    if (!Array.isArray(parsed.entries)) return;
    const valid = parsed.entries
      .map((e) => parseEntry({ ...e, source: e.source ?? "student" }))
      .filter((e): e is TeacherResultEntry => e !== null);
    if (valid.length === 0) return;
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction("results", "readwrite");
      const store = t.objectStore("results");
      for (const e of valid) store.put(e);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
    db.close();
  } catch {
    /* migration is best-effort; the legacy bucket stays untouched */
  }
}

export async function addEntries(
  results: ScanResult[],
  opts?: { source?: "student" | "teacher"; answerImages?: Array<{ q: number; dataUrl: string }> },
): Promise<{ entries: TeacherResultEntry[]; added: number; updated: number }> {
  const existing = await loadEntries();
  const byId = new Map(existing.map((e) => [e.id, e]));
  const importedAt = new Date().toISOString();
  let added = 0;
  let updated = 0;
  for (const r of results) {
    const id = resultEntryId(r);
    if (byId.has(id)) updated++;
    else added++;
    const prev = byId.get(id);
    byId.set(id, {
      id,
      result: r,
      importedAt,
      source: opts?.source ?? prev?.source ?? "student",
      answerImages: opts?.answerImages ?? prev?.answerImages,
    });
  }
  const merged = [...byId.values()].sort((a, b) => b.result.gradedAt.localeCompare(a.result.gradedAt));
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction("results", "readwrite");
    const store = t.objectStore("results");
    store.clear();
    for (const e of merged) store.put(e);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  db.close();
  return { entries: merged, added, updated };
}

export async function removeEntry(id: string): Promise<TeacherResultEntry[]> {
  await tx("results", "readwrite", (s) => s.delete(id));
  return loadEntries();
}

export async function clearEntries(): Promise<void> {
  await tx("results", "readwrite", (s) => s.clear());
}

// --- class list (CSV: Student ID, name) --------------------------------------

export interface ClassListRow {
  studentId: string;
  name: string;
}

export async function putClassList(rows: ClassListRow[]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction("classlist", "readwrite");
    const store = t.objectStore("classlist");
    for (const r of rows) store.put(r);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  db.close();
}

export async function loadClassList(): Promise<Map<string, string>> {
  const db = await openDb();
  const all = await new Promise<ClassListRow[]>((resolve, reject) => {
    const t = db.transaction("classlist", "readonly");
    const req = t.objectStore("classlist").getAll();
    req.onsuccess = () => resolve((req.result ?? []) as ClassListRow[]);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
  db.close();
  return new Map(all.map((r) => [r.studentId, r.name]));
}

/** Split one CSV line honouring double-quoted cells ("Salma, Ruwa"). */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

/**
 * Parse the class-list CSV. Accepts a header row ("Student ID,name" in any
 * order, quoted or not) or a bare two-column list; IDs are kept as digits
 * (leading zeros preserved — the sheet grid is the source of truth).
 */
export function parseClassListCsv(text: string): ClassListRow[] {
  const rows: ClassListRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cells = splitCsvLine(trimmed);
    if (cells.length < 2) continue;
    const [a, b] = cells;
    if (/^student\s*id$/i.test(a) && /^name$/i.test(b)) continue; // header
    const id = a.replace(/\D/g, "");
    if (!id || !b) continue;
    rows.push({ studentId: id, name: b.slice(0, 80) });
  }
  return rows;
}
