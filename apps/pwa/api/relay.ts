/**
 * Vercel serverless entrypoint for the Teacher Mode relay.
 *
 * POST /api/relay  with JSON body { op, ... } — one endpoint, op-routed
 * (pair-start, pair-claim, submit, poll, ack, devices, revoke), see
 * api/lib/relay-core.js for the security rules.
 *
 * Storage: IOMR_RELAY_STORAGE selects the adapter.
 *  - unset/"memory" → in-memory, LOCAL DEVELOPMENT ONLY: pair-starts are
 *    refused outside localhost (a per-lambda memory store cannot hold
 *    state across invocations and would silently lose submissions).
 *  - production adapters (Supabase / Upstash / Neon / Vercel KV) are an
 *    explicit owner decision — implement the RelayStore interface and
 *    register it below. See docs/DECISIONS.md (relay decision) for the
 *    requirements: ciphertext only, delete on ack/expiry, token→pairId
 *    mapping, device registry with revocation.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleRelay } from "./lib/relay-core.js";
import { MemoryRelayStore } from "./lib/relay-store.js";

// One memory store per lambda instance: correct for local dev, explicitly
// refused for production pair-starts via ctx.durable below.
const memory = new MemoryRelayStore();

function makeContext(req: VercelRequest) {
  const storage = String(process.env.IOMR_RELAY_STORAGE ?? "memory");
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host ?? ""));
  return {
    store: memory,
    now: () => Date.now(),
    durable: storage !== "memory" || isLocal,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method-not-allowed", detail: "POST only" });
    return;
  }
  let body: Record<string, unknown>;
  try {
    body = typeof req.body === "string" ? (JSON.parse(req.body) as Record<string, unknown>) : (req.body as Record<string, unknown>);
  } catch {
    res.status(400).json({ error: "bad-json" });
    return;
  }
  try {
    const out = await handleRelay(makeContext(req), req.headers.authorization, body as { op: string });
    res.status(out.status).json(out.body);
  } catch (e) {
    // never leak internals to the caller; the relay holds ciphertext only
    res.status(500).json({ error: "internal", detail: String((e as Error).message ?? "").slice(0, 120) });
  }
}
