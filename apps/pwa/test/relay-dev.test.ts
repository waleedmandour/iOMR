/**
 * REGRESSION (caught by the teacher-mode e2e in CI): the dev server must
 * hold ONE storage context for the PROCESS LIFETIME. A per-request
 * selectStorage silently drops the memory store between requests —
 * pair-start returned 200, the very next pair-claim was 404
 * unknown-pairing, and the e2e failed at "Paired: Phone".
 *
 * This test spawns the REAL dev server script and asserts state survives
 * across separate HTTP requests.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const PORT = 8793;
const URL = `http://127.0.0.1:${PORT}/api/relay`;

let proc;
let stderr = "";

beforeAll(async () => {
  const script = resolve(import.meta.dirname ?? ".", "../scripts/relay-dev.mjs");
  proc = spawn(process.execPath, [script, String(PORT)], { stdio: "pipe" });
  proc.stderr.on("data", (d) => (stderr += String(d)));
  // wait for readiness
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "none" }) });
      if (res.status === 400) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`relay dev server did not start\n${stderr}`);
});

afterAll(() => {
  proc?.kill();
});

async function call(body, token) {
  const headers = { "Content-Type": "application/json", Origin: "http://localhost:4173" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(URL, { method: "POST", headers, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("relay-dev.mjs (spawned, real HTTP)", () => {
  it("keeps storage state across requests (pair-start → devices → pair-claim)", async () => {
    const start = await call({
      op: "pair-start",
      pairId: "devserver-test",
      nonce: "nonce-devserver",
      pub: "A".repeat(43) + "=",
      sigPub: "B".repeat(43) + "=",
      exp: Date.now() + 60_000,
    });
    expect(start.status).toBe(200);
    const token = start.body.desktopToken as string;
    expect(token).toBeTruthy();

    // the SAME process must still know the desktop token (regression:
    // this was 401 unknown-desktop with a per-request store)
    const devices = await call({ op: "devices" }, token);
    expect(devices.status).toBe(200);
    expect(Array.isArray(devices.body.devices)).toBe(true);

    // ...and the pairing row (regression: this was 404 unknown-pairing)
    const claim = await call({
      op: "pair-claim",
      pairId: "devserver-test",
      nonce: "nonce-devserver",
      devicePub: "C".repeat(43) + "=",
      deviceName: "CI phone",
    });
    expect(claim.status).toBe(200);
    expect(claim.body.deviceId).toBeTruthy();

    // the QR is single-use even across requests
    const second = await call({ op: "pair-claim", pairId: "devserver-test", nonce: "nonce-devserver", devicePub: "C".repeat(43) + "=" });
    expect(second.status).toBe(404);
  });

  it("answers a disallowed origin without CORS headers", async () => {
    const res = await fetch(URL, { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" } });
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});
