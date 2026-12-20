// Build capture-test-page.html: inline the js-aruco2 detector + dictionaries
// (MIT/BSD, see docs/LICENSES.md) and the calibration manifest into the
// template. The page stays fully self-contained: no external requests.
const fs = require("fs");
const path = require("path");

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
fs.writeFileSync(out, html);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(1)} KB)`);
