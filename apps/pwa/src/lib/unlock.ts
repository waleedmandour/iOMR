/**
 * Unlock flow: import the .omrkey bundle file, obtain the 32-byte key from
 * the Unlock QR payload (scan) or the deep-link fragment (#k=…, D-27),
 * decrypt + verify, store locally. The key never leaves the device.
 */
import {
  answerKeyBundleSchema,
  fromBase64,
  openBundle,
  parseScanLink,
  unpackUnlockQr,
  type AnswerKeyBundle,
  type AnswerKeyPayload,
} from "@iomr/schema";
import { deleteBundle, getBundle, putBundle, type StoredBundle } from "./db.js";

export interface StoredBundleWithKey extends StoredBundle {
  keyB64: string | null; // 32 B unlock key, device-local only
  payload: AnswerKeyPayload | null;
}

/** Parse `#k=<base64url>` → unlock payload (36 B). */
export function parseUnlockFragment(hash: string): { templateId: number; keyId: number; key: Uint8Array } | null {
  if (!hash.startsWith("#k=")) return null;
  try {
    const b64url = hash.slice(3).replace(/-/g, "+").replace(/_/g, "/");
    const bytes = fromBase64(b64url);
    const u = unpackUnlockQr(bytes);
    return { templateId: u.templateId, keyId: u.keyId, key: u.key };
  } catch {
    return null;
  }
}

export interface ScanLinkOutcome {
  templateId: number;
  title: string;
  signatureValid: boolean;
  releaseGrades: "auto" | "off";
}

/**
 * One-scan onboarding (learner autonomy, 2026-12): the printed Scan QR
 * carries the encrypted bundle AND the unlock key in its URL fragment.
 * Import both locally and unlock marking — no file imports, nothing sent
 * anywhere. Returns null when the fragment is not a valid scan link.
 */
export async function importScanLink(hash: string): Promise<ScanLinkOutcome | null> {
  const parsed = parseScanLink(hash);
  if (!parsed) return null;
  const bundleJson = JSON.stringify(parsed.bundle);
  await importBundleFile(bundleJson, parsed.key);
  const stored = (await getBundle(parsed.templateId)) as StoredBundleWithKey | undefined;
  const payload = stored?.payload as AnswerKeyPayload | null;
  return {
    templateId: parsed.templateId,
    title: stored?.title ?? "",
    signatureValid: stored?.signatureValid ?? false,
    releaseGrades: payload?.spec?.releaseGrades ?? "off",
  };
}

/** Parse a scanned Unlock QR byte payload (36 B). */
export function parseUnlockPayload(bytes: Uint8Array): { templateId: number; keyId: number; key: Uint8Array } {
  const u = unpackUnlockQr(bytes);
  return { templateId: u.templateId, keyId: u.keyId, key: u.key };
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function makeUnlockFragment(templateId: number, keyId: number, key: Uint8Array): string {
  const bytes = new Uint8Array(36);
  const dv = new DataView(bytes.buffer);
  dv.setUint8(0, 1);
  dv.setUint16(1, templateId, false);
  dv.setUint8(3, keyId & 0xff);
  bytes.set(key, 4);
  return `#k=${toBase64Url(bytes)}`;
}

export interface ImportOutcome {
  templateId: number;
  title: string;
  layoutHash: string;
  signatureValid: boolean;
  unlocked: boolean;
  detail?: string;
}

export function bundleTitle(payload: AnswerKeyPayload): string {
  return `Template ${payload.templateId} (${payload.mcq.length} MCQ + ${payload.short.length} written)`;
}

/**
 * Import a .omrkey bundle (JSON). With the key present it unlocks
 * immediately; otherwise the bundle is parked until the student scans the
 * Unlock QR or opens the unlock link.
 */
export async function importBundleFile(
  text: string,
  key: Uint8Array | null,
): Promise<ImportOutcome> {
  const bundle = answerKeyBundleSchema.parse(JSON.parse(text)) as AnswerKeyBundle;
  const payload: AnswerKeyPayload | null = key ? (await openBundle(bundle, key)).payload : null;
  const signatureValid = key ? (await openBundle(bundle, key)).signatureValid : false;
  const stored: StoredBundleWithKey = {
    templateId: bundle.templateId,
    layoutHash: bundle.layoutHash,
    title: payload ? bundleTitle(payload) : "(pending unlock)",
    bundle,
    payload,
    signatureValid,
    addedAt: new Date().toISOString(),
    keyB64: key ? btoa(String.fromCharCode(...key)) : null,
  };
  await putBundle(stored);
  return {
    templateId: bundle.templateId,
    title: stored.title,
    layoutHash: bundle.layoutHash,
    signatureValid,
    unlocked: payload !== null,
  };
}

/** Unlock a previously imported bundle with a scanned QR key. */
export async function unlockStored(
  templateId: number,
  key: Uint8Array,
): Promise<{ title: string; signatureValid: boolean } | null> {
  const existing = (await getBundle(templateId)) as StoredBundleWithKey | undefined;
  if (!existing) return null;
  const opened = await openBundle(existing.bundle as AnswerKeyBundle, key);
  const stored: StoredBundleWithKey = {
    ...existing,
    payload: opened.payload,
    signatureValid: opened.signatureValid,
    title: bundleTitle(opened.payload),
    keyB64: btoa(String.fromCharCode(...key)),
  };
  await putBundle(stored);
  return { title: stored.title, signatureValid: opened.signatureValid };
}

/** Load a stored bundle with its decrypted payload (if unlocked). */
export async function loadUnlocked(templateId: number): Promise<StoredBundleWithKey | undefined> {
  const stored = (await getBundle(templateId)) as StoredBundleWithKey | undefined;
  if (!stored) return undefined;
  if (stored.payload && stored.keyB64) return stored;
  if (!stored.payload && stored.keyB64) {
    const key = new Uint8Array(32);
    for (let i = 0; i < 32; i++) key[i] = stored.keyB64.charCodeAt(i) & 0xff;
    const opened = await openBundle(stored.bundle as AnswerKeyBundle, key);
    const updated: StoredBundleWithKey = {
      ...stored,
      payload: opened.payload,
      signatureValid: opened.signatureValid,
      title: bundleTitle(opened.payload),
    };
    await putBundle(updated);
    return updated;
  }
  return stored;
}

export { deleteBundle };
