/**
 * Shared relay transport tests (A3/A5): CORS is identical for the Vercel
 * entries and the dev server; Tauri origins + localhost are allowed, no
 * wildcard; oversized bodies are rejected; storage failures fail closed;
 * internal errors never leak their message.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { corsHeaders, MAX_RELAY_BODY_BYTES, resolveCorsOrigin, serveRelayRequest } from "../api/lib/relay-http.js";

const OK_ENV = { IOMR_RELAY_STORAGE: "memory" }; // selection tests run off-Vercel

function post(body, extra = {}) {
  return serveRelayRequest(
    { method: "POST", origin: "tauri://localhost", rawBody: JSON.stringify(body), env: OK_ENV, clientKey: "203.0.113.9", ...extra },
  );
}

describe("resolveCorsOrigin (A3)", () => {
  it("allows the three real Tauri webview origins (Windows/macOS/Linux)", () => {
    expect(resolveCorsOrigin("tauri://localhost")).toBe("tauri://localhost");
    expect(resolveCorsOrigin("http://tauri.localhost")).toBe("http://tauri.localhost");
    expect(resolveCorsOrigin("https://tauri.localhost")).toBe("https://tauri.localhost");
  });

  it("allows local development on any port", () => {
    expect(resolveCorsOrigin("http://localhost:1420")).toBe("http://localhost:1420");
    expect(resolveCorsOrigin("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    expect(resolveCorsOrigin("http://[::1]:3000")).toBe("http://[::1]:3000");
  });

  it("rejects everything else, including look-alikes and null", () => {
    expect(resolveCorsOrigin("https://evil.example")).toBeNull();
    expect(resolveCorsOrigin("tauri://evil.localhost")).toBeNull();
    expect(resolveCorsOrigin("null")).toBeNull();
    expect(resolveCorsOrigin("https://iomr.vercel.app")).toBeNull();
    expect(resolveCorsOrigin(undefined)).toBeNull();
    expect(resolveCorsOrigin("")).toBeNull();
  });

  it("never issues a wildcard", () => {
    for (const o of ["tauri://localhost", "http://localhost:1420", null]) {
      const h = corsHeaders(o);
      expect(Object.values(h)).not.toContain("*");
    }
  });
});

describe("serveRelayRequest", () => {
  it("handles OPTIONS preflight with CORS headers for allowed origins", async () => {
    const res = await serveRelayRequest({ method: "OPTIONS", origin: "http://tauri.localhost" });
    expect(res.status).toBe(204);
    expect(res.headers["Access-Control-Allow-Origin"]).toBe("http://tauri.localhost");
    expect(res.headers["Access-Control-Allow-Methods"]).toContain("POST");
    expect(res.headers["Access-Control-Allow-Headers"]).toContain("Authorization");
  });

  it("preflight for a disallowed origin carries no CORS headers", async () => {
    const res = await serveRelayRequest({ method: "OPTIONS", origin: "https://evil.example" });
    expect(res.headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("rejects non-POST methods", async () => {
    const res = await serveRelayRequest({ method: "GET", origin: "tauri://localhost", env: OK_ENV });
    expect(res.status).toBe(405);
  });

  it("rejects malformed JSON", async () => {
    const res = await serveRelayRequest({ method: "POST", origin: "tauri://localhost", rawBody: "{nope", env: OK_ENV });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("bad-json");
  });

  it("rejects oversized request bodies with 413", async () => {
    const big = JSON.stringify({ op: "submit", envelope: { ciphertext: "F".repeat(MAX_RELAY_BODY_BYTES) } });
    expect(big.length).toBeGreaterThan(MAX_RELAY_BODY_BYTES);
    const res = await serveRelayRequest({ method: "POST", origin: "tauri://localhost", rawBody: big, env: OK_ENV });
    expect(res.status).toBe(413);
    expect(res.body.error).toBe("payload-too-large");
  });

  it("fails closed when storage is not configured (503, every op)", async () => {
    const res = await post({ op: "poll" }, { env: { VERCEL: "1", IOMR_RELAY_STORAGE: "memory" } });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("storage-unconfigured");
  });

  it("masks internal errors: no message ever reaches the caller", async () => {
    const res = await serveRelayRequest(
      { method: "POST", origin: "tauri://localhost", rawBody: JSON.stringify({ op: "pair-start" }), env: OK_ENV, clientKey: "203.0.113.9" },
      {
        handleRelay: async () => {
          throw new Error("secret internal: redis password offbyone");
        },
      },
    );
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toMatch(/secret|redis|offbyone/);
    expect(res.body).toEqual({ error: "internal" });
  });

  it("routes a valid op to the handler with the selected context", async () => {
    const res = await post({ op: "none" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("unknown-op");
    expect(res.headers["Access-Control-Allow-Origin"]).toBe("tauri://localhost");
  });
});

describe("dev server parity (A3)", () => {
  it("relay-dev.mjs uses the SAME transport module, not its own CORS code", () => {
    const src = readFileSync(resolve(import.meta.dirname ?? ".", "../scripts/relay-dev.mjs"), "utf8");
    expect(src).toMatch(/relay-http\.js/);
    expect(src).not.toMatch(/Access-Control-Allow-Origin/);
  });
});
