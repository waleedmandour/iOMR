/**
 * Teacher Mode relay crypto (v0.3, owner brief) — the phone-to-desktop
 * path that carries NO answer key.
 *
 * Threat model (mirrors D-27 thinking, adapted to a relay):
 *  - The RELAY stores CIPHERTEXT ONLY. It cannot read submissions; it
 *    cannot write them either (device signatures are verified by the
 *    desktop, not by the relay).
 *  - The DESKTOP holds a long-term X25519 keypair. Submissions are
 *    encrypted to its public key with an ephemeral X25519 key + HKDF →
 *    AES-256-GCM, so only that desktop can decrypt them.
 *  - Each submission is SIGNED with the phone's Ed25519 device key. The
 *    device key is registered at PAIRING time: the desktop prints a
 *    one-time pairing QR (expires in 2 minutes, signed with the desktop's
 *    Ed25519 bundle-signing identity), the phone claims it, and the relay
 *    thereafter accepts submissions only from devices holding a token
 *    bound to a registered device public key. The desktop lists and
 *    revokes paired devices.
 *  - Pairing QRs expire in 2 minutes and are single-use; submissions
 *    expire on the relay (deleted after the desktop confirms receipt, or
 *    after the retention window, whichever comes first).
 *
 * Cross-platform notes: X25519 ECDH via @noble/curves (same audited
 * dependency as the bundle signing); HKDF-SHA256 and AES-256-GCM via
 * WebCrypto (Node ≥ 20 and every browser).
 */
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { z } from "zod";
import { canonicalize, fromBase64, toBase64 } from "./canonical-json.js";
import { assessmentSpecSchema, type AssessmentSpec } from "./types.js";

export const RELAY_FORMAT = "iOMR teacher relay" as const;
export const ENVELOPE_FORMAT = "iOMR teacher envelope" as const;
export const SCAN_FORMAT = "iOMR teacher scan" as const;
export const ENVELOPE_VERSION = 1;
export const HKDF_INFO = "iOMR relay submission v1";

/** Default pairing-QR lifetime: 2 minutes (owner brief). */
export const PAIRING_TTL_MS = 120_000;
/** Relay retention for undelivered ciphertext (owner brief: delete on
 * receipt OR on expiry). */
export const SUBMISSION_TTL_MS = 24 * 60 * 60 * 1000;

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

// --- keypairs ---------------------------------------------------------------

export interface RelayKeypair {
  /** X25519 submission-encryption keypair (desktop keeps private local). */
  x25519: { privateKey: Uint8Array; publicKey: Uint8Array };
  /** Ed25519 identity used to sign pairing QRs (the existing teacher
   * bundle-signing key is reused for this — one identity per teacher). */
  ed25519: { privateKey: Uint8Array; publicKey: Uint8Array };
}

export function generateX25519Keypair(): { privateKey: Uint8Array; publicKey: Uint8Array } {
  const privateKey = x25519.utils.randomPrivateKey();
  const publicKey = x25519.getPublicKey(privateKey);
  return { privateKey, publicKey };
}

// --- pairing QR -------------------------------------------------------------

const pairingCoreSchema = z.object({
  format: z.literal(RELAY_FORMAT),
  v: z.literal(ENVELOPE_VERSION),
  relayUrl: z.string().regex(/^https?:\/\//),
  pairId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  nonce: z.string().min(16).max(64), // b64url
  pub: z.string().min(32).max(64), // b64 X25519 public key
  sigPub: z.string().min(32).max(64), // b64 Ed25519 public key
  exp: z.number().int().positive(),
  /** The PUBLIC sheet geometry spec (title, counts, paper — NO answers).
   * The phone needs it to know where the bubbles are; the answer key
   * never leaves the desktop. Signed with the rest of the core. */
  spec: assessmentSpecSchema.optional(),
});
export type PairingCore = z.infer<typeof pairingCoreSchema>;

export interface PairingQr extends PairingCore {
  sig: string; // b64 Ed25519 over the canonical core (without sig)
}

function pairingSignedBytes(core: Omit<PairingQr, "sig">): Uint8Array {
  return new TextEncoder().encode(canonicalize(core));
}

/**
 * Build a one-time pairing QR. The desktop registers {pairId, nonce, pub,
 * sigPub, exp} with the relay (pair/start) and prints `qrText`; the phone
 * verifies signature AND expiry before claiming.
 */
export function makePairingQr(
  relayUrl: string,
  keys: RelayKeypair,
  opts?: { now?: number; ttlMs?: number; spec?: AssessmentSpec },
): { qr: PairingQr; qrText: string; exp: number } {
  const now = opts?.now ?? Date.now();
  const ttl = opts?.ttlMs ?? PAIRING_TTL_MS;
  const core: Omit<PairingQr, "sig"> = {
    format: RELAY_FORMAT,
    v: ENVELOPE_VERSION,
    relayUrl: relayUrl.replace(/\/+$/, ""),
    pairId: toBase64Url(randomBytes(24)),
    nonce: toBase64Url(randomBytes(16)),
    pub: toBase64(keys.x25519.publicKey),
    sigPub: toBase64(keys.ed25519.publicKey),
    exp: now + ttl,
    ...(opts?.spec ? { spec: opts.spec } : {}),
  };
  const sig = ed25519.sign(pairingSignedBytes(core), keys.ed25519.privateKey);
  const qr: PairingQr = { ...core, sig: toBase64(sig) };
  return { qr, qrText: JSON.stringify(qr), exp: core.exp };
}

/** Verify a pairing QR: shape, Ed25519 signature and 2-minute expiry. */
export function verifyPairingQr(text: string, now = Date.now()): PairingQr | null {
  try {
    const raw = JSON.parse(text) as PairingQr;
    const { sig, ...core } = raw;
    if (typeof sig !== "string" || sig.length < 64) return null;
    pairingCoreSchema.parse(core); // shape + types (sig validated below)
    if (core.exp < now) return null; // expired
    const ok = ed25519.verify(fromBase64(sig), pairingSignedBytes(core), fromBase64(core.sigPub));
    return ok ? { ...core, sig } : null;
  } catch {
    return null;
  }
}

// --- teacher scan readings (the ONLY thing a teacher-mode phone sends) ------

/**
 * What a Teacher Mode phone captures per sheet: readings and crops, NO
 * verdicts, NO score, NO answer key — grading happens on the desktop.
 */
export const teacherScanSchema = z.object({
  format: z.literal(SCAN_FORMAT),
  v: z.literal(ENVELOPE_VERSION),
  templateId: z.number().int().min(1).max(65535),
  title: z.string().max(120).default(""),
  scannedAt: z.string(),
  source: z.literal("teacher").default("teacher"),
  /** Layout the phone computed from the pairing QR's public spec; the
   * desktop verifies it against its own manifest before grading. */
  layoutHash: z.string().regex(/^[0-9a-f]{64}$/),
  studentId: z.object({ digits: z.array(z.number().int().min(0).max(9).nullable()), uncertain: z.boolean() }),
  section: z.object({ digits: z.array(z.number().int().min(0).max(9).nullable()), uncertain: z.boolean() }),
  questions: z.array(
    z.object({
      q: z.number().int(),
      marked: z.array(z.enum(["A", "B", "C", "D", "E"])),
      fills: z.array(z.number()).default([]),
      zone: z.enum(["AUTO_CONFIRMED", "REVIEW"]),
    }),
  ),
  short: z.array(
    z.object({
      q: z.number().int(),
      blank: z.boolean(),
      /** literal reading is NOT available on the phone: handwriting OCR
       * stays a student-mode feature (D-37). The desktop crops decide. */
      crop: z.object({ w: z.number().int(), h: z.number().int(), png: z.string() }).optional(),
    }),
  ),
  deviceName: z.string().max(80).default(""),
  /** which reader graded this scan (rc.2 accuracy work: the reader version
   *  is stored in every scan result). Optional — absent in rc.1 scans. */
  reader: z.enum(["v1", "v2"]).optional(),
});
export type TeacherScan = z.infer<typeof teacherScanSchema>;

// --- submission envelope ------------------------------------------------------

export const relayEnvelopeSchema = z.object({
  format: z.literal(ENVELOPE_FORMAT),
  v: z.literal(ENVELOPE_VERSION),
  /** b64 Ed25519 public key of the paired device (relay stores it too, so
   * the desktop can check the envelope matches the device it came from). */
  devicePub: z.string().min(32).max(64),
  /** b64 ephemeral X25519 public key for THIS submission. */
  ephPub: z.string().min(32).max(64),
  nonce: z.string(), // b64 12 B
  ciphertext: z.string(), // b64 AES-256-GCM over the canonical TeacherScan
  sig: z.string(), // b64 Ed25519 over canonical {ephPub, nonce, ciphertext}
});
export type RelayEnvelope = z.infer<typeof relayEnvelopeSchema>;

function envelopeSignedBytes(e: { ephPub: string; nonce: string; ciphertext: string }): Uint8Array {
  return new TextEncoder().encode(canonicalize({ ciphertext: e.ciphertext, ephPub: e.ephPub, nonce: e.nonce }));
}

async function hkdfKey(shared: Uint8Array, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", shared as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: salt as BufferSource,
      info: new TextEncoder().encode(HKDF_INFO) as BufferSource,
    },
    base,
    256,
  );
  return crypto.subtle.importKey("raw", bits as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Encrypt a teacher scan to the desktop's X25519 public key + device sign. */
export async function sealEnvelope(
  scan: TeacherScan,
  desktop: PairingQr,
  device: { privateKey: Uint8Array; publicKey: Uint8Array },
): Promise<RelayEnvelope> {
  teacherScanSchema.parse(scan);
  const eph = x25519.utils.randomPrivateKey();
  const ephPub = x25519.getPublicKey(eph);
  const shared = x25519.getSharedSecret(eph, fromBase64(desktop.pub));
  const nonce = randomBytes(12);
  const key = await hkdfKey(shared, nonce);
  const plaintext = new TextEncoder().encode(canonicalize(scan));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 },
    key,
    plaintext as BufferSource,
  );
  const body = {
    ephPub: toBase64(ephPub),
    nonce: toBase64(nonce),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
  const sig = ed25519.sign(envelopeSignedBytes(body), device.privateKey);
  return {
    format: ENVELOPE_FORMAT,
    v: ENVELOPE_VERSION,
    devicePub: toBase64(device.publicKey),
    ...body,
    sig: toBase64(sig),
  };
}

export interface OpenedEnvelope {
  scan: TeacherScan;
  devicePub: string;
  /** true when the device signature verifies against the envelope's key. */
  deviceSignatureValid: boolean;
}

/** Decrypt + verify an envelope with the desktop's X25519 private key. */
export async function openEnvelope(envelope: RelayEnvelope, x25519Private: Uint8Array): Promise<OpenedEnvelope> {
  const parsed = relayEnvelopeSchema.parse(envelope);
  const shared = x25519.getSharedSecret(x25519Private, fromBase64(parsed.ephPub));
  const nonce = fromBase64(parsed.nonce);
  const key = await hkdfKey(shared, nonce);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 },
    key,
    fromBase64(parsed.ciphertext) as BufferSource,
  );
  const scan = teacherScanSchema.parse(JSON.parse(new TextDecoder().decode(plaintext)));
  const deviceSignatureValid = ed25519.verify(
    fromBase64(parsed.sig),
    envelopeSignedBytes(parsed),
    fromBase64(parsed.devicePub),
  );
  return { scan, devicePub: parsed.devicePub, deviceSignatureValid };
}

// --- base64url helpers --------------------------------------------------------

export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  return fromBase64(b64 + pad);
}
