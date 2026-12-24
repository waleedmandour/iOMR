/**
 * OCR model load e2e (real Chromium, PRODUCTION build): the built app must
 * serve a complete onnxruntime-web runtime (public/ort, copied at build
 * time) and the self-hosted TrOCR model must actually LOAD in the browser.
 *
 * Guards the "handwriting model cannot load" regression: transformers.js
 * requests /ort/ort-wasm-simd-threaded.asyncify.mjs/.wasm, which used to be
 * missing from public/ort — and the SPA rewrite then returned index.html for
 * the missing asset, so the model never loaded. After the first successful
 * load the page is RELOADED: the cached model must now auto-load (cache
 * detection) without any user action.
 *
 * Usage: node e2e/ocr-load.e2e.mjs   (requires `pnpm build` first and
 *        `npx playwright install chromium`)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(HERE, "../dist");
const PORT = 4177;

function assert(cond, msg) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`ok - ${msg}`);
}

async function serve() {
  const server = createServer(async (req, res) => {
    try {
      let p = req.url.split("?")[0].split("#")[0];
      if (p === "/") p = "/index.html";
      const file = path.join(DIST, p);
      const data = await readFile(file);
      const ext = path.extname(file);
      const mime = {
        ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
        ".css": "text/css", ".json": "application/json", ".png": "image/png",
        ".wasm": "application/wasm", ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml", ".onnx": "application/octet-stream",
        ".model": "application/octet-stream",
      }[ext] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise((resolve) => server.listen(PORT, resolve));
  return server;
}

const run = async () => {
  const server = await serve();
  const base = `http://localhost:${PORT}`;
  const browser = await chromium.launch();
  try {
    // 1. the ORT runtime files must exist and be JavaScript/WASM — never the
    //    SPA fallback HTML (plain node fetch against the dist server)
    const res = await fetch(`${base}/ort/ort-wasm-simd-threaded.asyncify.mjs`);
    assert(res.ok, "/ort/ort-wasm-simd-threaded.asyncify.mjs exists in the production build");
    const body = await res.text();
    assert(!body.trimStart().startsWith("<!DOCTYPE"), "asyncify .mjs is JavaScript, not the index.html rewrite");
    const resWasm = await fetch(`${base}/ort/ort-wasm-simd-threaded.asyncify.wasm`);
    assert(resWasm.ok, "/ort/ort-wasm-simd-threaded.asyncify.wasm exists in the production build");
    const resGlue = await fetch(`${base}/ort/ort-wasm-simd-threaded.mjs`);
    assert(resGlue.ok, "/ort/ort-wasm-simd-threaded.mjs exists in the production build");
    const modelHead = await fetch(`${base}/models/Xenova/trocr-small-handwritten/onnx/encoder_model_quantized.onnx`);
    assert(modelHead.ok, "self-hosted encoder model is present");

    // 2. real model load through the app UI
    const ctx = await browser.newContext({ viewport: { width: 480, height: 860 } });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    await page.goto(`${base}/`, { waitUntil: "networkidle" });

    await page.getByRole("button", { name: "Settings" }).click();
    const btn = page.getByRole("button", { name: /Download model/ });
    await btn.waitFor({ timeout: 15000 });
    await btn.click();
    console.log("loading TrOCR model from the production build…");

    const readyText = /Model cached/;
    await page
      .getByRole("button", { name: readyText })
      .waitFor({ timeout: 300000 });
    assert(true, "model reported ready in the UI (production build)");
    assert(pageErrors.length === 0, `no page errors (${pageErrors.join("; ") || "clean"})`);

    // 3. reload: the cached model must auto-load (cache detection) — the
    //    app used to forget a cached model after every reload
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Settings" }).click();
    await page
      .getByRole("button", { name: readyText })
      .waitFor({ timeout: 120000 });
    assert(true, "cached model auto-loaded after reload without user action");

    await ctx.close();
    console.log("OCR model-load e2e: PASS");
  } finally {
    await browser.close();
    server.close();
  }
};

run().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
