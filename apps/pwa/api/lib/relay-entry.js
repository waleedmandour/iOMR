/**
 * Relay storage SELECTION (A1, fail closed). The Vercel entries call
 * selectStorage(process.env) on every request; any unconfigured or
 * unknown state returns { error } and the entry answers 503 for EVERY
 * op — the relay never silently falls back to in-memory storage, which
 * cannot hold state across lambda invocations and would lose
 * submissions.
 *
 * Rules:
 *  - "memory" is allowed ONLY outside Vercel. The platform is detected
 *    from the environment (VERCEL / VERCEL_ENV), never from the Host
 *    header (an attacker controls that header).
 *  - "upstash" requires UPSTASH_REDIS_REST_URL (https) and
 *    UPSTASH_REDIS_REST_TOKEN; missing credentials → 503.
 *  - ANY other value → 503, locally included.
 *
 * The enrolment code (A5) is read here too so pair-start can require it.
 */
import { MemoryRelayStore, MemoryRateLimiter } from "./relay-store.js";
import { UpstashRelayStore, UpstashRateLimiter } from "./relay-store-upstash.js";

export function isVercel(env = {}) {
  if (env.VERCEL === "1") return true;
  const venv = String(env.VERCEL_ENV ?? "");
  return venv === "production" || venv === "preview" || venv === "development";
}

function enrolmentFromEnv(env) {
  const code = String(env.IOMR_RELAY_ENROLMENT_CODE ?? "").trim();
  return code.length > 0 ? code : undefined;
}

export function selectStorage(env = {}) {
  const value = String(env.IOMR_RELAY_STORAGE ?? "memory").trim().toLowerCase();
  const onVercel = isVercel(env);

  if (value !== "memory" && value !== "upstash") {
    return {
      error: "storage-unconfigured",
      status: 503,
      detail: `unsupported IOMR_RELAY_STORAGE value "${value}" — use "memory" (local only) or "upstash"`,
      onVercel,
    };
  }

  if (value === "memory") {
    if (onVercel) {
      return {
        error: "storage-unconfigured",
        status: 503,
        detail: "memory storage is local-development only; on Vercel set IOMR_RELAY_STORAGE=upstash with UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (docs/VERCEL-DEPLOY.md)",
        onVercel,
      };
    }
    return {
      storage: "memory",
      onVercel,
      platform: "local",
      store: new MemoryRelayStore(),
      limiter: new MemoryRateLimiter(),
      enrolment: enrolmentFromEnv(env),
    };
  }

  const url = String(env.UPSTASH_REDIS_REST_URL ?? "").trim();
  const token = String(env.UPSTASH_REDIS_REST_TOKEN ?? "").trim();
  if (!/^https:\/\/.+/i.test(url) || token.length === 0) {
    return {
      error: "storage-unconfigured",
      status: 503,
      detail: "IOMR_RELAY_STORAGE=upstash needs UPSTASH_REDIS_REST_URL (https) and UPSTASH_REDIS_REST_TOKEN",
      onVercel,
    };
  }
  return {
    storage: "upstash",
    onVercel,
    platform: onVercel ? "server" : "local",
    store: new UpstashRelayStore({ url, token }),
    limiter: new UpstashRateLimiter({ url, token }),
    enrolment: enrolmentFromEnv(env),
  };
}
