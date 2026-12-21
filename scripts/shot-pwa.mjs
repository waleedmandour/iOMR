/* Screenshot the built PWA in EN and AR at phone portrait size. */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";

const ROOT = "/home/z/my-project/apps/pwa/dist";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".wasm": "application/wasm", ".onnx": "application/octet-stream", ".txt": "text/plain" };

const server = createServer((req, res) => {
  let p = join(ROOT, req.url.split("?")[0]);
  if (!existsSync(p) || p.endsWith("/")) p = join(ROOT, "index.html");
  try {
    const data = readFileSync(p);
    res.writeHead(200, { "content-type": MIME[extname(p)] ?? "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404); res.end("nf");
  }
});
await new Promise((r) => server.listen(4177, r));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto("http://127.0.0.1:4177/", { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.screenshot({ path: "/tmp/render/pwa-en.png" });

// switch to Arabic
await page.getByRole("button", { name: "العربية" }).first().click();
await page.waitForTimeout(600);
await page.screenshot({ path: "/tmp/render/pwa-ar.png" });

// settings tab in Arabic
await page.getByRole("button", { name: /الإعدادات/ }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: "/tmp/render/pwa-ar-settings.png" });

await browser.close();
server.close();
console.log("screenshots done");
