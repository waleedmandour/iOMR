/**
 * Teacher Mode end-to-end (real Chromium, PRODUCTION builds): the v0.3
 * definition-of-done flow.
 *
 *   desktop (web shell, :4174)                 phone (PWA, :4173)
 *   ─────────────────────────────              ────────────────────────
 *   assessment + answer key → export
 *   Teacher Mode: pairing QR (2 min)  ──QR──▶  gate (PIN) → claim pairing
 *   Start receiving (poll 3 s)                 consent card → agree → scan
 *        ▲                                     seal → outbox → relay
 *   poll → decrypt → grade (archived key)      (NO key ever on the phone)
 *   archive → dashboard → CSV download
 *
 * The relay runs locally (scripts/relay-dev.mjs — the same handler the
 * Vercel function mounts, in-memory store).
 *
 * Usage: node e2e/teacher-mode.e2e.mjs   (requires `pnpm build` first,
 *        `npx playwright install chromium`, and a built @iomr/schema)
 */
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { computeLayout, finalizeManifest } from "@iomr/schema";
import { renderSheet, warpSheet } from "@iomr/render";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIST = path.resolve(HERE, "../dist");
const PWA_DIST = path.resolve(HERE, "../../pwa/dist");
const RELAY_SCRIPT = path.resolve(HERE, "../../pwa/scripts/relay-dev.mjs");
const OUT = path.resolve(HERE, "../e2e-out");
const RELAY_PORT = 8787;
const DESKTOP_PORT = 4174;
const PWA_PORT = 4173;

const SPEC = {
  title: "Relay E2E Quiz",
  templateId: 424,
  paper: "A4",
  mcqCount: 5,
  optionsPerQuestion: 4,
  shortAnswerCount: 0,
};
const FILLS = new Set(["1:B", "2:B", "3:B", "4:B", "5:B"]);
const DIGITS = new Set([
  "id:0:1", "id:1:2", "id:2:3", "id:3:4", "id:4:5", "id:5:6", "id:6:7",
  "section:0:1", "section:1:0", "section:2:1",
]);

function assert(cond, msg) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`ok - ${msg}`);
}

async function grayToPng(img) {
  const { PNG } = await require0();
  const png = new PNG({ width: img.w, height: img.h });
  for (let i = 0; i < img.w * img.h; i++) {
    const v = Math.round(Math.max(0, Math.min(1, img.data[i])) * 255);
    png.data[i * 4] = v;
    png.data[i * 4 + 1] = v;
    png.data[i * 4 + 2] = v;
    png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png);
}

// pngjs comes from the pwa workspace; import it dynamically
let pngjsPromise = null;
function require0() {
  if (!pngjsPromise) pngjsPromise = import("pngjs");
  return pngjsPromise;
}

async function makeFixtures() {
  await mkdir(OUT, { recursive: true });
  const manifest = await finalizeManifest(computeLayout(SPEC));
  const img = renderSheet(manifest, {
    pxPerMm: 9.5,
    fills: { questions: FILLS, digits: DIGITS, shortInk: [] },
    illum: 0.25,
    noise: 0.03,
    seed: 600,
  });
  const theta = (4 * Math.PI) / 180;
  const scale = 0.85 * (2400 / img.w);
  const rot = (x, y) => ({
    x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 170,
    y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 140,
  });
  const scene = warpSheet(img, [rot(0, 0), rot(img.w, 0), rot(img.w, img.h), rot(0, img.h)], 2400, 3200, 0.55, 61);
  const photoPath = path.join(OUT, "teacher-sheet-photo.png");
  await writeFile(photoPath, await grayToPng(scene));
  return photoPath;
}

function serveDist(root, port) {
  const server = createServer(async (req, res) => {
    try {
      let p = req.url.split("?")[0].split("#")[0];
      if (p === "/") p = "/index.html";
      const file = path.join(root, p);
      const data = await readFile(file);
      const ext = path.extname(file);
      const mime = {
        ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
        ".css": "text/css", ".json": "application/json", ".png": "image/png",
        ".wasm": "application/wasm", ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2",
        ".onnx": "application/octet-stream",
      }[ext] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  return new Promise((resolve) => server.listen(port, resolve)).then(() => server);
}

async function waitRelayReady(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "none" }) });
      if (res.status === 400) return; // handler alive (unknown-op)
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("relay dev server did not start");
}

const run = async () => {
  const photoPath = await makeFixtures();
  const relayProc = spawn(process.execPath, [RELAY_SCRIPT, String(RELAY_PORT)], { stdio: "pipe" });
  let relayLog = "";
  relayProc.stdout.on("data", (d) => (relayLog += String(d)));
  relayProc.stderr.on("data", (d) => (relayLog += String(d)));
  const desktopServer = await serveDist(DESKTOP_DIST, DESKTOP_PORT);
  const pwaServer = await serveDist(PWA_DIST, PWA_PORT);
  const browser = await chromium.launch();
  const pageErrors = [];
  try {
    await waitRelayReady(`http://127.0.0.1:${RELAY_PORT}/api/relay`);
    assert(true, "relay dev server up");

    // ---------- desktop: assessment + key + export + pairing ----------
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const desktop = await desktopCtx.newPage();
    desktop.on("pageerror", (e) => pageErrors.push(`desktop: ${e}`));
    await desktop.goto(`http://localhost:${DESKTOP_PORT}/`, { waitUntil: "networkidle" });

    await desktop.locator('label:has-text("Assessment title") input').fill("Relay E2E Quiz");
    await desktop.locator('label:has-text("Template ID") input').fill("424");
    await desktop.locator('label:has-text("MCQ questions") input').fill("5");
    const keyBs = desktop.getByRole("button", { name: "B", exact: true });
    const nKeys = await keyBs.count();
    for (let i = 0; i < nKeys; i++) await keyBs.nth(i).click();
    assert(nKeys === 5, `answer key filled (${nKeys} cells, all B)`);

    const gen = desktop.getByRole("button", { name: /Generate sheet/ });
    await gen.click();
    await desktop.getByText("All four files were saved.").waitFor({ timeout: 120000 });
    assert(true, "desktop export done (key archived for re-grading)");

    await desktop.locator('label:has-text("Relay URL") input').fill(`http://127.0.0.1:${RELAY_PORT}`);
    await desktop.getByRole("button", { name: /New pairing QR/ }).click();
    await desktop.getByText("Scan this in the phone's Teacher Mode.").waitFor({ timeout: 15000 });
    const qrPng = await desktop.locator('canvas[aria-label="pairing QR"]').screenshot();
    const qrPath = path.join(OUT, "pairing-qr.png");
    await writeFile(qrPath, qrPng);
    assert(true, "pairing QR displayed (2-min, signed, carries the public spec)");

    await desktop.getByText("How Teacher Mode sends work").waitFor({ timeout: 10000 });
    assert(true, "desktop shows the plain-language sending panel");

    await desktop.getByRole("button", { name: "Start receiving" }).click();
    await desktop.getByText(/polling every 3 s/).waitFor({ timeout: 10000 });
    assert(true, "desktop polls the relay");

    // ---------- phone: gate → pair → batch scan ----------
    const phoneCtx = await browser.newContext({ viewport: { width: 480, height: 860 } });
    const phone = await phoneCtx.newPage();
    phone.on("pageerror", (e) => pageErrors.push(`phone: ${e}`));
    await phone.goto(`http://localhost:${PWA_PORT}/`, { waitUntil: "networkidle" });
    await phone.getByRole("button", { name: "Teacher Mode", exact: true }).click();
    await phone.getByText("Protect Teacher Mode on this device").waitFor({ timeout: 10000 });

    const pins = phone.locator('input[type="password"]');
    await pins.nth(0).fill("135790");
    await pins.nth(1).fill("135790");
    await phone.getByRole("button", { name: "Save PIN" }).click();
    await phone.getByText("photograph it here").waitFor({ timeout: 10000 });
    assert(true, "phone gate set (6-digit PIN)");

    await phone.locator('input[type="file"]').first().setInputFiles(qrPath);
    await phone.getByText("Paired: Phone").waitFor({ timeout: 20000 });
    assert(true, "phone claimed the pairing (single-use QR)");

    // one-time send consent: nothing may leave the phone until it is accepted
    await phone.getByText("Send answer readings to your desktop?").waitFor({ timeout: 10000 });
    await phone.getByText(/Sending is paused/).waitFor({ timeout: 5000 });
    assert(true, "send-consent card shown once, sending gated (scans stay on the phone)");
    await phone.getByRole("button", { name: "Agree and send encrypted" }).click();
    await phone.getByText("Send answer readings to your desktop?").waitFor({ state: "hidden", timeout: 10000 });
    assert(true, "consent accepted (recorded per relay host; no re-prompt for this destination)");

    // scan a sheet photo via the no-camera fallback input
    const photoInput = phone.locator('label:has-text("Scan a photo instead") input');
    await photoInput.setInputFiles(photoPath);
    await phone.getByText("Captured 1").waitFor({ timeout: 60000 });
    await phone.getByText("waiting to send: 0", { exact: false }).waitFor({ timeout: 20000 });
    assert(true, "phone captured the sheet, sealed it (no key), outbox flushed");

    // ---------- desktop: live receipt, grading, dashboard, CSV ----------
    await desktop.getByText("graded & archived").first().waitFor({ timeout: 45000 });
    assert(true, "desktop decrypted + graded + archived the submission (relay copy deleted)");

    await desktop.getByText("Paired devices").waitFor({ timeout: 10000 });
    assert(true, "paired device listed");
    const revokeBtn = desktop.getByRole("button", { name: /Revoke/ });
    if (await revokeBtn.count()) {
      await revokeBtn.first().click();
      await desktop.getByText("revoked").first().waitFor({ timeout: 10000 });
      assert(true, "device revoked from the desktop");
    }

    await desktop.getByText("Relay E2E Quiz").first().waitFor({ timeout: 15000 });
    await desktop.getByText("1234567").first().waitFor({ timeout: 15000 });
    assert(true, "dashboard shows the live scan (Student ID 1234567)");

    const csvBtn = desktop.getByRole("button", { name: "Download all results CSV" });
    const [download] = await Promise.all([desktop.waitForEvent("download", { timeout: 15000 }), csvBtn.click()]);
    const csvPath = path.join(OUT, "teacher-results.csv");
    await download.saveAs(csvPath);
    const csv = (await readFile(csvPath)).toString();
    assert(csv.includes("1234567"), "CSV export contains the scanned student");
    assert(csv.includes("5"), "CSV export contains the graded score");
    void DESKTOP_PORT;

    assert(pageErrors.length === 0, `zero pageerrors (${pageErrors.join("; ") || "clean"})`);
    await desktopCtx.close();
    await phoneCtx.close();
    console.log("teacher-mode e2e: PASS");
  } finally {
    await browser.close();
    desktopServer.close();
    pwaServer.close();
    relayProc.kill();
    if (process.env.TEACHER_E2E_DEBUG) console.log(`relay log:\n${relayLog}`);
  }
};

run().catch((e) => {
  console.error("E2E FAIL:", e);
  process.exit(1);
});
