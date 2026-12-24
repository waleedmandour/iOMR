/**
 * Scan-link: one self-contained URL that turns any phone camera into the
 * marking app (owner decision, learner-autonomy round, 2026-12).
 *
 *   <pwaUrl>#s=<b64url(unlock 36 B)>.<b64url(scan-bundle binary)>
 *
 *   scan-bundle binary (schema v3):
 *     u8  schema = 3
 *     u16 templateId (BE)
 *     u8  keyId
 *     u16 ciphertext length (BE)
 *     32  AES-256-GCM key
 *     32  layoutHash raw (the AAD binding, hex-decoded)
 *     12  GCM nonce
 *     64  Ed25519 detached signature over the canonical envelope
 *     32  Ed25519 public key (raw)
 *     NB  AES-GCM ciphertext (+ 16 B tag) over the canonical key payload
 *
 * A student (or a non-technical teacher) points the phone camera at the
 * printed Scan QR once; the PWA opens, reconstructs the answer-key
 * bundle from the fragment, unlocks marking locally and jumps straight
 * to the scanner. No file imports, no typing, no server round trip.
 *
 * The compact binary keeps the Ed25519 signature and the GCM AAD binding
 * fully verifiable (signedBytes() excludes createdAt, so the envelope is
 * reconstructed with createdAt "") while staying ~900 B smaller than the
 * JSON envelope — the difference between the 40-question sheet fitting
 * in a printable QR and not.
 *
 * Threat model (DECISIONS.md): the fragment carries the AES key together
 * with the ciphertext, so anyone holding the printed page can recover
 * the marking key. That is inherent to student self-scanning — the
 * marking key must be on the grading device — and mirrors the existing
 * Unlock QR model. Teachers who keep marks teacher-only hand the page
 * to whoever scans, under supervision.
 */
import { unpackUnlockQr } from "./qr-payload.js";
import type { UnlockQr } from "./qr-payload.js";
import { answerKeyBundleSchema, type AnswerKeyBundle } from "./types.js";
import { fromBase64 } from "./canonical-json.js";

/** QR byte-mode ceiling with comfortable headroom (v40-L is 2,953 B). */
export const SCAN_LINK_MAX_BYTES = 2900;
/** Scan-bundle binary schema version (this format, 2026-12). */
export const SCAN_BUNDLE_SCHEMA_VERSION = 3;
const FIXED_BYTES = 1 + 2 + 1 + 2 + 32 + 32 + 12 + 64 + 32; // 178 B before ciphertext

const SCHEMA_TAG = "#s=";

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes: Uint8Array): string {
  let b64 = toBase64Url(bytes).replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4 !== 0) b64 += "="; // canonical-json fromBase64/atob expect padding
  return b64;
}

function hex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

function fromHex(hexStr: string): Uint8Array {
  const out = new Uint8Array(hexStr.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hexStr.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function packUnlockBytes(u: UnlockQr): Uint8Array {
  // same 36 B layout as packUnlockQr (schema v1), without a circular import
  const out = new Uint8Array(36);
  const dv = new DataView(out.buffer);
  dv.setUint8(0, 1);
  dv.setUint16(1, u.templateId, false);
  dv.setUint8(3, u.keyId & 0xff);
  out.set(u.key, 4);
  return out;
}

/**
 * Build the self-contained scan link. Throws a teacher-readable error
 * when the link would exceed the printable QR budget.
 */
export function makeScanLink(
  pwaUrl: string,
  bundle: AnswerKeyBundle,
  unlock: UnlockQr,
): string {
  if (!/^https?:\/\//i.test(pwaUrl.trim())) {
    throw new Error("the student app URL must start with http:// or https://");
  }
  const b = answerKeyBundleSchema.parse(bundle);
  if (b.templateId !== unlock.templateId) {
    throw new Error("the unlock key and the answer-key bundle belong to different templates");
  }
  const ciphertext = fromBase64(b.ciphertext);
  if (ciphertext.length > 0xffff) {
    throw new Error("the answer-key payload is too large for the Scan QR format");
  }
  const raw = new Uint8Array(FIXED_BYTES + ciphertext.length);
  const dv = new DataView(raw.buffer);
  let o = 0;
  dv.setUint8(o, SCAN_BUNDLE_SCHEMA_VERSION); o += 1;
  dv.setUint16(o, b.templateId, false); o += 2;
  dv.setUint8(o, unlock.keyId & 0xff); o += 1;
  dv.setUint16(o, ciphertext.length, false); o += 2;
  raw.set(unlock.key, o); o += 32;
  raw.set(fromHex(b.layoutHash), o); o += 32;
  raw.set(fromBase64(b.nonce), o); o += 12;
  raw.set(fromBase64(b.signature), o); o += 64;
  raw.set(fromBase64(b.publicKey), o); o += 32;
  raw.set(ciphertext, o);
  const base = pwaUrl.trim().replace(/\/+$/, "");
  const link = `${base}${SCHEMA_TAG}${toBase64Url(packUnlockBytes(unlock))}.${toBase64Url(raw)}`;
  if (scanLinkByteLength(link) > SCAN_LINK_MAX_BYTES) {
    throw new Error(
      `the Scan QR payload is too large to print reliably (${scanLinkByteLength(link)} bytes, budget ${SCAN_LINK_MAX_BYTES}). Reduce the number of questions or written answers, then export again.`,
    );
  }
  return link;
}

export interface ParsedScanLink {
  templateId: number;
  keyId: number;
  key: Uint8Array;
  bundle: AnswerKeyBundle;
}

/**
 * Parse a `#s=…` fragment (or the full URL). Returns null when the link
 * is missing, truncated, or fails validation — the caller shows a calm
 * error instead of throwing mid-boot.
 */
export function parseScanLink(hashOrUrl: string): ParsedScanLink | null {
  const hashIndex = hashOrUrl.indexOf(SCHEMA_TAG);
  if (hashIndex === -1) return null;
  const payload = hashOrUrl.slice(hashIndex + SCHEMA_TAG.length);
  const dot = payload.indexOf(".");
  if (dot === -1) return null;
  try {
    const unlockBytes = fromBase64Url(payload.slice(0, dot));
    const unlock = unpackUnlockQr(unlockBytes);
    const raw = fromBase64Url(payload.slice(dot + 1));
    if (raw.length <= FIXED_BYTES) return null;
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (dv.getUint8(0) !== SCAN_BUNDLE_SCHEMA_VERSION) return null;
    const templateId = dv.getUint16(1, false);
    if (templateId !== unlock.templateId) return null;
    const cipherLen = dv.getUint16(4, false);
    if (raw.length !== FIXED_BYTES + cipherLen) return null; // truncated / padded
    const key = raw.slice(6, 38);
    const layoutHash = hex(raw.slice(38, 70));
    const nonce = bytesToB64(raw.slice(70, 82));
    const signature = bytesToB64(raw.slice(82, 146));
    const publicKey = bytesToB64(raw.slice(146, 178));
    const ciphertext = bytesToB64(raw.slice(178));
    const bundle = answerKeyBundleSchema.parse({
      format: "iOMR answer key bundle",
      version: 1,
      templateId,
      layoutHash,
      algorithm: "AES-256-GCM",
      signatureAlgorithm: "Ed25519",
      nonce,
      ciphertext,
      signature,
      publicKey,
      createdAt: "",
    }) as AnswerKeyBundle;
    return { templateId, keyId: unlock.keyId, key: unlock.key, bundle };
  } catch {
    return null;
  }
}

/** Byte length of the link (all-ASCII → equal to the QR byte-mode load). */
export function scanLinkByteLength(link: string): number {
  return new TextEncoder().encode(link).length;
}
