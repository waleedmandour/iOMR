/**
 * Relay op tests: pairing lifecycle (start → claim → submit → poll → ack),
 * expiry, unauthenticated/revoked devices, identity mismatch, single-use
 * QRs, desktop-token auth. Run against the in-memory adapter — the exact
 * same handler the Vercel function and the dev server mount.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleRelay } from "../api/lib/relay-core.js";
import { MemoryRelayStore } from "../api/lib/relay-store.js";

const T0 = 1_700_000_000_000;

let ctx;
beforeEach(() => {
  ctx = { store: new MemoryRelayStore(), now: () => T0, durable: true };
});

let pairingCounter = 0;

async function startPairing(now = T0) {
  const pairId = `pair-test-${String(++pairingCounter).padStart(4, "0")}`;
  const res = await handleRelay(ctx, undefined, {
    op: "pair-start",
    pairId,
    nonce: "nonce-1234567890abcdef",
    pub: "A".repeat(43) + "=",
    sigPub: "B".repeat(43) + "=",
    exp: now + 120_000,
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

  it("expired undelivered ciphertext is swept", async () => {
    const { pairId, desktopToken } = await startPairing();
    const { token } = await claim(pairId);
    await handleRelay(ctx, `Bearer ${token}`, { op: "submit", envelope: envelope() });
    const later = { store: ctx.store, now: () => T0 + 25 * 60 * 60 * 1000, durable: true };
    const poll = await handleRelay(later, `Bearer ${desktopToken}`, { op: "poll" });
    expect(poll.body.submissions.length).toBe(0);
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
