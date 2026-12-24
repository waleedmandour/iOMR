/**
 * Vercel serverless entrypoint for the Teacher Mode relay (student-PWA
 * workspace). The REPO ROOT carries an identical wrapper at api/relay.ts
 * so Mode-A deployments (Root Directory = repository root) pick the
 * function up too — Vercel only scans <rootDir>/api. Both entries share
 * ALL transport logic (CORS, size limits, error masking, storage
 * selection) via api/lib/relay-http.js; the root vercel.json also
 * excludes /api/* from the SPA rewrites.
 *
 * POST /api/relay  with JSON body { op, ... } — one endpoint, op-routed
 * (pair-start, pair-claim, submit, poll, ack, devices, revoke), see
 * api/lib/relay-core.js for the security rules.
 *
 * Storage (fail closed, docs/VERCEL-DEPLOY.md):
 *  - IOMR_RELAY_STORAGE=upstash + UPSTASH_REDIS_REST_URL/TOKEN → durable
 *    Upstash Redis adapter (production; database region ap-south-1
 *    Mumbai, function pinned to bom1).
 *  - anything else on Vercel → 503 for every op. "memory" is refused on
 *    the platform (a per-lambda memory store loses submissions) and
 *    unknown values are refused everywhere.
 *  - IOMR_RELAY_ENROLMENT_CODE (server-side secret, entered once in the
 *    desktop settings) is required by pair-start on server deployments.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { serveRelayRequest } from "./lib/relay-http.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const rawBody = typeof req.body === "string" ? req.body : req.body == null ? "" : JSON.stringify(req.body);
  const out = await serveRelayRequest({
    method: req.method ?? "POST",
    origin: typeof req.headers.origin === "string" ? req.headers.origin : undefined,
    rawBody,
    authorization: typeof req.headers.authorization === "string" ? req.headers.authorization : undefined,
    env: process.env as Record<string, string | undefined>,
    clientKey: String(req.headers["x-real-ip"] ?? req.headers["x-forwarded-for"] ?? "unknown").split(",")[0].trim(),
  });
  for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, String(v));
  if (out.body === null) res.status(out.status).end();
  else res.status(out.status).json(out.body);
}
