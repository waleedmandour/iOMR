/**
 * Relay storage adapter (ciphertext only). The relay routes encrypted
 * envelopes between paired phones and one desktop; it never holds
 * plaintext, answer keys or unencrypted images, and it deletes each
 * submission as soon as the desktop confirms receipt or on expiry.
 *
 * The PRODUCTION adapter is a deployment decision kept deliberately
 * open (owner brief: "Ask me before choosing the relay provider or
 * anything with a cost"): implement this interface for the chosen
 * managed store (Supabase / Upstash Redis / Neon / Vercel KV all fit)
 * and wire it in api/relay.ts. The in-memory adapter ships for local
 * development and tests; it holds data for the process lifetime only.
 *
 * Plain JS (not TS) so the dev server and the e2e can run it directly
 * under Node without a compile step; the Vercel entry imports the same
 * files. Shapes (documented, runtime = plain objects):
 *
 *   RelayPairing   { pairId, nonce, pub, sigPub, exp, desktopTokenHash }
 *   RelayDevice    { deviceId, pairId, devicePub, deviceName, tokenHash, createdAt, revoked }
 *   RelaySubmission{ id, pairId, devicePub, envelope, createdAt, expiresAt, delivered }
 */

export class MemoryRelayStore {
  constructor() {
    this.pairings = new Map();
    this.desktopTokens = new Map();
    this.devices = new Map();
    this.submissions = new Map();
  }

  async putPairing(p) {
    this.pairings.set(p.pairId, { ...p });
  }
  async getPairing(pairId) {
    return this.pairings.get(pairId) ?? null;
  }
  async deletePairing(pairId) {
    this.pairings.delete(pairId);
  }

  /** Desktop bearer tokens must survive the (single-use) pairing row. */
  async putDesktopToken(tokenHash, pairId) {
    this.desktopTokens.set(tokenHash, pairId);
  }
  async getPairIdByDesktopTokenHash(tokenHash) {
    return this.desktopTokens.get(tokenHash) ?? null;
  }

  async putDevice(d) {
    this.devices.set(d.deviceId, { ...d });
  }
  async getDeviceByTokenHash(tokenHash) {
    for (const d of this.devices.values()) if (d.tokenHash === tokenHash) return { ...d };
    return null;
  }
  async getDevice(deviceId) {
    return this.devices.get(deviceId) ?? null;
  }
  async listDevices(pairId) {
    return [...this.devices.values()].filter((d) => d.pairId === pairId).map((d) => ({ ...d }));
  }
  async revokeDevice(deviceId) {
    const d = this.devices.get(deviceId);
    if (d) this.devices.set(deviceId, { ...d, revoked: true });
  }

  async putSubmission(s) {
    this.submissions.set(s.id, { ...s });
  }
  async listSubmissions(pairId, opts) {
    return [...this.submissions.values()]
      .filter((s) => s.pairId === pairId && (opts?.includeDelivered ? true : !s.delivered))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((s) => ({ ...s }));
  }
  async deleteSubmissions(ids) {
    for (const id of ids) this.submissions.delete(id);
  }

  /** Delete expired pairings and submissions (called per request). */
  async sweep(now) {
    for (const [id, p] of this.pairings) if (p.exp < now) this.pairings.delete(id);
    for (const [id, s] of this.submissions) if (s.expiresAt < now) this.submissions.delete(id);
  }
}
