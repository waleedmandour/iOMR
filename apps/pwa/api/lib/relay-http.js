/**
 * Shared relay transport (A3/A5): ONE implementation of CORS, method
 * checks, body-size limits, JSON parsing, storage selection and error
 * masking — used by BOTH the Vercel entries and the dev server, so tests
 * cannot hide a difference between them.
 */
import { handleRelay } from "./relay-core.js";
import { MemoryRelayStore, MemoryRateLimiter } from "./relay-store.js";
import { selectStorage } from "./relay-entry.js";

/** Tauri 2 webview origins: tauri://localhost (macOS/Linux WebKit) and
 * http(s)://tauri.localhost (Windows WebView2). Local development allows
 * the Vite/Tauri dev servers on localhost only. NO wildcard in production:
 * the ACAO header reflects one of these exact origins or is omitted. */
const EXACT_ORIGINS = new Set(["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"]);
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function resolveCorsOrigin(origin) {
  if (typeof origin !== "string" || origin === "" || origin === "null") return null;
  if (EXACT_ORIGINS.has(origin)) return origin;
  if (LOCAL_ORIGIN.test(origin)) return origin;
  return null;
}

export function corsHeaders(origin) {
  if (!origin) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** Envelopes carry compressed PNG crops; 2 MB covers the largest legal
 * envelope several times over while capping abuse. */
export const MAX_RELAY_BODY_BYTES = 2_000_000;

const jsonHeaders = (origin) => ({ "Content-Type": "application/json", "Cache-Control": "no-store", ...corsHeaders(origin) });

/**
 * One request in, one response out. `input`:
 *   { method, origin, rawBody, env, clientKey }
 * `overrides` (tests only): { selectStorage, handleRelay }
 * Returns { status, body, headers }.
 */
export async function serveRelayRequest(input, overrides = {}) {
  const origin = resolveCorsOrigin(input.origin);
  const select = overrides.selectStorage ?? selectStorage;
  const relay = overrides.handleRelay ?? handleRelay;

  if (input.method === "OPTIONS") {
    // preflight: 204 with CORS headers when the origin is allowed; without
    // them the browser blocks the request — no wildcard is ever sent
    return { status: origin ? 204 : 403, body: null, headers: origin ? corsHeaders(origin) : { Vary: "Origin" } };
  }
  if (input.method !== "POST") {
    return { status: 405, body: { error: "method-not-allowed", detail: "POST only" }, headers: jsonHeaders(origin) };
  }

  let body;
  if (typeof input.rawBody !== "string" || input.rawBody.length === 0) {
    body = {};
  } else {
    if (input.rawBody.length > MAX_RELAY_BODY_BYTES) {
      return { status: 413, body: { error: "payload-too-large" }, headers: jsonHeaders(origin) };
    }
    try {
      body = JSON.parse(input.rawBody);
    } catch {
      return { status: 400, body: { error: "bad-json" }, headers: jsonHeaders(origin) };
    }
  }

  try {
    const sel = select(input.env ?? {});
    if (sel.error) {
      return { status: sel.status ?? 503, body: { error: "storage-unconfigured", detail: sel.detail }, headers: jsonHeaders(origin) };
    }
    const ctx = {
      store: sel.store,
      limiter: sel.limiter,
      now: () => Date.now(),
      durable: true,
      clientKey: input.clientKey ?? "unknown",
    };
    if (sel.enrolment !== undefined) ctx.enrolment = sel.enrolment;
    if (sel.platform) ctx.platform = sel.platform;
    const out = await relay(ctx, input.authorization, body);
    return { status: out.status, body: out.body, headers: jsonHeaders(origin) };
  } catch (e) {
    // never leak internals to the caller (A5); log server-side only
    console.error("[relay] internal error:", e instanceof Error ? e.message : e);
    return { status: 500, body: { error: "internal" }, headers: jsonHeaders(origin) };
  }
}

/** Local-development context builder (dev server / e2e): memory store,
 * memory limiter, enrolment optional via env. Not used on Vercel — the
 * Vercel entries build their context exclusively through selectStorage. */
export function makeLocalContext(env = {}) {
  return {
    storage: "memory",
    onVercel: false,
    platform: "local",
    store: new MemoryRelayStore(),
    limiter: new MemoryRateLimiter(),
    enrolment: typeof env.IOMR_RELAY_ENROLMENT_CODE === "string" && env.IOMR_RELAY_ENROLMENT_CODE.length > 0 ? env.IOMR_RELAY_ENROLMENT_CODE : undefined,
  };
}
