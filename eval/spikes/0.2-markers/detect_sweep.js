// Detect over the sweep scenes with js-aruco2 and write results JSON.
const fs = require("fs");
const path = require("path");
const jpeg = require("jpeg-js");
const AR = require("js-aruco2").AR;
require("js-aruco2/src/dictionaries/aruco_mip_36h12.js");
require("js-aruco2/src/dictionaries/aruco_7x7_1000.js");

const OUT = path.join(__dirname, "out", "sweep");
const scenes = JSON.parse(fs.readFileSync(path.join(OUT, "scenes.json"))).scenes;
const dets = {};
for (const name of ["ARUCO_MIP_36h12", "ARUCO_7X7_1000"]) {
  dets[name] = new AR.Detector({ dictionaryName: name });
}
const results = [];
for (const s of scenes) {
  const img = jpeg.decode(fs.readFileSync(path.join(OUT, s.file)), { useTArray: true, formatAsRGBA: true });
  const t1 = process.hrtime.bigint();
  const markers = dets[s.dict].detectImage(img.width, img.height, img.data);
  const ms = Number(process.hrtime.bigint() - t1) / 1e6;
  results.push({ file: s.file, dict: s.dict, ms: Math.round(ms), found: markers.map(m => m.id) });
}
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results));
console.log(`detected ${results.length} sweep scenes`);
