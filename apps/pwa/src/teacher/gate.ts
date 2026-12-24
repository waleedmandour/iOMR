/**
 * Teacher Mode gate (owner brief, "Secured entry"): a password checked
 * only inside a web app is not security, so the gate is a device
 * authenticator — a passkey (platform WebAuthn: fingerprint/face) when
 * the device supports it, otherwise a 6-digit PIN.
 *
 * PIN security: the PIN never persists — only PBKDF2-SHA256 (120k
 * iterations, random salt) via WebCrypto, and verification is local to
 * this device. Attempts are limited: 5 wrong entries lock the gate for
 * 60 s, doubling per further failure (persisted so a reload does not
 * reset it). Teacher Mode also locks after 5 minutes of inactivity.
 *
 * WebAuthn functions require a secure context; they degrade to the PIN
 * path when unavailable (or in the e2e, which drives the PIN path).
 */

export const LOCK_INACTIVITY_MS = 5 * 60_000;
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_BASE_LOCKOUT_MS = 60_000;
const PBKDF2_ITERATIONS = 120_000;

export function randomSaltB64(): string {
  const s = new Uint8Array(16);
  crypto.getRandomValues(s);
  return btoa(String.fromCharCode(...s));
}

function bytesToB64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

async function pbkdf2(pin: string, saltB64: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pin) as BufferSource, "PBKDF2", false, ["deriveBits"]);
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return bytesToB64(bits);
}

export interface PinRecord {
  kind: "pin";
  salt: string;
  hash: string;
}
export interface PasskeyRecord {
  kind: "passkey";
  credentialId: string;
}
export type GateRecord = PinRecord | PasskeyRecord;

export async function makePinRecord(pin: string): Promise<PinRecord> {
  const salt = randomSaltB64();
  return { kind: "pin", salt, hash: await pbkdf2(pin, salt) };
}

/** Constant-ish verify: always runs the full PBKDF2, returns the match. */
export async function verifyPin(pin: string, record: PinRecord): Promise<boolean> {
  const hash = await pbkdf2(pin, record.salt);
  // string compare is fine: hashes are high-entropy, timing here is
  // dominated by the 120k-iteration KDF
  return hash === record.hash;
}

// --- WebAuthn passkey (platform authenticator) -------------------------------

export function passkeySupported(): boolean {
  return typeof window !== "undefined" && "PublicKeyCredential" in window;
}

export async function registerPasskey(deviceName: string): Promise<PasskeyRecord> {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)) as BufferSource,
      rp: { name: "iOMR Teacher Mode" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)) as BufferSource,
        name: deviceName || "teacher",
        displayName: "iOMR Teacher Mode",
      },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
      },
      timeout: 60_000,
      attestation: "none",
    },
  }) as PublicKeyCredential | null;
  if (!cred) throw new Error("passkey registration cancelled");
  return { kind: "passkey", credentialId: cred.id };
}

/** Verify the platform passkey. Resolves true/false; throws nothing. */
export async function verifyPasskey(record: PasskeyRecord): Promise<boolean> {
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)) as BufferSource,
        rpId: location.hostname,
        allowCredentials: [{ type: "public-key", id: b64UrlToBuffer(record.credentialId) }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return assertion !== null;
  } catch {
    return false;
  }
}

function b64UrlToBuffer(s: string): ArrayBuffer {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

// --- attempt limiting (pure, persisted by the caller) ------------------------

export interface AttemptState {
  failures: number;
  lockedUntil: number | null;
}

export function nextAttemptState(state: AttemptState, ok: boolean, now: number): { state: AttemptState; lockoutMs: number } {
  if (ok) return { state: { failures: 0, lockedUntil: null }, lockoutMs: 0 };
  const failures = state.failures + 1;
  if (failures < PIN_MAX_ATTEMPTS) return { state: { failures, lockedUntil: null }, lockoutMs: 0 };
  const lockoutMs = PIN_BASE_LOCKOUT_MS * Math.pow(2, failures - PIN_MAX_ATTEMPTS);
  return { state: { failures, lockedUntil: now + lockoutMs }, lockoutMs };
}

/** True when the gate is usable right now (lockout expired or never set). */
export function isLockedOut(state: AttemptState, now: number): { locked: boolean; remainingMs: number } {
  if (state.lockedUntil === null) return { locked: false, remainingMs: 0 };
  const remainingMs = state.lockedUntil - now;
  return { locked: remainingMs > 0, remainingMs: Math.max(0, remainingMs) };
}
