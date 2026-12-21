import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
const DIST = path.resolve("/home/z/my-project/repo-iomr/apps/pwa/dist");
const server = createServer(async (req, res) => {
  try {
    let p = req.url.split("?")[0].split("#")[0];
    if (p === "/") p = "/index.html";
    const data = await readFile(path.join(DIST, p));
    const ext = path.extname(p);
    const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm" }[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end("nf"); }
});
await new Promise((r) => server.listen(4173, r));
const browser = await chromium.launch();
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e)));
page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE:", m.text().slice(0, 300)); });
await page.goto("http://localhost:4173/", { waitUntil: "networkidle" });
console.log("TITLE:", await page.title());
console.log("BODY:", (await page.textContent("body"))?.slice(0, 600));
await browser.close();
server.close();
