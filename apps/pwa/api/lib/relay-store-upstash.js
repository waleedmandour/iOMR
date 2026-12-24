/**
 * Production storage adapter: Upstash Redis (free tier) over the REST
 * API. Chosen and documented as the relay store for v0.3 (DECISIONS
 * D-45): native TTLs carry every lifetime (pairings 2 min, submissions
 * 24 h, desktop tokens + device records 30 days), the single-use
 * pairing claim is an atomic GETDEL, and the rate limiter is an atomic
 * INCR + EXPIRE NX so limits hold across all lambda instances.
 *
 * Implements the SAME contract as MemoryRelayStore — see
 * apps/pwa/test/relay-store-contract.test.ts, which runs both adapters
 * through the identical suite (over a fake REST pipeline; the real
 * Upstash roundtrip is owner-validated on a preview deployment).
 *
 * Keys (all under the iomr: prefix):
 *   iomr:p:{pairId}      pairing JSON            TTL = pairing expiry
 *   iomr:dt:{tokenHash}  desktop token → pairId  TTL 30 days
 *   iomr:dev:{deviceId}  device JSON             TTL 30 days
 *   iomr:dh:{tokenHash}  device token → deviceId TTL 30 days
 *   iomr:dp:{pairId}     SET of deviceIds        TTL 30 days
 *   iomr:s:{pairId}:{subId} submission JSON      TTL = submission expiry
 *   iomr:si:{pairId}     SET of submission ids   TTL 24 h
 *   iomr:rl:{bucket}     rate-limit counters     TTL = window
 */
export const DESKTOP_TOKEN_TTL_SECONDS = 30 * 24 * 3600;
export const DEVICE_TTL_SECONDS = 30 * 24 * 3600;
/** Index sets are refreshed to the FULL member lifetime on every put
 * (plain EXPIRE, no NX): an NX expire would freeze the set's TTL at the
 * FIRST member's remaining life, so later, longer-lived members would
 * become invisible when the index dies early. The set TTL must always
 * be >= every member's remaining TTL, and the largest member TTL is the
 * full window (SUBMISSION_TTL_MS = 24 h / DEVICE_TTL). */
export const SUBMISSION_INDEX_TTL_SECONDS = 24 * 3600;

export class UpstashRelayStore {
  constructor(opts) {
    this.url = String(opts.url).replace(/\/+$/, "");
    this.token = opts.token;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.now = opts.now ?? Date.now;
    this.prefix = opts.prefix ?? "iomr:";
  }

  async #pipe(commands) {
    const res = await this.fetchImpl(`${this.url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`upstash pipeline HTTP ${res.status}`);
    const out = await res.json();
    if (!Array.isArray(out)) throw new Error("upstash: unexpected pipeline response");
    return out.map((r) => {
      if (r && typeof r === "object" && r.error) throw new Error(`upstash: ${r.error}`);
      return r ? r.result : null;
    });
  }

  async #getJson(key) {
    const [v] = await this.#pipe([["get", key]]);
    if (typeof v !== "string") return null;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }

  #secondsUntil(exp) {
    return Math.max(1, Math.ceil((exp - this.now()) / 1000));
  }

  // --- pairings ------------------------------------------------------------

  async putPairing(p) {
    await this.#pipe([["set", `${this.prefix}p:${p.pairId}`, JSON.stringify(p), "EX", String(this.#secondsUntil(p.exp))]]);
  }
  async getPairing(pairId) {
    return this.#getJson(`${this.prefix}p:${pairId}`);
  }
  async deletePairing(pairId) {
    await this.#pipe([["del", `${this.prefix}p:${pairId}`]]);
  }
  /** ATOMIC single-use claim: GETDEL returns the pairing to exactly one
   * concurrent caller; everyone else sees null. */
  async takePairing(pairId) {
    const [v] = await this.#pipe([["getdel", `${this.prefix}p:${pairId}`]]);
    if (typeof v !== "string") return null;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }

  // --- desktop tokens --------------------------------------------------------

  async putDesktopToken(tokenHash, pairId) {
    await this.#pipe([["set", `${this.prefix}dt:${tokenHash}`, pairId, "EX", String(DESKTOP_TOKEN_TTL_SECONDS)]]);
  }
  async getPairIdByDesktopTokenHash(tokenHash) {
    const [v] = await this.#pipe([["get", `${this.prefix}dt:${tokenHash}`]]);
    return typeof v === "string" ? v : null;
  }

  // --- devices -----------------------------------------------------------------

  async putDevice(d) {
    const devKey = `${this.prefix}dev:${d.deviceId}`;
    const hashKey = `${this.prefix}dh:${d.tokenHash}`;
    const setKey = `${this.prefix}dp:${d.pairId}`;
    await this.#pipe([
      ["set", devKey, JSON.stringify(d), "EX", String(DEVICE_TTL_SECONDS)],
      ["set", hashKey, d.deviceId, "EX", String(DEVICE_TTL_SECONDS)],
      ["sadd", setKey, d.deviceId],
      ["expire", setKey, String(DEVICE_TTL_SECONDS)],
    ]);
  }
  async getDeviceByTokenHash(tokenHash) {
    const [deviceId] = await this.#pipe([["get", `${this.prefix}dh:${tokenHash}`]]);
    if (typeof deviceId !== "string") return null;
    return this.#getJson(`${this.prefix}dev:${deviceId}`);
  }
  async getDevice(deviceId) {
    return this.#getJson(`${this.prefix}dev:${deviceId}`);
  }
  async listDevices(pairId) {
    const setKey = `${this.prefix}dp:${pairId}`;
    const [ids] = await this.#pipe([["smembers", setKey]]);
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const values = await this.#pipe(ids.map((id) => ["get", `${this.prefix}dev:${id}`]));
    const found = [];
    const missing = [];
    ids.forEach((id, i) => {
      const v = values[i];
      if (typeof v === "string") {
        try {
          found.push(JSON.parse(v));
          return;
        } catch {
          /* fall through to cleanup */
        }
      }
      missing.push(id);
    });
    if (missing.length > 0) {
      // lazy index cleanup for devices whose TTL fired first
      await this.#pipe(missing.flatMap((id) => [["srem", setKey, id], ["del", `${this.prefix}dev:${id}`]]));
    }
    return found.sort((a, b) => a.createdAt - b.createdAt).map((d) => ({ ...d }));
  }
  async revokeDevice(deviceId) {
    const devKey = `${this.prefix}dev:${deviceId}`;
    const d = await this.#getJson(devKey);
    if (!d) return;
    await this.#pipe([["set", devKey, JSON.stringify({ ...d, revoked: true }), "KEEPTTL"]]);
  }

  // --- submissions ----------------------------------------------------------------

  async putSubmission(s) {
    const subKey = `${this.prefix}s:${s.pairId}:${s.id}`;
    const setKey = `${this.prefix}si:${s.pairId}`;
    await this.#pipe([
      ["set", subKey, JSON.stringify(s), "EX", String(this.#secondsUntil(s.expiresAt))],
      ["sadd", setKey, s.id],
      ["expire", setKey, String(SUBMISSION_INDEX_TTL_SECONDS)],
    ]);
  }
  async listSubmissions(pairId) {
    const setKey = `${this.prefix}si:${pairId}`;
    const [ids] = await this.#pipe([["smembers", setKey]]);
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const values = await this.#pipe(ids.map((id) => ["get", `${this.prefix}s:${pairId}:${id}`]));
    const now = this.now();
    const found = [];
    const missing = [];
    ids.forEach((id, i) => {
      const v = values[i];
      if (typeof v === "string") {
        try {
          const s = JSON.parse(v);
          // content filter in addition to the native TTL: an expired
          // submission never comes back, even if the key lingers
          if (s.expiresAt > now) {
            found.push(s);
            return;
          }
        } catch {
          /* fall through to cleanup */
        }
      }
      missing.push(id);
    });
    if (missing.length > 0) {
      await this.#pipe(missing.flatMap((id) => [["srem", setKey, id], ["del", `${this.prefix}s:${pairId}:${id}`]]));
    }
    return found.sort((a, b) => a.createdAt - b.createdAt).map((s) => ({ ...s }));
  }
  /** Deletes ONLY ids that belong to the caller's pairing; returns the
   * number actually deleted (cross-pairing acks are ignored). */
  async deleteSubmissions(pairId, ids) {
    if (ids.length === 0) return 0;
    const keys = ids.map((id) => `${this.prefix}s:${pairId}:${id}`);
    const values = await this.#pipe(keys.map((k) => ["get", k]));
    const owned = [];
    keys.forEach((k, i) => {
      const v = values[i];
      if (typeof v === "string") {
        try {
          if (JSON.parse(v).pairId === pairId) owned.push(k);
        } catch {
          /* unparseable rows are deleted too */
          owned.push(k);
        }
      }
    });
    if (owned.length === 0) return 0;
    await this.#pipe([
      ...owned.map((k) => ["del", k]),
      ["srem", `${this.prefix}si:${pairId}`, ...ids],
    ]);
    return owned.length;
  }

  /** Native TTLs carry expiry; list* lazily cleans leftovers. */
  async sweep() {
    /* no-op */
  }
}

/**
 * Production rate limiter: atomic fixed window per bucket —
 * [INCR, EXPIRE window NX, PTTL]. The NX flag keeps the FIRST hit's
 * window end, so bursts cannot extend their own window.
 */
export class UpstashRateLimiter {
  constructor(opts) {
    this.url = String(opts.url).replace(/\/+$/, "");
    this.token = opts.token;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.prefix = opts.prefix ?? "iomr:rl:";
  }

  async hit(key, limit, windowMs) {
    const k = `${this.prefix}${key}`;
    const sec = Math.max(1, Math.ceil(windowMs / 1000));
    const res = await this.fetchImpl(`${this.url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify([["incr", k], ["expire", k, String(sec), "NX"], ["pttl", k]]),
    });
    if (!res.ok) throw new Error(`upstash limiter HTTP ${res.status}`);
    const out = await res.json();
    const results = out.map((r) => {
      if (r && typeof r === "object" && r.error) throw new Error(`upstash: ${r.error}`);
      return r ? r.result : null;
    });
    const count = Number(results[0] ?? 0);
    const ttl = Number(results[2] ?? -1);
    const retryAfterMs = ttl > 0 ? ttl : windowMs;
    return { allowed: count <= limit, remaining: Math.max(0, limit - count), retryAfterMs };
  }
}
