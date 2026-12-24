/**
 * Relay operations (pure over the storage adapter) — pair, claim, submit,
 * poll, ack, devices, revoke. Request/response objects are plain data so
 * every rule below is unit-testable without HTTP.
 *
 * Security rules enforced HERE (the relay's whole security surface):
 *  - pairing QRs are single-use and expire in 2 minutes (value from the
 *    schema package, PAIRING_TTL_MS);
 *  - submissions are accepted only from devices whose bearer token maps to
 *    a NON-revoked device registered under the desktop's pairing;
 *  - the envelope's devicePub must equal the paired device's key (a device
 *    cannot post under another identity);
 *  - polling/acking/listing/revoking require the desktop token;
 *  - everything expires: undelivered ciphertext is dropped after
 *    SUBMISSION_TTL_MS, pairings after 2 minutes; ack deletes on receipt.
 *
 * Plain JS so Node runs it directly (dev server + e2e); the Vercel
 * entry (api/relay.ts) imports the same file.
 */
import { createHash, randomBytes } from "node:crypto";
import { relayEnvelopeSchema, SUBMISSION_TTL_MS } from "@iomr/schema";

export function sha256B64Url(s) {
  return createHash("sha256").update(s).digest("base64url");
}

function newToken() {
  return randomBytes(32).toString("base64url");
}

function newId(prefix) {
  return `${prefix}_${randomBytes(16).toString("base64url")}`;
}

const ok = (body) => ({ status: 200, body });
const err = (status, code, detail = "") => ({
  status,
  body: { error: code, ...(detail ? { detail } : {}) },
});

function bearer(authHeader) {
  if (typeof authHeader !== "string") return null;
  const m = /^Bearer\s+(.+)$/i.exec(authHeader);
  return m ? m[1] : null;
}

/** ctx: { store, now(): number, durable: boolean } */
export async function handleRelay(ctx, authHeader, req) {
  const now = ctx.now();
  await ctx.store.sweep(now);

  switch (req.op) {
    // --- desktop: register a fresh pairing QR -----------------------------
    case "pair-start": {
      const pairId = typeof req.pairId === "string" ? req.pairId : "";
      const nonce = typeof req.nonce === "string" ? req.nonce : "";
      const pub = typeof req.pub === "string" ? req.pub : "";
      const sigPub = typeof req.sigPub === "string" ? req.sigPub : "";
      const exp = typeof req.exp === "number" ? req.exp : 0;
      if (!pairId || !nonce || !pub || !sigPub || !(exp > now && exp <= now + 10 * 60_000)) {
        return err(400, "bad-request", "pairing fields missing or expiry out of range");
      }
      if (!ctx.durable) {
        return err(503, "storage-unconfigured", "no durable relay storage is configured for this deployment");
      }
      const desktopToken = newToken();
      await ctx.store.putPairing({ pairId, nonce, pub, sigPub, exp, desktopTokenHash: sha256B64Url(desktopToken) });
      await ctx.store.putDesktopToken(sha256B64Url(desktopToken), pairId);
      return ok({ desktopToken, exp });
    }

    // --- phone: claim a pairing QR ---------------------------------------
    case "pair-claim": {
      const pairId = typeof req.pairId === "string" ? req.pairId : "";
      const nonce = typeof req.nonce === "string" ? req.nonce : "";
      const devicePub = typeof req.devicePub === "string" ? req.devicePub : "";
      const deviceName = typeof req.deviceName === "string" ? String(req.deviceName).slice(0, 80) : "";
      const pairing = pairId ? await ctx.store.getPairing(pairId) : null;
      if (!pairing) return err(404, "unknown-pairing");
      if (pairing.exp < now) {
        await ctx.store.deletePairing(pairId);
        return err(410, "pairing-expired");
      }
      if (nonce !== pairing.nonce) return err(403, "bad-nonce");
      if (!devicePub) return err(400, "bad-request", "devicePub missing");
      const token = newToken();
      const deviceId = newId("dev");
      await ctx.store.putDevice({
        deviceId,
        pairId,
        devicePub,
        deviceName,
        tokenHash: sha256B64Url(token),
        createdAt: now,
        revoked: false,
      });
      // single-use: the QR is dead after one claim
      await ctx.store.deletePairing(pairId);
      return ok({ deviceId, token, deviceName });
    }

    // --- phone: push one encrypted submission -----------------------------
    case "submit": {
      const token = bearer(authHeader);
      if (!token) return err(401, "unauthenticated");
      const device = await ctx.store.getDeviceByTokenHash(sha256B64Url(token));
      if (!device) return err(401, "unknown-device");
      if (device.revoked) return err(403, "device-revoked");
      const parsed = relayEnvelopeSchema.safeParse(req.envelope);
      if (!parsed.success) return err(400, "bad-envelope");
      if (parsed.data.devicePub !== device.devicePub) {
        return err(403, "identity-mismatch", "envelope is not signed by the paired device");
      }
      const id = newId("sub");
      await ctx.store.putSubmission({
        id,
        pairId: device.pairId,
        devicePub: device.devicePub,
        envelope: parsed.data,
        createdAt: now,
        expiresAt: now + SUBMISSION_TTL_MS,
        delivered: false,
      });
      return ok({ accepted: true, id, expiresAt: now + SUBMISSION_TTL_MS });
    }

    // --- desktop: everything below requires the desktop token -------------
    case "poll":
    case "ack":
    case "devices":
    case "revoke": {
      const token = bearer(authHeader);
      if (!token) return err(401, "unauthenticated");
      if (!ctx.durable) {
        return err(503, "storage-unconfigured", "no durable relay storage is configured for this deployment");
      }
      const tokenHash = sha256B64Url(token);
      const pairId = await ctx.store.getPairIdByDesktopTokenHash(tokenHash);
      if (!pairId) return err(401, "unknown-desktop");

      if (req.op === "poll") {
        const subs = await ctx.store.listSubmissions(pairId);
        // mark delivered on poll (at-least-once: the desktop acks to delete;
        // redelivery on the next poll is harmless — the desktop dedupes)
        await Promise.all(subs.map((s) => ctx.store.putSubmission({ ...s, delivered: true })));
        return ok({
          submissions: subs.map((s) => ({ id: s.id, envelope: s.envelope, createdAt: s.createdAt })),
        });
      }
      if (req.op === "ack") {
        const ids = Array.isArray(req.ids) ? req.ids.filter((x) => typeof x === "string") : [];
        await ctx.store.deleteSubmissions(ids);
        return ok({ deleted: ids.length });
      }
      if (req.op === "devices") {
        const devices = await ctx.store.listDevices(pairId);
        return ok({
          devices: devices.map((d) => ({
            deviceId: d.deviceId,
            deviceName: d.deviceName,
            createdAt: d.createdAt,
            revoked: d.revoked,
          })),
        });
      }
      // revoke
      const deviceId = typeof req.deviceId === "string" ? req.deviceId : "";
      const device = deviceId ? await ctx.store.getDevice(deviceId) : null;
      if (!device || device.pairId !== pairId) return err(404, "unknown-device");
      await ctx.store.revokeDevice(deviceId);
      return ok({ revoked: deviceId });
    }

    default:
      return err(400, "unknown-op", String(req.op));
  }
}
