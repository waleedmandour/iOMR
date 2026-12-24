/**
 * The SAME storage contract runs against BOTH adapters (A1 requirement):
 * the in-memory adapter (local dev / e2e) and the Upstash Redis adapter,
 * exercised through a fake Upstash REST pipeline so the adapter's command
 * usage and TTL semantics are checked without network access. The real
 * Upstash roundtrip is validated by the owner on a preview deployment
 * (docs/VALIDATION-v0.3.0.md).
 *
 * A rate-limiter contract runs for both limiter implementations too.
 */
import { describe, expect, it } from "vitest";
import { MemoryRelayStore, MemoryRateLimiter } from "../api/lib/relay-store.js";
import { UpstashRelayStore, UpstashRateLimiter } from "../api/lib/relay-store-upstash.js";

const T0 = 1_700_000_000_000;

const pairing = (pairId, exp = T0 + 120_000) => ({
  pairId,
  nonce: "nonce-1234567890abcdef",
  pub: "A".repeat(43) + "=",
  sigPub: "B".repeat(43) + "=",
  exp,
  desktopTokenHash: "hash-" + pairId,
});

const device = (deviceId, pairId, tokenHash) => ({
  deviceId,
  pairId,
  devicePub: "C".repeat(43) + "=",
  deviceName: "phone",
  tokenHash,
  createdAt: T0,
  revoked: false,
});

const submission = (id, pairId, createdAt = T0, expiresAt = T0 + 24 * 3600_000) => ({
  id,
  pairId,
  devicePub: "C".repeat(43) + "=",
  envelope: { format: "iOMR teacher envelope", v: 1, devicePub: "C".repeat(43) + "=", ephPub: "D".repeat(43) + "=", nonce: "E".repeat(16), ciphertext: "F".repeat(64), sig: "0".repeat(88) },
  createdAt,
  expiresAt,
  delivered: false,
});

/** Minimal Upstash REST /pipeline emulation: strings with EX, sets, GETDEL,
 * INCR, EXPIRE (NX), PTTL — exactly the commands the adapter may use. */
class FakeUpstash {
  now = T0;
  strings = new Map();
  sets = new Map();
  lastAuth = null;
  calls = 0;

  fetchImpl = async (url, init) => {
    this.calls++;
    if (!String(url).endsWith("/pipeline")) throw new Error("adapter must use /pipeline, got " + url);
    this.lastAuth = init?.headers?.authorization ?? init?.headers?.Authorization ?? null;
    const cmds = JSON.parse(String(init.body));
    const out = cmds.map((c) => {
      try {
        return { result: this.exec(c) };
      } catch (e) {
        return { error: String(e?.message ?? e) };
      }
    });
    return { ok: true, status: 200, json: async () => out };
  };

  expired(rec) {
    return rec && rec.expAt !== null && rec.expAt <= this.now;
  }
  getString(k) {
    const rec = this.strings.get(k);
    if (this.expired(rec)) {
      this.strings.delete(k);
      return null;
    }
    return rec ? rec.value : null;
  }
  getSet(k) {
    const rec = this.sets.get(k);
    if (this.expired(rec)) {
      this.sets.delete(k);
      return null;
    }
    return rec;
  }

  exec(cmd) {
    const [op, k, ...args] = cmd;
    switch (op) {
      case "set": {
        const v = String(args[0]);
        let keepTtl = false;
        let exSec = null;
        if (args[1] === "EX") exSec = Number(args[2]);
        if (args[1] === "KEEPTTL") keepTtl = true;
        const prev = this.strings.get(k);
        const expAt = keepTtl ? (prev ? prev.expAt : null) : exSec !== null ? this.now + exSec * 1000 : null;
        this.strings.set(k, { value: v, expAt });
        return "OK";
      }
      case "get": {
        return this.getString(k);
      }
      case "getdel": {
        const v = this.getString(k);
        this.strings.delete(k);
        return v;
      }
      case "del": {
        let n = 0;
        for (const key of [k, ...args]) {
          if (this.strings.delete(key)) n++;
          if (this.sets.delete(key)) n++;
        }
        return n;
      }
      case "sadd": {
        const members = args;
        const rec = this.getSet(k) ?? { members: new Set(), expAt: null };
        let added = 0;
        for (const m of members)
          if (!rec.members.has(m)) {
            rec.members.add(m);
            added++;
          }
        this.sets.set(k, rec);
        return added;
      }
      case "smembers": {
        const rec = this.getSet(k);
        return rec ? [...rec.members] : [];
      }
      case "srem": {
        const rec = this.getSet(k);
        if (!rec) return 0;
        let n = 0;
        for (const m of args)
          if (rec.members.delete(m)) n++;
        return n;
      }
      case "expire": {
        const sec = Number(args[0]);
        const nx = args[1] === "NX";
        const rec = this.strings.get(k) ?? this.sets.get(k);
        if (!rec) return 0;
        if (nx && rec.expAt !== null && rec.expAt > this.now) return 0;
        rec.expAt = this.now + sec * 1000;
        return 1;
      }
      case "incr": {
        const cur = Number(this.getString(k) ?? "0");
        if (Number.isNaN(cur)) throw new Error("incr on non-numeric");
        const next = cur + 1;
        const prev = this.strings.get(k);
        this.strings.set(k, { value: String(next), expAt: prev ? prev.expAt : null });
        return next;
      }
      case "pttl": {
        const rec = this.strings.get(k) ?? this.sets.get(k);
        if (!rec) return -2;
        if (rec.expAt === null) return -1;
        return Math.max(0, rec.expAt - this.now);
      }
      default:
        throw new Error(`fake does not implement ${op}`);
    }
  }
}

function relayStoreContract(name, make) {
  describe(`relay store contract: ${name}`, () => {
    it("put/get/delete pairing round-trips", async () => {
      const { store } = await make();
      await store.putPairing(pairing("p1"));
      expect(await store.getPairing("p1")).toMatchObject({ pairId: "p1", nonce: "nonce-1234567890abcdef" });
      await store.deletePairing("p1");
      expect(await store.getPairing("p1")).toBeNull();
    });

    it("takePairing is atomic and single-use", async () => {
      const { store } = await make();
      await store.putPairing(pairing("p2"));
      const taken = await store.takePairing("p2");
      expect(taken).toMatchObject({ pairId: "p2" });
      expect(await store.takePairing("p2")).toBeNull();
      expect(await store.takePairing("missing")).toBeNull();
    });

    it("desktop tokens map to pairIds and survive the pairing row", async () => {
      const { store } = await make();
      await store.putPairing(pairing("p3"));
      await store.putDesktopToken("hash-x", "p3");
      await store.deletePairing("p3");
      expect(await store.getPairIdByDesktopTokenHash("hash-x")).toBe("p3");
      expect(await store.getPairIdByDesktopTokenHash("hash-none")).toBeNull();
    });

    it("devices: token-hash lookup, per-pair listing, revocation", async () => {
      const { store } = await make();
      await store.putDevice(device("d1", "pA", "th-1"));
      await store.putDevice(device("d2", "pB", "th-2"));
      expect((await store.getDeviceByTokenHash("th-1"))?.deviceId).toBe("d1");
      expect(await store.getDeviceByTokenHash("th-none")).toBeNull();
      expect((await store.getDevice("d2"))?.pairId).toBe("pB");
      const listA = await store.listDevices("pA");
      expect(listA.length).toBe(1);
      expect(listA[0].deviceId).toBe("d1");
      await store.revokeDevice("d1");
      expect((await store.getDevice("d1")).revoked).toBe(true);
      await store.revokeDevice("d-none"); // no-op, no throw
    });

    it("submissions: per-pair listing sorted, idempotent by id", async () => {
      const { store } = await make();
      await store.putSubmission(submission("s2", "pA", T0 + 10));
      await store.putSubmission(submission("s1", "pA", T0));
      await store.putSubmission(submission("sB", "pB", T0 + 5));
      const listA = await store.listSubmissions("pA");
      expect(listA.map((s) => s.id)).toEqual(["s1", "s2"]);
      // same id again: overwritten, not duplicated
      await store.putSubmission(submission("s1", "pA", T0));
      expect((await store.listSubmissions("pA")).length).toBe(2);
    });

    it("deleteSubmissions only deletes the caller's pairing ids and reports the count", async () => {
      const { store } = await make();
      await store.putSubmission(submission("s1", "pA"));
      await store.putSubmission(submission("s2", "pA"));
      await store.putSubmission(submission("sB", "pB"));
      // pB's caller tries to delete pA's ids: nothing happens
      expect(await store.deleteSubmissions("pB", ["s1", "nope"])).toBe(0);
      expect((await store.listSubmissions("pA")).length).toBe(2);
      // the owner deletes: only the ids that exist under pA are counted
      expect(await store.deleteSubmissions("pA", ["s1", "nope"])).toBe(1);
      expect((await store.listSubmissions("pA")).map((s) => s.id)).toEqual(["s2"]);
    });

    it("expired submissions never come back from listSubmissions", async () => {
      const { store, advance } = await make();
      await store.putSubmission(submission("s1", "pA", T0, T0 + 1000));
      await store.putSubmission(submission("s2", "pA", T0, T0 + 90_000));
      if (advance) advance(2000); // past s1's expiry
      await store.sweep(T0 + 2000);
      const ids = (await store.listSubmissions("pA")).map((s) => s.id);
      expect(ids).toEqual(["s2"]);
    });
  });
}

relayStoreContract("memory", async () => ({ store: new MemoryRelayStore() }));

relayStoreContract("upstash (fake REST)", async () => {
  const fake = new FakeUpstash();
  const store = new UpstashRelayStore({ url: "https://fake.upstash.io", token: "tok", fetchImpl: fake.fetchImpl, now: () => fake.now });
  return {
    store,
    advance: (ms) => {
      fake.now += ms;
    },
  };
});

function limiterContract(name, make) {
  describe(`rate limiter contract: ${name}`, () => {
    it("allows up to the limit, then blocks with retry-after", async () => {
      const { limiter } = await make();
      for (let i = 0; i < 3; i++) {
        const r = await limiter.hit("k", 3, 60_000);
        expect(r.allowed).toBe(true);
      }
      const r4 = await limiter.hit("k", 3, 60_000);
      expect(r4.allowed).toBe(false);
      expect(r4.retryAfterMs).toBeGreaterThan(0);
      // a different key has its own budget
      expect((await limiter.hit("other", 3, 60_000)).allowed).toBe(true);
    });

    it("the window resets after it passes", async () => {
      const { limiter, advance } = await make();
      for (let i = 0; i < 3; i++) await limiter.hit("k", 3, 60_000);
      expect((await limiter.hit("k", 3, 60_000)).allowed).toBe(false);
      advance(61_000);
      expect((await limiter.hit("k", 3, 60_000)).allowed).toBe(true);
    });
  });
}

limiterContract("memory", () => {
  let now = T0;
  return { limiter: new MemoryRateLimiter(() => now), advance: (ms) => (now += ms) };
});

limiterContract("upstash (fake REST)", () => {
  const fake = new FakeUpstash();
  return {
    limiter: new UpstashRateLimiter({ url: "https://fake.upstash.io", token: "tok", fetchImpl: fake.fetchImpl }),
    advance: (ms) => {
      fake.now += ms;
    },
  };
});

describe("upstash adapter details", () => {
  it("authenticates with the bearer token on every pipeline call", async () => {
    const fake = new FakeUpstash();
    const store = new UpstashRelayStore({ url: "https://fake.upstash.io", token: "tok", fetchImpl: fake.fetchImpl });
    await store.putPairing(pairing("p9"));
    expect(fake.lastAuth).toBe("Bearer tok");
    expect(fake.calls).toBe(1);
  });

  it("propagates an Upstash error entry as a rejected store call", async () => {
    const failing = { fetchImpl: async () => ({ ok: true, status: 200, json: async () => [{ error: "ERR fake" }] }) };
    const store = new UpstashRelayStore({ url: "https://fake.upstash.io", token: "tok", fetchImpl: failing.fetchImpl });
    await expect(store.getPairing("p")).rejects.toThrow(/ERR fake/);
  });

  it("pairings get a native TTL that covers their expiry window", async () => {
    const fake = new FakeUpstash();
    const store = new UpstashRelayStore({ url: "https://fake.upstash.io", token: "tok", fetchImpl: fake.fetchImpl });
    const p = pairing("p10", T0 + 120_000);
    await store.putPairing(p, T0);
    // after the pairing expiry the key is gone (native TTL), the adapter
    // reports the record as absent rather than returning a stale pairing
    fake.now = T0 + 121_000;
    expect(await store.getPairing("p10")).toBeNull();
  });
});
