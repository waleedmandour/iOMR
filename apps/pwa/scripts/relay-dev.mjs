#!/usr/bin/env node
/**
 * Local relay dev server — the SAME shared transport and op handler as
 * the Vercel entries (api/lib/relay-http.js → relay-core.js): identical
 * CORS policy (Tauri origins + localhost only), the same 2 MB body
 * limit, the same fail-closed storage selection and the same error
 * masking, so tests cannot hide a difference between dev and production.
 *
 * Storage is ALWAYS in-memory here (this server is for local development
 * and the Teacher Mode e2e) — it binds 127.0.0.1 only. An enrolment code
 * can be exercised locally by exporting IOMR_RELAY_ENROLMENT_CODE.
 *
 * Usage: node scripts/relay-dev.mjs [port]   (default 8787)
 */
import { createServer } from "node:http";
import { serveRelayRequest, makeLocalContext } from "../api/lib/relay-http.js";

const port = Number(process.argv[2] ?? 8787);

// ONE context for the PROCESS LIFETIME: the memory store, the memory rate
// limiter and the optional local enrolment code are created ONCE here.
// (serveRelayRequest's default selectStorage builds a fresh store per
// request — correct for the stateless Upstash adapter on Vercel, but it
// would silently drop every pairing between requests for in-memory
// storage. This regression was caught by the teacher-mode e2e in CI and
// is pinned by test/relay-dev.test.ts.)
const local = makeLocalContext(process.env);

createServer(async (req, res) => {
  let rawBody = "";
  if (req.method === "POST") {
    for await (const chunk of req) rawBody += chunk;
  }
  const out = await serveRelayRequest(
    {
      method: req.method ?? "GET",
      origin: typeof req.headers.origin === "string" ? req.headers.origin : undefined,
      rawBody,
      authorization: typeof req.headers.authorization === "string" ? req.headers.authorization : undefined,
      clientKey: req.socket.remoteAddress ?? "unknown",
    },
    // dev server: memory storage, optional local enrolment code — the
    // platform flags are deliberately NOT forwarded so this server can
    // never behave like a Vercel deployment
    { selectStorage: () => local },
  );
  for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, String(v));
  res.writeHead(out.status);
  res.end(out.body === null ? "" : JSON.stringify(out.body));
}).listen(port, "127.0.0.1", () => {
  console.log(`relay dev server: http://127.0.0.1:${port}/api/relay (in-memory, local only)`);
});
