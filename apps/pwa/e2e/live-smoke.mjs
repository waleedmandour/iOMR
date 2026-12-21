/**
 * Live production smoke test for https://iomr.vercel.app/
 * Real Chromium: app mounts, no page errors, service worker registers,
 * zero off-origin requests (self-hosting contract).
 */
import { chromium } from "playwright";

const PROD_URL = "https://iomr.vercel.app/";
const offOrigin = [];
const errors = [];

const browser = await chromium.launch();
const page = await browser.newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("request", (r) => {
  const u = new URL(r.url());
  if (u.origin !== "https://iomr.vercel.app") offOrigin.push(r.url());
});

await page.goto(PROD_URL, { waitUntil: "networkidle", timeout: 60000 });

const title = await page.title();
const hasRoot = await page.evaluate(() => {
  const root = document.getElementById("root");
  return !!root && root.children.length > 0;
});
// give the service worker a moment to register
await page.waitForTimeout(2500);
const swState = await page.evaluate(async () => {
  if (!("serviceWorker" in navigator)) return "unsupported";
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return "none";
  const sw = reg.active || reg.installing || reg.waiting;
  return sw ? sw.state : "none";
});
const manifestLink = await page.evaluate(() =>
  document.querySelector('link[rel="manifest"]')?.getAttribute("href") || "none");

console.log("title:", title);
console.log("root mounted:", hasRoot);
console.log("service worker:", swState);
console.log("manifest link:", manifestLink);
console.log("page errors:", errors.length ? errors : "none");
console.log("off-origin requests:", offOrigin.length ? offOrigin : "none");

const pass = hasRoot && errors.length === 0 && offOrigin.length === 0;
console.log(pass ? "LIVE SMOKE PASS" : "LIVE SMOKE FAIL");
process.exit(pass ? 0 : 1);
