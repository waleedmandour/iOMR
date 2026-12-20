// Spike 0.3 - end-to-end validation of the capture page logic (Node harness).
// Simulates a phone photo of the calibration sheet (render -> warp -> blur ->
// noise -> JPEG), then runs the SAME steps as capture-test-page.html:
// downscale short edge 1200 (search copy) -> js-aruco2 detect -> px/mm from marker spacing
// -> gates. Verifies the printed sheet + page math agree.
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const jpeg = require("jpeg-js");
const AR = require("js-aruco2").AR;
require("js-aruco2/src/dictionaries/aruco_mip_36h12.js");

const HERE = __dirname;
const MANIFEST = JSON.parse(fs.readFileSync(path.join(HERE, "calibration-manifest.json"), "utf8"));

// 1. simulate the photo: rasterise the calibration PDF at ~12MP equivalent
const dpi = 406; // 210mm * 406dpi / 25.4 = 3358 px wide (~12MP over full A4)
execSync(`pdftoppm -r ${dpi} -png ${path.join(HERE, "calibration-sheet.pdf")} ${path.join(HERE, "out-photo")}`);
const pngPath = fs.readdirSync(HERE).find(f => f.startsWith("out-photo") && f.endsWith(".png"));
// decode PNG via a tiny IPC to python (avoid pulling a PNG lib here)
const raw = execSync(`python3 - <<'EOF'
import cv2, numpy as np, json
img = cv2.imread("${path.join(HERE, pngPath)}")
h, w = img.shape[:2]
rng = np.random.default_rng(7)
f = 0.035
src = np.float32([[0,0],[w,0],[w,h],[0,h]])
# corners move INWARD only (keeps fiducials inside the frame, like a real scan)
dst = np.float32([[w*f*rng.uniform(0.3,1), h*f*rng.uniform(0.3,1)],
                  [w*(1-f*rng.uniform(0.3,1)), h*f*rng.uniform(0.3,1)],
                  [w*(1-f*rng.uniform(0.3,1)), h*(1-f*rng.uniform(0.3,1))],
                  [w*f*rng.uniform(0.3,1), h*(1-f*rng.uniform(0.3,1))]])
H = cv2.getPerspectiveTransform(src, dst)
img = cv2.warpPerspective(img, H, (w,h), borderValue=(255,255,255))
img = cv2.GaussianBlur(img, (5,5), 1.2)
img = np.clip(img.astype(np.float32) + rng.normal(0, 8, img.shape), 0, 255).astype(np.uint8)
xs = np.linspace(0, 1, w, dtype=np.float32); ys = np.linspace(0, 1, h, dtype=np.float32)
g = 0.8 + 0.15*xs[None,:] - 0.1*ys[:,None]
img = np.clip(img.astype(np.float32)*g[...,None], 0, 255).astype(np.uint8)
cv2.imwrite("${path.join(HERE, "out-photo-sim.jpg")}", img, [cv2.IMWRITE_JPEG_QUALITY, 88])
print(json.dumps({"w": w, "h": h}))
EOF
`, { cwd: HERE });
const dims = JSON.parse(raw.toString().trim());

// 2. run the page's exact pipeline
const buf = fs.readFileSync(path.join(HERE, "out-photo-sim.jpg"));
const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
const scale = Math.min(1, 1200 / Math.min(img.width, img.height)); // short edge 1200
const dw = Math.round(img.width * scale), dh = Math.round(img.height * scale);
// downscale via canvas-equivalent: nearest in JS is fine for the harness
const small = Buffer.alloc(dw * dh * 4);
for (let y = 0; y < dh; y++) {
  const sy = Math.min(img.height - 1, Math.round(y / scale));
  for (let x = 0; x < dw; x++) {
    const sx = Math.min(img.width - 1, Math.round(x / scale));
    const si = (sy * img.width + sx) * 4, di = (y * dw + x) * 4;
    small[di] = img.data[si]; small[di+1] = img.data[si+1];
    small[di+2] = img.data[si+2]; small[di+3] = 255;
  }
}
const det = new AR.Detector({ dictionaryName: MANIFEST.dictionary });
const markers = det.detectImage(dw, dh, small);
// per expected id, keep the candidate CLOSEST to its expected corner
const byId = new Map();
const pxmmExp = dw / MANIFEST.pageMm[0];
for (const m of markers) {
  const idx = MANIFEST.cornerIds.indexOf(m.id);
  if (idx < 0) continue;
  const c = [m.corners.reduce((a,p)=>a+p.x,0)/4, m.corners.reduce((a,p)=>a+p.y,0)/4];
  const d = Math.hypot(c[0] - MANIFEST.markerCentersMm[idx][0]*pxmmExp,
                       c[1] - MANIFEST.markerCentersMm[idx][1]*pxmmExp);
  const prev = byId.get(m.id);
  if (!prev || d < prev.d) byId.set(m.id, { corners: m.corners, center: c, d });
}
const found = MANIFEST.cornerIds.filter(id => byId.has(id));
console.log(`photo ${img.width}x${img.height}px (${dims.w}x${dims.h}) -> detect ${dw}x${dh}`);
console.log("markers found:", markers.map(m => m.id), "of expected", MANIFEST.cornerIds);
if (found.length === 4) {
  const centres = MANIFEST.cornerIds.map(id => byId.get(id).center);
  const mm = MANIFEST.markerCentersMm;
  let num = 0, den = 0;
  for (let i = 0; i < 4; i++) for (let j = i+1; j < 4; j++) {
    const dmm = Math.hypot(mm[i][0]-mm[j][0], mm[i][1]-mm[j][1]);
    const dpx = Math.hypot(centres[i][0]-centres[j][0], centres[i][1]-centres[j][1]);
    num += dpx*dmm; den += dmm*dmm;
  }
  const pxmmSearch = num/den;
  const pxmm = pxmmSearch / scale;
  const truePxmm = dims.w / 210;
  console.log(`px/mm search-copy ${pxmmSearch.toFixed(2)} -> full-photo ${pxmm.toFixed(2)} (true ${truePxmm.toFixed(2)}, err ${(100*Math.abs(pxmm-truePxmm)/truePxmm).toFixed(2)}%)`);
  console.log(`bubble gate (>=8): ${pxmm>=8} | handwriting gate (>=11.8): ${pxmm>=11.8}`);
} else {
  console.log("FAILED to find 4 markers in the simulated photo");
  process.exit(1);
}
