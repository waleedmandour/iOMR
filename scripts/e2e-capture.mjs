// Playwright e2e for capture-test-page.html (audit Stage A: page-level
// smoke test - C-01 proved a Node validator can miss a dead page).
// Loads the built page in real Chromium, feeds a simulated calibration
// photo through #photoInput, and asserts the measurement pipeline runs:
// no pageerror, 4/4 markers, both gates evaluated.
import { chromium } from "playwright";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PAGE = path.join(REPO, "eval/spikes/0.3-capture/capture-test-page.html");

const photo = path.join(os.tmpdir(), `e2e-sim-photo-${process.pid}.jpg`);
execSync(`python3 ${path.join(REPO, "scripts/make_sim_photo.py")} ${photo}`, { stdio: "inherit" });

const errors = [];
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("file://" + PAGE);
  await page.setInputFiles("#photoInput", photo);
  await page.waitForFunction(
    () => /"markersFound"/.test(document.getElementById("reportOut").textContent)
      && !/no measurement yet/.test(document.getElementById("reportOut").textContent),
    null, { timeout: 30000 });
  const report = JSON.parse(await page.textContent("#reportOut"));
  const verdict = await page.textContent("#verdict");
  console.log("verdict:", (verdict || "").replace(/\s+/g, " ").trim().slice(0, 140));
  const ph = report.photo || {};
  console.log("markersFound:", ph.markersFound, "of", ph.ofExpected,
              "| px/mm:", ph.pxPerMm, "| gates:", ph.bubbleGate, ph.handwritingGate);
  const fail = [];
  if (errors.length) fail.push(`pageerror(s): ${errors.join(" | ")}`);
  if (ph.markersFound !== 4) fail.push(`expected 4 markers, got ${ph.markersFound}`);
  if (!ph.bubbleGate || !ph.handwritingGate)
    fail.push("px/mm gates not passed at 300 dpi sim photo");
  if (fail.length) {
    console.error("E2E FAIL:", fail.join("; "));
    console.error("reportOut:", (await page.textContent("#reportOut")).slice(0, 400));
    process.exitCode = 1;
  } else console.log("E2E PASS: page ran, detector found 4/4 markers, both gates green");
} finally {
  await browser.close();
  fs.unlinkSync(photo);
}
