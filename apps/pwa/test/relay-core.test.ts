/**
 * Relay op tests: pairing lifecycle (start → claim → submit → poll → ack),
 * expiry, unauthenticated/revoked devices, identity mismatch, single-use
 * QRs, desktop-token auth. Run against the in-memory adapter — the exact
 * same handler the Vercel function and the dev server mount.
 *
 * A2/A5 findings (report v0.3.0): no-lost-submission semantics, cross-
 * pairing ack protection, atomic single-use claim, enrolment code gate,
 * rate limiting. Each finding reproduces as a failing test first.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleRelay, RELAY_LIMITS } from "../api/lib/relay-core.js";
import { MemoryRelayStore, MemoryRateLimiter } from "../api/lib/relay-store.js";

const T0 = 1_700_000_000_000;

let ctx;
beforeEach(() => {
  ctx = { store: new MemoryRelayStore(), now: () => T0, durable: true };
});

let pairingCounter = 0;

async function startPairing(now = T0, extra = {}) {
  const pairId = `pair-test-${String(++pairingCounter).padStart(4, "0")}`;
  const res = await handleRelay(ctx, undefined, {
    op: "pair-start",
    pairId,
    nonce: "nonce-1234567890abcdef",
    pub: "A".repeat(43) + "=",
    sigPub: "B".repeat(43) + "=",
    exp: now + 120_000,
    ...extra,
  });
  expect(res.status).toBe(200);
  return { pairId, desktopToken: res.body.desktopToken };
}

async function claim(pairId, devicePub = "C".repeat(43) + "=") {
  const res = await handleRelay(ctx, undefined, {
    op: "pair-claim",
    pairId,
    nonce: "nonce-1234567890abcdef",
    devicePub,
    deviceName: "Test phone",
  });
  expect(res.status).toBe(200);
  return { token: res.body.token, deviceId: res.body.deviceId };
}

const envelope = () => ({
  format: "iOMR teacher envelope",
  v: 1,
  devicePub: "C".repeat(43) + "=",
  ephPub: "D".repeat(43) + "=",
  nonce: "E".repeat(16),
  ciphertext: "F".repeat(200),
  sig: "0".repeat(88),
});

afterEach(() => undefined);

describe("pair-start", () => {
  it("issues a desktop token and registers the pairing", async () => {
    const { desktopToken } = await startPairing();
    expect(desktopToken).toMatch(/^[A-Za-z0-9_-]{20,}$/);
  });

  it("refuses expiry beyond a 10-minute window", async () => {
    const res = await handleRelay(ctx, undefined, {
      op: "pair-start",
      pairId: "p",
      nonce: "n",
      pub: "A",
      sigPub: "B",
      exp: T0 + 20 * 60_000,
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("bad-request");
  });

  it("refuses to run on a non-durable deployment", async () => {
    const res = await handleRelay({ ...ctx, durable: false }, undefined, {
      op: "pair-start",
      pairId: "p",
      nonce: "n",
      pub: "A",
      sigPub: "B",
      exp: T0 + 60_000,
    });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("storage-unconfigured");
  });

  it("pair-start is rate-limited per client", async () => {
    const limiter = new MemoryRateLimiter(() => T0);
    const rlCtx = { ...ctx, limiter, clientKey: "203.0.113.9" };
    let last;
    for (let i = 0; i < RELAY_LIMITS.pairStart.limit; i++) {
      last = await handleRelay(rlCtx, undefined, {
        op: "pair-start",
        pairId: `pair-rl-${i}`,
        nonce: "nonce-1234567890abcdef",
        pub: "A".repeat(43) + "=",
        sigPub: "B".repeat(43) + "=",
        exp: T0 + 120_000,
      });
      expect(last.status).toBe(200);
    }
    const blocked = await handleRelay(rlCtx, undefined, {
      op: "pair-start",
      pairId: "pair-rl-over",
      nonce: "nonce-1234567890abcdef",
      pub: "A".repeat(43) + "=",
      sigPub: "B".repeat(43) + "=",
      exp: T0 + 120_000,
    });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe("rate-limited");
    // another client is not affected by this bucket
    const other = await handleRelay({ ...ctx, limiter, clientKey: "198.51.100.2" }, undefined, {
      op: "pair-start",
      pairId: "pair-rl-other",
      nonce: "nonce-1234567890abcdef",
      pub: "A".repeat(43) + "=",
      sigPub: "B".repeat(43) + "=",
      exp: T0 + 120_000,
    });
    expect(other.status).toBe(200);
  });

  it("requires a matching enrolment code when the relay has one configured", async () => {
    const ctxE = { ...ctx, enrolment: "iomr-enrol-2026", clientKey: "203.0.113.9" };
    const base = {
      nonce: "nonce-1234567890abcdef",
      pub: "A".repeat(43) + "=",
      sigPub: "B".repeat(43) + "=",
      exp: T0 + 120_000,
    };
    const missing = await handleRelay(ctxE, undefined, { op: "pair-start", pairId: "p1", ...base });
    expect(missing.status).toBe(403);
    expect(missing.body.error).toBe("enrolment-required");
    const wrong = await handleRelay(ctxE, undefined, { op: "pair-start", pairId: "p2", ...base, enrolment: "wrong-code" });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error).toBe("enrolment-required");
    const ok = await handleRelay(ctxE, undefined, { op: "pair-start", pairId: "p3", ...base, enrolment: "iomr-enrol-2026" });
    expect(ok.status).toBe(200);
  });

  it("fails closed on a server deployment with no enrolment code configured", async () => {
    const ctxS = { ...ctx, platform: "server" };
    const res = await handleRelay(ctxS, undefined, {
      op: "pair-start",
      pairId: "p",
      nonce: "nonce-1234567890abcdef",
      pub: "A".repeat(43) + "=",
      sigPub: "B".repeat(43) + "=",
      exp: T0 + 120_000,
    });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("enrolment-unconfigured");
  });
});

describe("pair-claim", () => {
  it("registers a device once; the QR is single-use", async () => {
    const { pairId } = await startPairing();
    const first = await claim(pairId);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    // second claim on the same QR: the pairing is already consumed → 404
    const second = await handleRelay(ctx, undefined, { op: "pair-claim", pairId, nonce: "nonce-1234567890abcdef", devicePub: "C".repeat(43) + "=" });
    expect(second.status).toBe(404);
    expect(second.body.error).toBe("unknown-pairing");
  });

  it("rejects a wrong nonce and an expired pairing", async () => {
    const { pairId } = await startPairing();
    const wrongNonce = await handleRelay(ctx, undefined, { op: "pair-claim", pairId, nonce: "wrong", devicePub: "x" });
    expect(wrongNonce.status).toBe(403);

    const expCtx = { store: ctx.store, now: () => T0 + 121_000, durable: true };
    const expired = await handleRelay(expCtx, undefined, { op: "pair-claim", pairId, nonce: "nonce-1234567890abcdef", devicePub: "x" });
    // the sweep may already have removed the expired pairing → 404, and a
    // store without an eager sweep reports 410; both reject the claim
    expect([404, 410]).toContain(expired.status);
    expect(["unknown-pairing", "pairing-expired"]).toContain(expired.body.error);
  });

  it("is single-use under concurrent claims: exactly one wins (A2/A5)", async () => {
    const { pairId, desktopToken } = await startPairing();
    const results = await Promise.all([
      handleRelay(ctx, undefined, { op: "pair-claim", pairId, nonce: "nonce-1234567890abcdef", devicePub: "C".repeat(43) + "=", deviceName: "phone-a" }),
      handleRelay(ctx, undefined, { op: "pair-claim", pairId, nonce: "nonce-1234567890abcdef", devicePub: "D".repeat(43) + "=", deviceName: "phone-b" }),
    ]);
    const winners = results.filter((r) => r.status === 200);
    expect(winners.length).toBe(1);
    // exactly ONE device may exist for the pairing afterwards
    const devices = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "devices" });
    expect(devices.body.devices.length).toBe(1);
  });

  it("pair-claim is rate-limited per client", async () => {
    const limiter = new MemoryRateLimiter(() => T0);
    const rlCtx = { ...ctx, limiter, clientKey: "203.0.113.9" };
    const { pairId, desktopToken } = await startPairing();
    // consume the pair-claim budget
    for (let i = 0; i < RELAY_LIMITS.pairClaim.limit; i++) {
      await handleRelay(rlCtx, undefined, { op: "pair-claim", pairId: `missing-${i}`, nonce: "n", devicePub: "x" });
    }
    const blocked = await handleRelay(rlCtx, undefined, { op: "pair-claim", pairId, nonce: "nonce-1234567890abcdef", devicePub: "C".repeat(43) + "=" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe("rate-limited");
  });
});

describe("submit", () => {
  it("accepts an envelope from a paired device; ciphertext only", async () => {
    const { pairId } = await startPairing();
    const { token } = await claim(pairId);
    const res = await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });
    expect(res.status).toBe(200);
    expect(res.body.accepted).toBe(true);
    expect(res.body.expiresAt).toBe(T0 + 24 * 60 * 60 * 1000);
  });

  it("rejects unauthenticated, unknown and revoked devices", async () => {
    const { pairId, desktopToken } = await startPairing();
    const { token, deviceId } = await claim(pairId);

    const noAuth = await handleRelay(ctx, undefined, { op: "submit", envelope: envelope() });
    expect(noAuth.status).toBe(401);

    const badAuth = await handleRelay(ctx, "Bearer not-a-token", { op: "submit", envelope: envelope() });
    expect(badAuth.status).toBe(401);

    const revoke = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "revoke", deviceId });
    expect(revoke.status).toBe(200);

    const revoked = await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });
    expect(revoked.status).toBe(403);
    expect(revoked.body.error).toBe("device-revoked");
  });

  it("rejects an envelope whose devicePub is not the paired device", async () => {
    const { pairId } = await startPairing();
    const { token } = await claim(pairId);
    const lying = { ...envelope(), devicePub: "Z".repeat(43) + "=" };
    const res = await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: lying });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("identity-mismatch");
  });

  it("rejects malformed envelopes", async () => {
    const { pairId } = await startPairing();
    const { token } = await claim(pairId);
    const res = await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: { format: "nope" } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("bad-envelope");
  });

  it("submit is rate-limited per device token", async () => {
    const limiter = new MemoryRateLimiter(() => T0);
    const rlCtx = { ...ctx, limiter, clientKey: "203.0.113.9" };
    const { pairId } = await startPairing();
    const { token } = await claim(pairId);
    let last;
    for (let i = 0; i < RELAY_LIMITS.submit.limit; i++) {
      last = await handleRelay(rlCtx, `Bearer ${token}`, { op: "submit", envelope: envelope() });
      expect(last.status).toBe(200);
    }
    const blocked = await handleRelay(rlCtx, `Bearer ${token}`, { op: "submit", envelope: envelope() });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe("rate-limited");
  });
});

describe("A2: no lost submissions (redelivery until ack)", () => {
  it("returns every unacknowledged submission on every poll, not only once", async () => {
    const { pairId, desktopToken } = await startPairing();
    const { token } = await claim(pairId);
    await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });

    const poll1 = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "poll" });
    expect(poll1.status).toBe(200);
    expect(poll1.body.submissions.length).toBe(1);

    // FINDING: the desktop crashed before storing/acking. The next poll
    // must deliver the SAME submission again — today it is marked
    // delivered on poll and hidden forever.
    const poll2 = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "poll" });
    expect(poll2.status).toBe(200);
    expect(poll2.body.submissions.length).toBe(1);
    expect(poll2.body.submissions[0].id).toBe(poll1.body.submissions[0].id);

    // only ack removes it
    const ack = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "ack", ids: poll2.body.submissions.map((s) => s.id) });
    expect(ack.body.deleted).toBe(1);
    const poll3 = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "poll" });
    expect(poll3.body.submissions.length).toBe(0);
  });

  it("expired undelivered ciphertext is swept", async () => {
    const { pairId, desktopToken } = await startPairing();
    const { token } = await claim(pairId);
    await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });
    const later = { store: ctx.store, now: () => T0 + 25 * 60 * 60 * 1000, durable: true };
    const poll = await handleRelay(later, `Bearer ${desktopToken}`, { op: "poll" });
    expect(poll.body.submissions.length).toBe(0);
  });

  it("ack deletes only submissions that belong to the caller's pairing", async () => {
    const mine = await startPairing();
    const other = await startPairing(T0 + 1000);
    const { token } = await claim(mine.pairId);
    await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });

    const poll = await handleRelay(ctx, `Bearer ${mine.desktopToken}`, { op: "poll" });
    const ids = poll.body.submissions.map((s) => s.id);
    expect(ids.length).toBe(1);

    // FINDING: a different desktop's token must not be able to delete
    // another pairing's submissions. Today deleteSubmissions ignores the
    // pairing entirely.
    const crossAck = await handleRelay(ctx, `Bearer ${other.desktopToken}`, { op: "ack", ids });
    expect(crossAck.body.deleted).toBe(0);

    const stillThere = await handleRelay(ctx, `Bearer ${mine.desktopToken}`, { op: "poll" });
    expect(stillThere.body.submissions.length).toBe(1);
  });
});

describe("poll / ack", () => {
  it("delivers submissions to the desktop token only, ack deletes them", async () => {
    const { pairId, desktopToken } = await startPairing();
    const { token } = await claim(pairId);
    await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });
    await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });

    // a device token must NOT be able to poll
    const asDevice = await handleRelay(ctx, `Bearer ${token}`, { op: "poll" });
    expect(asDevice.status).toBe(401);

    const poll = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "poll" });
    expect(poll.status).toBe(200);
    const subs = poll.body.submissions;
    expect(subs.length).toBe(2);
    // ciphertext only — no plaintext fields anywhere
    expect(JSON.stringify(subs)).not.toContain("iOMR teacher scan");

    const ack = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "ack", ids: subs.map((s) => s.id) });
    expect(ack.body.deleted).toBe(2);
    const poll2 = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "poll" });
    expect(poll2.body.submissions.length).toBe(0);
  });
});

describe("devices / revoke", () => {
  it("lists paired devices for the desktop token", async () => {
    const { pairId, desktopToken } = await startPairing();
    await claim(pairId, "C".repeat(43) + "=");
    const res = await handleRelay(ctx, `Bearer ${desktopToken}`, { op: "devices" });
    const devices = res.body.devices;
    expect(devices.length).toBe(1);
    expect(devices[0].deviceName).toBe("Test phone");
    expect(devices[0].revoked).toBe(false);
    // no token material or public keys are exposed in the listing
    expect(JSON.stringify(devices)).not.toContain("token");
    expect(JSON.stringify(devices)).not.toContain("devicePub");
  });

  it("another desktop's token sees only its own session", async () => {
    await startPairing();
    const other = await startPairing(T0 + 1000);
    const res = await handleRelay(ctx, `Bearer ${other.desktopToken}`, { op: "devices" });
    expect(res.status).toBe(200);
    expect(res.body.devices.length).toBe(0); // other session is empty
  });
});
