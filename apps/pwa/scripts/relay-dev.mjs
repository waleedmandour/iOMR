#!/usr/bin/env node
/**
 * Local relay dev server — mounts the SAME op handler as the Vercel
 * function over plain node:http. Used by `pnpm dev:relay` and by the
 * Teacher Mode e2e so the full pairing → submission → live-view flow runs
 * without any cloud dependency. Binds 127.0.0.1 only.
 *
 * Usage: node scripts/relay-dev.mjs [port]   (default 8787)
 */
import { createServer } from "node:http";
import { MemoryRelayStore } from "../api/lib/relay-store.js";
import { handleRelay } from "../api/lib/relay-core.js";

const port = Number(process.argv[2] ?? 8787);
const store = new MemoryRelayStore();
const ctx = { store, now: () => Date.now(), durable: true };

createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== "POST" || !req.url?.startsWith("/api/relay")) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not-found" }));
    return;
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  let parsed;
  try {
    parsed = JSON.parse(body || "{}");
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "bad-json" }));
    return;
  }
  try {
    const out = await handleRelay(ctx, req.headers.authorization, parsed);
    res.writeHead(out.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(out.body));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "internal", detail: String(e?.message ?? "").slice(0, 120) }));
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`relay dev server: http://127.0.0.1:${port}/api/relay (in-memory, local only)`);
});
