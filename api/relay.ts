/**
 * MODE-A WRAPPER (A4): Vercel discovers serverless functions only under
 * <Root Directory>/api. With the repo-root project (Root Directory =
 * repository root), the workspace copy at apps/pwa/api/relay.ts was NEVER
 * deployed — POST /api/relay fell through the SPA rewrite to index.html
 * (verified 2026-12-24: HTTP 405, content-disposition index.html). This
 * wrapper at the root puts the function on that path in BOTH deployment
 * modes without touching the Vercel dashboard.
 *
 * It imports the SAME shared transport + handler as the workspace entry
 * (apps/pwa/api/lib/relay-http.js → relay-core.js), so the two entries
 * cannot drift: one CORS policy, one body limit, one fail-closed storage
 * selection, one error-masking rule. The root vercel.json pins this
 * function to bom1 and excludes /api/* from the SPA rewrites.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { serveRelayRequest } from "../apps/pwa/api/lib/relay-http.js";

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
