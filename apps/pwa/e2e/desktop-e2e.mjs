/* Desktop E2E: exercise the full export path in browser mode.
   1. Seeded full key → export → expect success banner + PDF downloads (font fix proof).
   2. Sections over the 40-question limit → expect amber warning + disabled export.
*/
import { chromium } from "playwright";

const URL = "http://localhost:4173/";
const OUT = process.argv[2] || "/tmp/render/desktop";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1180, height: 1600 } });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push("console: " + m.text());
});

// --- scenario 1: full key, no sections → export succeeds ---------------------
const draft = {
  spec: { title: "Font Fix Quiz", templateId: 101, paper: "A4", mcqCount: 5, optionsPerQuestion: 4, shortAnswerCount: 1 },
  mcqKeys: { 1: "A", 2: "B", 3: "C", 4: "D", 5: "B" },
  shortKeys: { 6: "council" },
};
await page.goto(URL, { waitUntil: "networkidle" });
await page.evaluate((d) => localStorage.setItem("iomr.teacher.draft", JSON.stringify(d)), draft);
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(500);

const exportBtn = page.getByRole("button", { name: /Generate sheet PDF/ });
await page.evaluate(() => window.scrollTo(0, 600));
await exportBtn.scrollIntoViewIfNeeded();
await exportBtn.click();

const downloadPromise = page.waitForEvent("download", { timeout: 20000 });
const banner = page.locator(".banner.ok");
try {
  const dl = await downloadPromise;
  const path = await dl.path();
  const fs = await import("node:fs");
  const size = fs.statSync(path).size;
  console.log(`download OK: ${dl.suggestedFilename()} (${size} bytes)`);
} catch (e) {
  console.log("DOWNLOAD FAILED:", e.message.split("\n")[0]);
}
await page.waitForTimeout(800);
console.log("ok banner visible:", await banner.first().isVisible().catch(() => false));
console.log("error banner text:", (await page.locator(".banner.error").first().textContent().catch(() => "none")) ?? "none");
await page.evaluate(() => window.scrollTo(0, 400));
await page.screenshot({ path: `${OUT}-export.png`, fullPage: false });

// --- scenario 2: sections over the design limit ------------------------------
const over = {
  spec: {
    title: "Over Limit", templateId: 7, paper: "A4", mcqCount: 20, optionsPerQuestion: 4, shortAnswerCount: 0,
    sections: [
      { id: "reading", title: "Reading", mcqCount: 20 },
      { id: "listening", title: "Listening", mcqCount: 15 },
      { id: "vocab", title: "Vocabulary", mcqCount: 10 },
    ],
  },
  mcqKeys: {}, shortKeys: {},
};
await page.evaluate((d) => localStorage.setItem("iomr.teacher.draft", JSON.stringify(d)), over);
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(400);
await page.evaluate(() => window.scrollTo(0, 300));
await page.waitForTimeout(200);
const warn = await page.locator(".banner.warn").first().textContent().catch(() => "none");
console.log("over-limit warn:", warn?.trim().slice(0, 130));
const btnDisabled = await page.getByRole("button", { name: /Generate sheet PDF/ }).isDisabled();
console.log("export button disabled:", btnDisabled);
console.log("mcq field value:", await page.locator('input[type="number"]').nth(1).inputValue().catch(() => "?"));
await page.screenshot({ path: `${OUT}-overlimit.png` });

// --- scenario 3: sections that break the layout → professional warning ------
const overflow = {
  spec: {
    title: "Overflow", templateId: 7, paper: "A4", mcqCount: 20, optionsPerQuestion: 4, shortAnswerCount: 0,
    sections: [
      { id: "a", title: "Part One", mcqCount: 5 },
      { id: "b", title: "Part Two", mcqCount: 5 },
      { id: "c", title: "Part Three", mcqCount: 5 },
      { id: "d", title: "Part Four", mcqCount: 5 },
    ],
  },
  mcqKeys: {}, shortKeys: {},
};
await page.evaluate((d) => localStorage.setItem("iomr.teacher.draft", JSON.stringify(d)), overflow);
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(400);
await page.evaluate(() => window.scrollTo(0, 320));
await page.waitForTimeout(200);
const overflowWarn = await page.locator(".banner.warn").first().textContent().catch(() => "none");
console.log("overflow warn:", overflowWarn?.trim().slice(0, 140));
await page.screenshot({ path: `${OUT}-overflow.png` });

console.log("page errors:", errors.length ? errors : "none");
await browser.close();
