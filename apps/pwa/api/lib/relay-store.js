/**
 * Relay storage adapter (ciphertext only). The relay routes encrypted
 * envelopes between paired phones and one desktop; it never holds
 * plaintext, answer keys or unencrypted images, and it deletes each
 * submission as soon as the desktop confirms receipt or on expiry.
 *
 * Two adapters implement the SAME contract (apps/pwa/test/
 * relay-store-contract.test.ts runs it against both):
 *   - MemoryRelayStore — local development and tests; process lifetime.
 *   - UpstashRelayStore (relay-store-upstash.js) — production: free-tier
 *     Upstash Redis, native TTLs, atomic GETDEL claims. Selected via
 *     IOMR_RELAY_STORAGE=upstash (relay-entry.js, fail closed).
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
  /** Atomic get-and-delete: exactly ONE caller gets the pairing (the
   * single-use guarantee holds even under concurrent claims — JS runs
   * this block without yielding). */
  async takePairing(pairId) {
    const p = this.pairings.get(pairId);
    if (!p) return null;
    this.pairings.delete(pairId);
    return { ...p };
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
    return [...this.devices.values()]
      .filter((d) => d.pairId === pairId)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((d) => ({ ...d }));
  }
  async revokeDevice(deviceId) {
    const d = this.devices.get(deviceId);
    if (d) this.devices.set(deviceId, { ...d, revoked: true });
  }

  async putSubmission(s) {
    this.submissions.set(s.id, { ...s });
  }
  async listSubmissions(pairId) {
    return [...this.submissions.values()]
      .filter((s) => s.pairId === pairId) // expiry is handled by sweep()
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((s) => ({ ...s }));
  }
  /** Deletes ONLY ids that belong to the caller's pairing; returns how
   * many were actually deleted (cross-pairing acks are ignored). */
  async deleteSubmissions(pairId, ids) {
    let n = 0;
    for (const id of ids) {
      const s = this.submissions.get(id);
      if (s && s.pairId === pairId) {
        this.submissions.delete(id);
        n++;
      }
    }
    return n;
  }

  /** Delete expired pairings and submissions (called per request). */
  async sweep(now) {
    for (const [id, p] of this.pairings) if (p.exp < now) this.pairings.delete(id);
    for (const [id, s] of this.submissions) if (s.expiresAt < now) this.submissions.delete(id);
  }
}

/**
 * Fixed-window in-process rate limiter (local dev / e2e). Production uses
 * UpstashRateLimiter (atomic INCR + EXPIRE NX), so limits hold across all
 * lambda instances. Interface: hit(key, limit, windowMs) →
 * { allowed, remaining, retryAfterMs }.
 */
export class MemoryRateLimiter {
  constructor(now = Date.now) {
    this.now = now;
    this.buckets = new Map();
  }
  async hit(key, limit, windowMs) {
    const t = this.now();
    let rec = this.buckets.get(key);
    if (!rec || rec.windowEnd <= t) rec = { count: 0, windowEnd: t + windowMs };
    rec.count++;
    this.buckets.set(key, rec);
    return { allowed: rec.count <= limit, remaining: Math.max(0, limit - rec.count), retryAfterMs: Math.max(0, rec.windowEnd - t) };
  }
}
