/**
 * Desktop web-shell overflow e2e (real Chromium, PRODUCTION build): the
 * teacher window must never grow a horizontal scrollbar — before OR after
 * generating the files — at narrow (800 px) and typical (1080 px) widths.
 *
 * Guards the 1.3 regression where the raw bundle JSON dumped in the export
 * card stretched the implicit grid column until the page was 6,614 px wide.
 * The test also asserts the raw JSON is gone from the teacher's screen.
 *
 * Usage: node e2e/overflow.e2e.mjs   (requires `pnpm build` first and
 *        `npx playwright install chromium`)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(HERE, "../dist");
const PORT = 4178;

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
        ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2",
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
    const ctx = await browser.newContext({
      viewport: { width: 800, height: 900 },
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));

    const noHorizontalScroll = async (label) => {
      const { scrollW, innerW } = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      }));
      assert(scrollW <= innerW, `${label}: no horizontal page scroll (scrollWidth ${scrollW} <= viewport ${innerW})`);
    };

    await page.goto(base, { waitUntil: "networkidle" });
    await noHorizontalScroll("at 800 px before export");

    // fill the 20 default MCQ keys (export is blocked until the key is
    // complete): every key cell is a button labelled exactly with a letter
    const keyBs = page.getByRole("button", { name: "B", exact: true });
    const nKeys = await keyBs.count();
    for (let i = 0; i < nKeys; i++) await keyBs.nth(i).click();
    assert(nKeys >= 20, `answer key filled (${nKeys} key cells clicked)`);

    // generate the four files (browser mode: downloads go to the temp dir)
    const gen = page.getByRole("button", { name: /Generate sheet/ });
    await gen.waitFor({ timeout: 15000 });
    await gen.click();
    await page.getByText("All four files were saved.").waitFor({ timeout: 120000 });
    assert(true, "export completed in browser mode");

    await page.getByText("All four files were saved.").waitFor({ timeout: 5000 }).catch(() => {});
    assert(!(await page.locator("pre.report").count()), "raw bundle JSON is no longer rendered on the teacher's screen");

    await noHorizontalScroll("at 800 px after export");

    // same check at a typical laptop width
    await page.setViewportSize({ width: 1080, height: 900 });
    await noHorizontalScroll("at 1080 px after export");
    assert(pageErrors.length === 0, `no page errors (${pageErrors.join("; ") || "clean"})`);

    await ctx.close();
    console.log("desktop overflow e2e: PASS");
  } finally {
    await browser.close();
    server.close();
  }
};

run().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
