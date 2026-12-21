/* Screenshot the desktop app (browser mode) for visual review. */
import { chromium } from "playwright";

const OUT = process.argv[2] || "/tmp/render/desktop";
const URL = "http://localhost:4173/";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1180, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push("console: " + m.text());
});

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}-top.png` });

// scroll through the whole page
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}-bottom.png` });

// open the sections editor: click "+ Add section"
const addBtn = page.getByRole("button", { name: "+ Add section" });
if (await addBtn.isVisible()) {
  await addBtn.click();
  await addBtn.click(); // second part
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector(".sections")?.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: `${OUT}-sections.png` });
}

console.log("page errors:", errors.length ? errors : "none");
await browser.close();
