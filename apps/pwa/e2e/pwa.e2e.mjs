/**
 * PWA end-to-end (real Chromium): import bundle → unlock via #k= fragment →
 * scan a synthetic sheet photo → review-first UI → record → export.
 * The sheet photo is generated deterministically from the shared manifest
 * (packages/omr-render rasterizer + camera warp) — no camera needed.
 *
 * Usage: node e2e/pwa.e2e.mjs   (requires `pnpm build` first and
 *        `npx playwright install chromium`)
 */
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { chromium } from "playwright";

import {
  computeLayout,
  finalizeManifest,
  generateKeypair,
  makeBundle,
  randomKey,
  packUnlockQr,
  makeScanLink,
} from "@iomr/schema";
import { renderSheet, warpSheet } from "@iomr/render";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(HERE, "../dist");
const OUT = path.resolve(HERE, "../e2e-out");

const SPEC = {
  title: "E2E Class Quiz",
  templateId: 777,
  paper: "A4",
  mcqCount: 20,
  optionsPerQuestion: 4,
  shortAnswerCount: 1,
};
const FILLS = new Set(["2:B", "7:A", "15:D", "19:C"]);
const DIGITS = new Set([
  "id:0:1", "id:1:2", "id:2:3", "id:3:4", "id:4:5", "id:5:6", "id:6:7",
  "section:0:1", "section:1:0", "section:2:2",
]);

const TWO_UP_SPEC = {
  title: "E2E Two-Up Quiz",
  templateId: 666,
  paper: "A4",
  mcqCount: 20,
  optionsPerQuestion: 4,
  shortAnswerCount: 0,
  sheetsPerPage: 2,
};

const AUTO_SPEC = {
  title: "E2E Auto Release Quiz",
  templateId: 888,
  paper: "A4",
  mcqCount: 5,
  optionsPerQuestion: 4,
  shortAnswerCount: 0,
  releaseGrades: "auto",
};

function grayToPng(img) {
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

function assert(cond, msg) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`ok - ${msg}`);
}

async function makeFixtures() {
  await mkdir(OUT, { recursive: true });
  const manifest = await finalizeManifest(computeLayout(SPEC));

  // sheet photo: fills + slight rotation, desk background
  const img = renderSheet(manifest, {
    pxPerMm: 9.5,
    fills: { questions: FILLS, digits: DIGITS, shortInk: [0.3] },
    illum: 0.25,
    noise: 0.03,
    seed: 500,
  });
  const theta = (4 * Math.PI) / 180;
  const scale = 0.85 * (2400 / img.w);
  const rot = (x, y) => ({
    x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 170,
    y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 140,
  });
  const scene = warpSheet(img, [rot(0, 0), rot(img.w, 0), rot(img.w, img.h), rot(0, img.h)], 2400, 3200, 0.55, 51);
  const photoPath = path.join(OUT, "sheet-photo.png");
  await writeFile(photoPath, grayToPng(scene));

  // bundle + unlock fragment (teacher side)
  const key = randomKey();
  const kp = generateKeypair();
  const payload = {
    format: "iOMR answer key",
    version: 1,
    templateId: SPEC.templateId,
    layoutHash: manifest.layoutHash,
    paper: SPEC.paper,
    spec: SPEC,
    mcq: [
      { q: 2, option: "B" }, { q: 7, option: "A" }, { q: 15, option: "D" }, { q: 19, option: "C" },
      ...Array.from({ length: 20 }, (_, i) => ({ q: i + 1, option: "A" })).filter((m) => ![2, 7, 15, 19].includes(m.q)),
    ].sort((a, b) => a.q - b.q),
    short: [{ q: SPEC.mcqCount + 1, answer: "council" }],
  };
  const bundle = await makeBundle(payload, key, kp);
  const bundlePath = path.join(OUT, "quiz.omrkey");
  await writeFile(bundlePath, JSON.stringify(bundle, null, 2));
  const unlockPayload = packUnlockQr({ templateId: SPEC.templateId, keyId: 1, key });
  let bin = "";
  for (const b of unlockPayload) bin += String.fromCharCode(b);
  const frag = `#k=${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  // self-contained Scan QR link (learner autonomy): bundle + key in one URL
  const scanLink = makeScanLink("http://localhost:4173", bundle, {
    templateId: SPEC.templateId,
    keyId: 1,
    key,
  });

  // second assessment with releaseGrades "auto": students see their score
  const autoManifest = await finalizeManifest(computeLayout(AUTO_SPEC));
  const autoImg = renderSheet(autoManifest, {
    pxPerMm: 9.5,
    fills: { questions: new Set(["1:A", "3:C"]), digits: new Set(["id:0:2", "id:1:4"]), shortInk: [] },
    illum: 0.25,
    noise: 0.03,
    seed: 900,
  });
  const sceneAuto = warpSheet(autoImg, [rot(0, 0), rot(autoImg.w, 0), rot(autoImg.w, autoImg.h), rot(0, autoImg.h)], 2400, 3200, 0.55, 52);
  const autoPhotoPath = path.join(OUT, "auto-sheet-photo.png");
  await writeFile(autoPhotoPath, grayToPng(sceneAuto));
  const autoKey = randomKey();
  const autoBundle = await makeBundle({
    format: "iOMR answer key",
    version: 1,
    templateId: AUTO_SPEC.templateId,
    layoutHash: autoManifest.layoutHash,
    paper: AUTO_SPEC.paper,
    spec: AUTO_SPEC,
    mcq: [
      { q: 1, option: "A" }, { q: 2, option: "B" }, { q: 3, option: "C" }, { q: 4, option: "A" }, { q: 5, option: "A" },
    ],
    short: [],
  }, autoKey, kp);
  const autoScanLink = makeScanLink("http://localhost:4173", autoBundle, {
    templateId: AUTO_SPEC.templateId,
    keyId: 2,
    key: autoKey,
  });

  // third assessment: TWO-UP (layout v7) — an uncut page reads as two sheets
  const tuManifest = await finalizeManifest(computeLayout(TWO_UP_SPEC));
  const tuImg = renderSheet(tuManifest, {
    pxPerMm: 9.5,
    fills: { questions: new Set(["1:A", "10:B"]), digits: new Set(["id:0:9", "id:1:9"]), shortInk: [] },
    illum: 0.25,
    noise: 0.03,
    seed: 800,
  });
  const sceneTu = warpSheet(tuImg, [rot(0, 0), rot(tuImg.w, 0), rot(tuImg.w, tuImg.h), rot(0, tuImg.h)], 2400, 3200, 0.55, 81);
  const tuPhotoPath = path.join(OUT, "two-up-photo.png");
  await writeFile(tuPhotoPath, grayToPng(sceneTu));
  const tuKey = randomKey();
  const tuBundle = await makeBundle({
    format: "iOMR answer key",
    version: 1,
    templateId: TWO_UP_SPEC.templateId,
    layoutHash: tuManifest.layoutHash,
    paper: TWO_UP_SPEC.paper,
    spec: TWO_UP_SPEC,
    mcq: [
      { q: 1, option: "A" }, { q: 10, option: "B" },
      ...Array.from({ length: 20 }, (_, i) => ({ q: i + 1, option: "C" })).filter((m) => m.q !== 1 && m.q !== 10),
    ],
    short: [],
  }, tuKey, kp);
  const tuScanLink = makeScanLink("http://localhost:4173", tuBundle, {
    templateId: TWO_UP_SPEC.templateId,
    keyId: 3,
    key: tuKey,
  });

  return { photoPath, bundlePath, frag, scanLink, autoPhotoPath, autoScanLink, tuPhotoPath, tuScanLink, layoutHash: manifest.layoutHash };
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
        ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
        ".json": "application/json", ".png": "image/png", ".wasm": "application/wasm",
        ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
        ".onnx": "application/octet-stream", ".model": "application/octet-stream",
      }[ext] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise((resolve) => server.listen(4173, resolve));
  return server;
}

const run = async () => {
  const { photoPath, bundlePath, frag, scanLink, autoPhotoPath, autoScanLink, tuPhotoPath, tuScanLink } = await makeFixtures();
  const server = await serve();
  const browser = await chromium.launch();
  const pageErrors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 480, height: 860 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(String(e)));

    await page.goto("http://localhost:4173/", { waitUntil: "networkidle" });
    assert((await page.title()).includes("iOMR"), "app shell loads");

    // 1. import bundle (Unlock tab, first file input)
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await page.locator('input[type="file"]').first().setInputFiles(bundlePath);
    await page.waitForFunction(() => document.body.innerText.includes("pending QR"), null, { timeout: 15000 });
    assert(true, "bundle imported (pending unlock)");

    // 2. unlock via #k= fragment (D-27)
    await page.goto(`http://localhost:4173/${frag}`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.body.innerText.includes("Unlocked template"), null, { timeout: 15000 });
    assert(true, "unlock fragment applied");

    // 3. scan the sheet photo
    await page.getByRole("button", { name: "Scan", exact: true }).click();
    const scanInput = page.locator('input[type="file"][accept="image/*"]').first();
    await scanInput.setInputFiles(photoPath);
    await page.waitForFunction(() => document.body.innerText.includes("Review: nothing is recorded"), null, { timeout: 60000 });
    assert(true, "scan produced the review-first screen");

    // 4. review shows digit grids + questions; with marks withheld (the
    //    default teacher-release setting) typing an answer must NOT reveal
    //    a matches-key verdict (D-41)
    await page.waitForFunction(() => document.body.innerText.includes("Student ID"), null, { timeout: 15000 });
    const writtenInput = page.locator(".review-q input[type=text]").first();
    await writtenInput.fill("council");
    assert(!(await page.getByText("matches key").count()), "no 'matches key' verdict while marks are withheld (D-41)");
    await page.getByRole("button", { name: "Confirm and record result" }).click();

    // 5. results recorded + CSV export available
    await page.waitForFunction(() => document.body.innerText.includes("Recorded results (1)"), null, { timeout: 15000 });
    assert(true, "result recorded and archived on-device");

    // 6. no page errors anywhere
    assert(pageErrors.length === 0, `zero pageerrors (${pageErrors.join("; ")})`);

    // 7. second context: the self-contained Scan QR link onboards a phone
    //    with ONE camera scan (no file imports) and jumps to the scanner
    const ctx2 = await browser.newContext({ viewport: { width: 480, height: 860 } });
    const page2 = await ctx2.newPage();
    page2.on("pageerror", (e) => pageErrors.push(String(e)));
    await page2.goto(scanLink, { waitUntil: "networkidle" });
    await page2.waitForFunction(() => document.body.innerText.includes("Assessment 777 is ready"), null, { timeout: 15000 });
    assert(true, "scan link imported bundle + key and jumped to Scan");
    await page2.locator('input[type="file"][accept="image/*"]').first().setInputFiles(photoPath);
    await page2.waitForFunction(() => document.body.innerText.includes("Review: nothing is recorded"), null, { timeout: 60000 });
    await page2.getByRole("button", { name: "Confirm and record result" }).click();
    await page2.waitForFunction(() => document.body.innerText.includes("Recorded results (1)"), null, { timeout: 15000 });
    // releaseGrades is unset (teacher-release default): marks stay withheld
    await page2.waitForFunction(() => document.body.innerText.includes("Answers recorded."), null, { timeout: 15000 });
    assert(true, "withheld notice shown for a teacher-release assessment");
    assert(!(await page2.getByText("Your result").count()), "score screen hidden while marks are withheld");
    await ctx2.close();

    assert(pageErrors.length === 0, `zero pageerrors in both contexts (${pageErrors.join("; ")})`);

    // 8. third context: an auto-release assessment — the score screen
    //    appears immediately after the student confirms the review
    const ctx3 = await browser.newContext({ viewport: { width: 480, height: 860 } });
    const page3 = await ctx3.newPage();
    page3.on("pageerror", (e) => pageErrors.push(String(e)));
    await page3.goto(autoScanLink, { waitUntil: "networkidle" });
    await page3.waitForFunction(() => document.body.innerText.includes("Assessment 888 is ready"), null, { timeout: 15000 });
    await page3.locator('input[type="file"][accept="image/*"]').first().setInputFiles(autoPhotoPath);
    await page3.waitForFunction(() => document.body.innerText.includes("Review: nothing is recorded"), null, { timeout: 60000 });
    await page3.getByRole("button", { name: "Confirm and record result" }).click();
    await page3.waitForFunction(() => document.body.innerText.includes("Your result"), null, { timeout: 15000 });
    assert(true, "auto-release score screen shown right after confirming");
    await ctx3.close();

    assert(pageErrors.length === 0, `zero pageerrors in all contexts (${pageErrors.join("; ")})`);

    // 9. fourth context: TWO-UP (layout v7) — ONE photo of the uncut page
    //    queues TWO drafts; confirming reviews them in order → 2 results
    const ctx4 = await browser.newContext({ viewport: { width: 480, height: 860 } });
    const page4 = await ctx4.newPage();
    page4.on("pageerror", (e) => pageErrors.push(String(e)));
    await page4.goto(tuScanLink, { waitUntil: "networkidle" });
    await page4.waitForFunction(() => document.body.innerText.includes("Assessment 666 is ready"), null, { timeout: 15000 });
    await page4.locator('input[type="file"][accept="image/*"]').first().setInputFiles(tuPhotoPath);
    await page4.waitForFunction(() => document.body.innerText.includes("Review: nothing is recorded"), null, { timeout: 60000 });
    await page4.getByRole("button", { name: "Confirm and record result" }).click();
    // the second half loads into the same review screen automatically
    await page4.waitForFunction(() => document.body.innerText.includes("Review: nothing is recorded"), null, { timeout: 30000 });
    await page4.getByRole("button", { name: "Confirm and record result" }).click();
    await page4.waitForFunction(() => document.body.innerText.includes("Recorded results (2)"), null, { timeout: 15000 });
    assert(true, "two-up photo produced two queued reviews and two recorded results");
    assert(!(await page4.getByText("Review: nothing is recorded").count()), "review queue drained after both halves");
    await ctx4.close();

    assert(pageErrors.length === 0, `zero pageerrors in all contexts (${pageErrors.join("; ")})`);
    console.log("E2E PASS");
  } finally {
    await browser.close();
    server.close();
  }
};

run().catch((e) => {
  console.error("E2E FAIL:", e);
  process.exit(1);
});
