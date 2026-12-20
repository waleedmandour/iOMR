// Spike 0.2 - run the js-aruco2 detector (the browser library the product will use)
// over the generated scenes. Node-side harness only; same code path as the PWA.
const fs = require("fs");
const path = require("path");
const jpeg = require("jpeg-js");
const AR = require("js-aruco2").AR;
require("js-aruco2/src/dictionaries/aruco_mip_36h12.js");
require("js-aruco2/src/dictionaries/aruco_7x7_1000.js");

const HERE = __dirname;
const OUT = path.join(HERE, "out");
// Optional argv: [scenesJson, resultsJson] - defaults keep the 0.2 matrix
// behaviour; camera_sim.py passes its own paths.
const scenesPath = process.argv[2] || path.join(OUT, "scenes.json");
const resultsPath = process.argv[3] || path.join(OUT, "results-aruco.json");
const scenesDir = path.dirname(scenesPath);
const scenes = JSON.parse(fs.readFileSync(scenesPath, "utf8")).scenes;

const detectors = {};
function getDetector(dict) {
  if (!detectors[dict]) detectors[dict] = new AR.Detector({ dictionaryName: dict });
  return detectors[dict];
}

const results = [];
const detectorErrors = [];
const t0 = Date.now();
for (const s of scenes) {
  const buf = fs.readFileSync(path.join(scenesDir, "scenes", s.file));
  const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  const det = getDetector(s.dict);
  const t1 = process.hrtime.bigint();
  let markers = [];
  let err = null;
  try {
    markers = det.detectImage(img.width, img.height, img.data);
  } catch (e) {
    // review C-04: a library crash must never be averaged into a "detection
    // miss" - record it and fail the run loudly so CI catches systemic breaks
    err = String((e && e.message) || e);
    detectorErrors.push({ file: s.file, dict: s.dict, error: err });
  }
  const ms = Number(process.hrtime.bigint() - t1) / 1e6;
  results.push({
    file: s.file,
    dict: s.dict,
    error: err,
    ms: Math.round(ms * 10) / 10,
    markers: markers.map((m) => ({
      id: m.id,
      center: [
        Math.round(m.corners.reduce((a, c) => a + c.x, 0) / 4 * 100) / 100,
        Math.round(m.corners.reduce((a, c) => a + c.y, 0) / 4 * 100) / 100,
      ],
    })),
  });
}
fs.writeFileSync(resultsPath, JSON.stringify(results));
if (detectorErrors.length) {
  fs.writeFileSync(path.join(scenesDir, "detector-errors.json"),
                   JSON.stringify(detectorErrors, null, 1));
  console.error(`DETECTOR ERRORS: ${detectorErrors.length} scenes crashed -> out/detector-errors.json`);
  process.exitCode = 1;
}
console.log(`detected ${results.length} scenes in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
