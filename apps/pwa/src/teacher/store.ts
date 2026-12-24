/**
 * Teacher Mode device store + submission outbox.
 *
 * Pairing data: the device's Ed25519 keypair (generated on this device at
 * pairing time), the desktop's pinned identity key, the relay URL and the
 * device token — the private key and token never leave this device.
 *
 * Outbox: encrypted submissions waiting to be sent (offline queue). The
 * flusher posts them to the relay and marks them sent on success;
 * failures stay queued with the last error for the "what is sent / what
 * is waiting" view.
 */
import {
  listOutbox,
  pendingOutbox,
  putOutboxItem,
  settingsGet,
  settingsPut,
  settingsDelete,
} from "../lib/db.js";
import { generateKeypair, toBase64, type RelayEnvelope } from "@iomr/schema";

export interface TeacherPairing {
  relayUrl: string;
  deviceId: string;
  /** b64 Ed25519 public key of this device (registered with the desktop) */
  devicePub: string;
  devicePrivB64: string;
  deviceName: string;
  /** b64 Ed25519 identity of the desktop (pinned from the pairing QR) */
  desktopSigPub: string;
  /** b64 X25519 public key of the desktop (submissions are sealed to it) */
  desktopX25519Pub: string;
  /** the verified pairing QR (signature + expiry checked at claim time) */
  pairingQr: unknown;
  /** the PUBLIC sheet spec from the pairing QR (no answers) */
  spec: unknown;
  pairedAt: string;
}

const GATE_KEY = "teacher.gate";
const ATTEMPTS_KEY = "teacher.attempts";
const PAIRING_KEY = "teacher.pairing";
const CONSENT_KEY = "teacher.sendConsent";

/**
 * One-time send consent (plain-language card shown before anything is
 * transmitted): recorded per RELAY HOST so a new destination asks again.
 * Until a consent record matches the current pairing's relay host, the
 * flusher refuses to send — scans stay in the on-device outbox only.
 */
export interface SendConsent {
  host: string;
  at: string;
}

export async function getSendConsent(): Promise<SendConsent | undefined> {
  return (await settingsGet(CONSENT_KEY)) as SendConsent | undefined;
}

export async function setSendConsent(host: string): Promise<void> {
  await settingsPut(CONSENT_KEY, { host, at: new Date().toISOString() });
}

export function relayHost(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export async function getTeacherPairing(): Promise<TeacherPairing | undefined> {
  return (await settingsGet(PAIRING_KEY)) as TeacherPairing | undefined;
}

export async function putTeacherPairing(p: TeacherPairing): Promise<void> {
  await settingsPut(PAIRING_KEY, p);
}

export async function clearTeacherPairing(): Promise<void> {
  await settingsDelete(PAIRING_KEY);
}

export async function getGateRecord(): Promise<unknown> {
  return settingsGet(GATE_KEY);
}
export async function putGateRecord(r: unknown): Promise<void> {
  await settingsPut(GATE_KEY, r);
}
export async function getAttemptState(): Promise<{ failures: number; lockedUntil: number | null }> {
  const v = (await settingsGet(ATTEMPTS_KEY)) as { failures: number; lockedUntil: number | null } | undefined;
  return v ?? { failures: 0, lockedUntil: null };
}
export async function putAttemptState(s: { failures: number; lockedUntil: number | null }): Promise<void> {
  await settingsPut(ATTEMPTS_KEY, s);
}

/** Create this device's Ed25519 identity (once, reused for re-pairing). */
export async function getOrCreateDeviceKeypair(): Promise<{ privateKey: Uint8Array; publicKey: Uint8Array }> {
  const existing = (await settingsGet("teacher.deviceKeypair")) as { priv: string; pub: string } | undefined;
  if (existing) {
    return { privateKey: b64ToBytes(existing.priv), publicKey: b64ToBytes(existing.pub) };
  }
  const kp = generateKeypair();
  await settingsPut("teacher.deviceKeypair", { priv: toBase64(kp.privateKey), pub: toBase64(kp.publicKey) });
  return kp;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// --- outbox ------------------------------------------------------------------

export async function enqueueSubmission(
  envelope: RelayEnvelope,
  meta: { templateId: number; studentIdDigits: Array<number | null> },
): Promise<void> {
  await putOutboxItem({
    id: `sub-${meta.templateId}-${new Date().toISOString()}`,
    envelope,
    createdAt: new Date().toISOString(),
    sentAt: null,
    lastError: null,
    ...meta,
  });
}

export { listOutbox, pendingOutbox };

/**
 * Flusher: sends every pending submission to the relay. Returns the
 * numbers for the UI. Failures keep the item queued with its last error;
 * the flusher backs off after the first failure until the next call.
 *
 * SEND CONSENT GATE: nothing leaves this device until the one-time
 * consent card has been accepted for the current relay host. Scans made
 * before that stay queued here (fully offline) — the consent card stays
 * on screen and the flush starts automatically the moment they agree.
 */
export async function flushOutbox(): Promise<{ sent: number; waiting: number; lastError: string | null }> {
  const pairing = await getTeacherPairing();
  const pending = await pendingOutbox();
  let sent = 0;
  let lastError: string | null = null;
  const host = pairing ? relayHost(pairing.relayUrl) : null;
  const consent = await getSendConsent();
  const consented = Boolean(consent && host && consent.host === host);
  if (pairing && consented) {
    const token = (await settingsGet("teacher.deviceToken")) as string | null;
    for (const item of pending) {
      try {
        const res = await fetch(`${pairing.relayUrl.replace(/\/+$/, "")}/api/relay`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token ?? ""}`,
          },
          body: JSON.stringify({ op: "submit", envelope: item.envelope }),
        });
        if (res.status === 200 || res.status === 202) {
          await putOutboxItem({ ...item, sentAt: new Date().toISOString(), lastError: null });
          sent++;
        } else if (res.status === 401 || res.status === 403) {
          // revoked / unknown device: stop retrying, keep for inspection
          lastError = `relay rejected the device (HTTP ${res.status})`;
          await putOutboxItem({ ...item, lastError });
          break;
        } else {
          lastError = `relay HTTP ${res.status}`;
          await putOutboxItem({ ...item, lastError });
          break; // back off; retried on the next flush
        }
      } catch (e) {
        lastError = String((e as Error).message ?? e);
        await putOutboxItem({ ...item, lastError });
        break; // offline — retried on the next flush
      }
    }
  }
  return { sent, waiting: (await pendingOutbox()).length, lastError };
}

export async function setDeviceToken(token: string): Promise<void> {
  await settingsPut("teacher.deviceToken", token);
}
