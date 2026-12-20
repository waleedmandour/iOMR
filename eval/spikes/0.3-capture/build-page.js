// Build capture-test-page.html: inline the js-aruco2 detector + dictionaries
// (MIT/BSD, see docs/LICENSES.md) and the calibration manifest into the
// template. The page stays fully self-contained: no external requests.
// Review C-01: every inline <script> body is syntax-checked with vm.Script
// before the file is written - one stray `});` previously shipped a page
// whose entire script block never ran.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const HERE = __dirname;
const NM = path.join(HERE, "..", "0.2-markers", "node_modules", "js-aruco2", "src");
const read = (p) => fs.readFileSync(p, "utf8");

const aruco = [
  read(path.join(NM, "cv.js")),
  read(path.join(NM, "aruco.js")),
  read(path.join(NM, "dictionaries", "aruco_mip_36h12.js")),
  "\nAR.DICTIONARIES['ARUCO_MIP_36h12'] = AR.DICTIONARIES['ARUCO_MIP_36h12'] || AR.DICTIONARIES['ARUCO_MIP_36h12'];\n",
].join("\n");

const manifest = fs.readFileSync(path.join(HERE, "calibration-manifest.json"), "utf8");
const tpl = fs.readFileSync(path.join(HERE, "capture-page-template.html"), "utf8");

const html = tpl
  .replace("/*__ARUCO_INLINE__*/", `window.AR = window.AR || {};\n${aruco}`)
  .replace("/*__MANIFEST_INLINE__*/", `window.__CALIB_MANIFEST__ = ${manifest};`);

const out = path.join(HERE, "capture-test-page.html");
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
scripts.forEach((code, i) => {
  try {
    new vm.Script(code, { filename: `capture-test-page.html#script${i}` });
  } catch (e) {
    console.error(`inline script ${i} FAILED to parse: ${e.message}`);
    process.exit(1);
  }
});
fs.writeFileSync(out, html);
console.log(`inline script syntax check: ${scripts.length} block(s) OK`);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(1)} KB)`);
