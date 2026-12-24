/**
 * Relay entry: storage selection must FAIL CLOSED.
 *  - an unknown IOMR_RELAY_STORAGE value → 503 (no silent fallback to memory)
 *  - missing Upstash credentials → 503
 *  - memory is allowed ONLY outside Vercel (platform env, not the Host header)
 *  - upstash with credentials → durable adapter
 * Plus deployment guards: the root api/relay.ts wrapper exists and the SPA
 * rewrites never capture /api/*.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { selectStorage } from "../api/lib/relay-entry.js";
import { UpstashRelayStore } from "../api/lib/relay-store-upstash.js";

const REPO = resolve(import.meta.dirname ?? ".", "../../..");

describe("selectStorage (fail closed)", () => {
  it("defaults to memory outside Vercel", () => {
    const sel = selectStorage({});
    expect(sel.error).toBeUndefined();
    expect(sel.storage).toBe("memory");
    expect(sel.onVercel).toBe(false);
    expect(typeof sel.store.putPairing).toBe("function");
    expect(typeof sel.limiter.hit).toBe("function");
  });

  it("refuses memory on Vercel (platform environment, not the Host header)", () => {
    const sel = selectStorage({ VERCEL: "1" });
    expect(sel.error).toBe("storage-unconfigured");
    expect(sel.status).toBe(503);
    const sel2 = selectStorage({ VERCEL_ENV: "production" });
    expect(sel2.error).toBe("storage-unconfigured");
  });

  it("refuses an unknown storage value everywhere", () => {
    for (const env of [{}, { VERCEL: "1" }]) {
      const sel = selectStorage({ ...env, IOMR_RELAY_STORAGE: "supabase" });
      expect(sel.error).toBe("storage-unconfigured");
      expect(sel.detail).toMatch(/IOMR_RELAY_STORAGE/);
    }
  });

  it("upstash without credentials fails closed (both local and Vercel)", () => {
    for (const env of [{ IOMR_RELAY_STORAGE: "upstash" }, { VERCEL: "1", IOMR_RELAY_STORAGE: "upstash" }]) {
      const sel = selectStorage(env);
      expect(sel.error).toBe("storage-unconfigured");
    }
    const noUrl = selectStorage({ IOMR_RELAY_STORAGE: "upstash", UPSTASH_REDIS_REST_TOKEN: "t" });
    expect(noUrl.error).toBe("storage-unconfigured");
    const badUrl = selectStorage({
      IOMR_RELAY_STORAGE: "upstash",
      UPSTASH_REDIS_REST_URL: "http://not-https.example",
      UPSTASH_REDIS_REST_TOKEN: "t",
    });
    expect(badUrl.error).toBe("storage-unconfigured");
  });

  it("upstash with credentials produces the durable adapter", () => {
    const sel = selectStorage({
      IOMR_RELAY_STORAGE: "upstash",
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "tok",
    });
    expect(sel.error).toBeUndefined();
    expect(sel.storage).toBe("upstash");
    expect(sel.store).toBeInstanceOf(UpstashRelayStore);
  });

  it("values are case-insensitive and whitespace-tolerant", () => {
    const sel = selectStorage({ IOMR_RELAY_STORAGE: " UpStash ", UPSTASH_REDIS_REST_URL: "https://example.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" });
    expect(sel.error).toBeUndefined();
    expect(sel.storage).toBe("upstash");
    const mem = selectStorage({ IOMR_RELAY_STORAGE: " memory " });
    expect(mem.storage).toBe("memory");
  });
});

describe("deployment guards (A4)", () => {
  it("a root api/relay.ts wrapper exists so Mode-A deployments pick the function up", () => {
    const src = readFileSync(resolve(REPO, "api/relay.ts"), "utf8");
    expect(src).toMatch(/relay-http|relay-entry/);
  });

  it("the SPA rewrites exclude api/ in both vercel.json files", () => {
    for (const f of ["vercel.json", "apps/pwa/vercel.json"]) {
      const cfg = JSON.parse(readFileSync(resolve(REPO, f), "utf8"));
      for (const r of cfg.rewrites ?? []) {
        expect(r.source.startsWith("/((?!api/")).toBe(true);
      }
    }
  });

  it("the relay function is pinned to bom1 in the root vercel.json", () => {
    const cfg = JSON.parse(readFileSync(resolve(REPO, "vercel.json"), "utf8"));
    const fn = cfg.functions?.["api/relay.ts"];
    expect(fn).toBeTruthy();
    expect(fn.regions).toContain("bom1");
  });
});
