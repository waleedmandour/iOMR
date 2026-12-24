/**
 * Copy the onnxruntime-web WASM runtime into public/ort at build time so the
 * served runtime files ALWAYS match the exact onnxruntime-web version that
 * @huggingface/transformers resolves to (they cannot drift from the lockfile).
 *
 * transformers.js loads its WASM backend from /ort/ (see ocr.worker.ts) and
 * requests files like ort-wasm-simd-threaded(.asyncify|.jsep|.jspi).mjs/.wasm
 * depending on the ORT build — all variants are copied so every request path
 * resolves. Missing files previously broke model loading with a confusing
 * HTML-instead-of-JS response (the SPA rewrite served index.html).
 *
 * Usage: node scripts/copy-ort.mjs   (wired into the build and dev scripts)
 */
import { createRequire } from "node:module";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PWA_ROOT = path.resolve(HERE, "..");
const DEST = path.join(PWA_ROOT, "public", "ort");

const require = createRequire(path.join(PWA_ROOT, "package.json"));
// onnxruntime-web is a transitive dependency of @huggingface/transformers and
// is NOT hoisted under pnpm's strict node_modules. Resolve it from the
// transformers package's own require context via its MAIN ENTRY (the exports
// map does not expose ./package.json).
const transformersEntry = require.resolve("@huggingface/transformers");
const transformersDir = path.resolve(path.dirname(transformersEntry), "..");
const ortEntry = createRequire(path.join(transformersDir, "package.json")).resolve("onnxruntime-web");
const ortDist = path.dirname(ortEntry);

const RUNTIME_PATTERN = /^ort-wasm-simd-threaded(\.asyncify|\.jsep|\.jspi)?\.(mjs|wasm)$/;
const copied = [];
for (const name of readdirSync(ortDist)) {
  if (RUNTIME_PATTERN.test(name)) {
    mkdirSync(DEST, { recursive: true });
    copyFileSync(path.join(ortDist, name), path.join(DEST, name));
    copied.push(name);
  }
}

if (copied.length === 0) {
  console.error(`copy-ort: no ort-wasm-simd-threaded* runtime files found in ${ortDist}`);
  process.exit(1);
}
console.log(`copy-ort: copied ${copied.length} runtime files -> public/ort (from ${ortDist.replace(/^.*node_modules/, "node_modules")})`);
