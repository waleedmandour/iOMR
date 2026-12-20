// Self-test: js-aruco2 must detect the ids 0-3 on pages rendered by
// render_js.py (the js dictionary conventions). Prints found ids per page.
const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");
const AR = require("js-aruco2").AR;
require("js-aruco2/src/dictionaries/aruco_mip_36h12.js");
require("js-aruco2/src/dictionaries/aruco_7x7_1000.js");

const OUT = path.join(__dirname, "out");
for (const name of ["ARUCO_MIP_36h12", "ARUCO_7X7_1000"]) {
  const png = PNG.sync.read(fs.readFileSync(path.join(OUT, `selftest_${name}.png`)));
  const det = new AR.Detector({ dictionaryName: name });
  const markers = det.detectImage(png.width, png.height, png.data);
  console.log(name, "-> found ids:", markers.map(m => m.id).sort((a, b) => a - b));
}
