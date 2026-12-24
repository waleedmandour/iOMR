/** Minimal IndexedDB store: unlocked bundles, finished sessions, settings,
 * and the Teacher Mode submission outbox (v2). */

const DB_NAME = "iomr";
const DB_VERSION = 2;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("bundles")) db.createObjectStore("bundles", { keyPath: "templateId" });
      if (!db.objectStoreNames.contains("sessions")) db.createObjectStore("sessions", { keyPath: "id" });
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "id" });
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

export interface StoredBundle {
  templateId: number;
  layoutHash: string;
  title: string;
  bundle: unknown; // AnswerKeyBundle
  payload: unknown; // decrypted AnswerKeyPayload
  signatureValid: boolean;
  addedAt: string;
}

export async function putBundle(b: StoredBundle): Promise<void> {
  await tx("bundles", "readwrite", (s) => s.put(b));
}

export async function getBundle(templateId: number): Promise<StoredBundle | undefined> {
  return tx<StoredBundle | undefined>("bundles", "readonly", (s) => s.get(templateId));
}

export async function listBundles(): Promise<StoredBundle[]> {
  const all = await tx<StoredBundle[]>("bundles", "readonly", (s) => s.getAll());
  return (all ?? []).sort((a, b) => a.title.localeCompare(b.title));
}

export async function deleteBundle(templateId: number): Promise<void> {
  await tx("bundles", "readwrite", (s) => s.delete(templateId));
}

export interface StoredSession {
  id: string;
  result: unknown; // ScanResult
  savedAt: string;
}

export async function putSession(s: StoredSession): Promise<void> {
  await tx("sessions", "readwrite", (s2) => s2.put(s));
}

export async function listSessions(): Promise<StoredSession[]> {
  const all = await tx<StoredSession[]>("sessions", "readonly", (s) => s.getAll());
  return (all ?? []).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/** Settings are free-form {key, value} rows (teacher gate, pairing, …). */
export interface StoredSettingsRow {
  key: string;
  value: unknown;
}

export async function settingsGet(key: string): Promise<unknown> {
  const row = await tx<StoredSettingsRow | undefined>("settings", "readonly", (s) => s.get(key));
  return row?.value;
}

export async function settingsPut(key: string, value: unknown): Promise<void> {
  await tx("settings", "readwrite", (s) => s.put({ key, value }));
}

export async function settingsDelete(key: string): Promise<void> {
  await tx("settings", "readwrite", (s) => s.delete(key));
}

// --- Teacher Mode outbox ------------------------------------------------------

export interface StoredOutboxItem {
  id: string;
  envelope: unknown; // RelayEnvelope (ciphertext only)
  createdAt: string;
  sentAt: string | null;
  lastError: string | null;
  /** display info for the waiting/sent list */
  templateId: number;
  studentIdDigits: Array<number | null>;
}

export async function putOutboxItem(item: StoredOutboxItem): Promise<void> {
  await tx("outbox", "readwrite", (s) => s.put(item));
}

export async function listOutbox(): Promise<StoredOutboxItem[]> {
  const all = await tx<StoredOutboxItem[]>("outbox", "readonly", (s) => s.getAll());
  return (all ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function pendingOutbox(): Promise<StoredOutboxItem[]> {
  return (await listOutbox()).filter((i) => i.sentAt === null);
}

export async function deleteOutboxItem(id: string): Promise<void> {
  await tx("outbox", "readwrite", (s) => s.delete(id));
}

export async function clearAllData(): Promise<void> {
  const db = await openDb();
  const stores = ["bundles", "sessions", "settings", "outbox"];
  await Promise.all(
    stores.map(
      (name) =>
        new Promise<void>((resolve) => {
          const t = db.transaction(name, "readwrite");
          t.objectStore(name).clear();
          t.oncomplete = () => resolve();
        }),
    ),
  );
  db.close();
}
