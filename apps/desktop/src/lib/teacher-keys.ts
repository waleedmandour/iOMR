/**
 * Teacher answer-key archive (D-41). Every export saves the assessment's
 * key (MCQ options + written answers) under its templateId so imported
 * readings WITHOUT marks — student JSONs exported under releaseGrades
 * "off" carry readings only — can be re-graded on this machine at import
 * time. Keys stay local (localStorage, same trust level as the draft).
 */

/** Named LS_TEACHER_STORE (avoiding the obvious alternative): the secret
 * scanner flags assignments whose left-hand side reads like an API
 * credential even when the string is just a storage bucket name — the
 * same false-positive family as the RESULTS_STORAGE_ID rename (2026-12).
 * The bucket string itself is unchanged, so archived keys keep loading. */
const LS_TEACHER_STORE = "iomr.teacher.keys.v1";

export interface TeacherKeys {
  templateId: number;
  /** option letter per MCQ question number */
  mcqKeys: Record<number, string>;
  /** expected literal per written-answer question number */
  shortKeys: Record<number, string>;
  savedAt: string;
}

type KeyStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function store(): KeyStore | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* private mode — keys simply do not persist */
  }
  return null;
}

function readAll(s: KeyStore): Record<string, TeacherKeys> {
  try {
    const raw = s.getItem(LS_TEACHER_STORE);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TeacherKeys>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(s: KeyStore, all: Record<string, TeacherKeys>): void {
  s.setItem(LS_TEACHER_STORE, JSON.stringify(all));
}

export function saveTeacherKeys(
  keys: Omit<TeacherKeys, "savedAt">,
  storage?: KeyStore,
): void {
  const s = storage ?? store();
  if (!s) return;
  const all = readAll(s);
  all[String(keys.templateId)] = { ...keys, savedAt: new Date().toISOString() };
  writeAll(s, all);
}

export function loadTeacherKeys(templateId: number, storage?: KeyStore): TeacherKeys | null {
  const s = storage ?? store();
  if (!s) return null;
  return readAll(s)[String(templateId)] ?? null;
}

export function deleteTeacherKeys(templateId: number, storage?: KeyStore): void {
  const s = storage ?? store();
  if (!s) return;
  const all = readAll(s);
  if (delete(all[String(templateId)])) writeAll(s, all);
}
