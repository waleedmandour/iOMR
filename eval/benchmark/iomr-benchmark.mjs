// Synthetic benchmark of the iOMR bubble reader — v1 vs v2 on the SAME
// images, plus the realism extensions from the rc.2 accuracy plan (§5):
// pencil/paper grain, paper tint, glare, page curl, JPEG compression and
// combined conditions; per-sheet bootstrap 95% CIs; per-bubble v2
// measurement dump for threshold studies.
//
// Usage (from anywhere):
//   node --experimental-strip-types iomr-benchmark.mjs <repo, built> [sheetsPerCondition] [seed] [onlyFactors]
// e.g.
//   node --experimental-strip-types eval/benchmark/iomr-benchmark.mjs . 20 2026
//   node --experimental-strip-types eval/benchmark/iomr-benchmark.mjs . 5 2026 ink,ghost   (subset, quick)
//
// v1 = rc.1 reader (threshold on the 0.6×paper ink fraction). v2 = continuous
// darkness + per-sheet empty baseline + reference mark (grader-v2.ts).
// Both are graded on identical renders, so every table row is a paired
// comparison. Seeds are fixed and committed with the outputs.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import jpeg from "jpeg-js";
const repo = resolve(process.argv[2]);
const N = Number(process.argv[3] ?? 20);
const SEED = Number(process.argv[4] ?? 2026);
const ONLY = (process.argv[5] ?? "").split(",").filter(Boolean);
const at = (p) => import(resolve(repo, p));
const { computeLayout, finalizeManifest } = await at("packages/omr-schema/dist/index.js");
const { renderSheet, warpSheet, grayToRgba } = await at("packages/omr-render/dist/index.js");
const { detectSheetGroups, toGray, gradeSheet, gradeSheetV2Detailed, assessCaptureQuality } = await at("apps/pwa/src/lib/pipeline.ts");

const PXMM = 9.5;
const manifest = await finalizeManifest(computeLayout({ title: "Benchmark", templateId: 21, paper: "A4", mcqCount: 40, optionsPerQuestion: 4, shortAnswerCount: 0 }));
const blank = renderSheet(manifest, { pxPerMm: PXMM, seed: 1 });
const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const LETTERS = ["A", "B", "C", "D"];
const BASE = { ink: 0.25, cover: 0.85, ghost: null, blur: 0, shadow: 0, frameW: 2400, rot: 3, tilt: 0.01, noise: 0.02, grain: 0, tint: 1, glare: 0, curl: 0, jpegQ: 0 };

// paint a graphite mark: level = reflectance relative to paper
function paint(img, b, level, cover, rnd) {
  const s = PXMM / 1000, r = b.r * s * cover;
  const cx = b.cx * s + (rnd() - 0.5) * 0.15 * b.r * s, cy = b.cy * s + (rnd() - 0.5) * 0.15 * b.r * s;
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const i = y * img.w + x;
        img.data[i] = Math.min(img.data[i], Math.max(0, level + (rnd() - 0.5) * 0.16));
      }
}
function boxBlur(img, radius) {
  if (!radius) return img;
  const { w, h } = img; let src = img.data;
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) s += src[Math.min(h - 1, Math.max(0, y + k * dy)) * w + Math.min(w - 1, Math.max(0, x + k * dx))];
      out[y * w + x] = s / (2 * radius + 1);
    }
    src = out;
  }
  return { w, h, data: src };
}

/** smooth paper-grain texture: coarse random grid, bilinear-interpolated */
function grainField(w, h, amp, seed) {
  const r = rng(seed);
  const gw = Math.ceil(w / 48) + 2, gh = Math.ceil(h / 48) + 2;
  const g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = 1 + (r() * 2 - 1) * amp;
  const at = (x, y) => {
    const fx = x / 48, fy = y / 48;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const a = g[y0 * gw + x0], b = g[y0 * gw + x0 + 1], c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x0 + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
  return at;
}

function trial(c, seed) {
  const rnd = rng(seed);
  const img = { w: blank.w, h: blank.h, data: Float32Array.from(blank.data) };
  const truthQ = new Map(), truthD = new Map();
  for (const b of manifest.bubbles) {
    if (b.kind === "question") { if (!truthQ.has(b.q)) truthQ.set(b.q, rnd() < 0.1 ? null : LETTERS[Math.floor(rnd() * 4)]); }
    else { const k = `${b.grid}:${b.col}`; if (!truthD.has(k)) truthD.set(k, Math.floor(rnd() * 10)); }
  }
  // erasure: ghost on a different option of roughly 25% of questions
  const ghost = new Map();
  if (c.ghost !== null) for (const [q, t] of truthQ) if (rnd() < 0.25) ghost.set(q, LETTERS.filter((l) => l !== t)[Math.floor(rnd() * (t ? 3 : 4))]);
  for (const b of manifest.bubbles) {
    if (b.kind === "question") {
      if (truthQ.get(b.q) === b.option) paint(img, b, c.ink, c.cover, rnd);
      else if (ghost.get(b.q) === b.option) paint(img, b, c.ghost, c.cover, rnd);
    } else if (truthD.get(`${b.grid}:${b.col}`) === b.value) paint(img, b, c.ink, c.cover, rnd);
  }
  // camera
  const outW = c.frameW, outH = Math.round(outW * 4 / 3);
  const scale = 0.85 * outW / img.w, th = (rnd() * 2 - 1) * c.rot * Math.PI / 180;
  const corners = [[0, 0], [img.w, 0], [img.w, img.h], [0, img.h]].map(([x, y]) => {
    const dx = (x - img.w / 2) * scale, dy = (y - img.h / 2) * scale;
    return { x: outW / 2 + dx * Math.cos(th) - dy * Math.sin(th) + (rnd() * 2 - 1) * c.tilt * outW,
             y: outH / 2 + dx * Math.sin(th) + dy * Math.cos(th) + (rnd() * 2 - 1) * c.tilt * outW };
  });
  // pre-smooth before nearest-neighbour downsampling so low resolution does not just alias
  const pre = scale < 0.6 ? boxBlur(img, 1) : img;
  let scene = warpSheet(pre, corners, outW, outH, 0.55, seed);
  // page curl: smooth radial cushion displacement in SOURCE page space —
  // zero at the corner markers (so the fitted homography is unchanged) and
  // maximal mid-page, which shifts interior bubbles off their windows
  const curlPx = c.curl * PXMM; // c.curl in mm of mid-page displacement
  if (curlPx > 0) {
    const src = scene;
    const out = new Float32Array(src.w * src.h);
    // inverse of the same corner homography warpSheet used, approximated by
    // relative coordinates (the deformation is applied in source space)
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      const nx = x / src.w - 0.5, ny = y / src.h - 0.5;
      const bump = curlPx * Math.cos(Math.PI * nx) * Math.cos(Math.PI * ny);
      const sx = Math.round(x - nx * bump * 2);
      const sy = Math.round(y - ny * bump * 2);
      out[y * src.w + x] = src.data[Math.min(src.h - 1, Math.max(0, sy)) * src.w + Math.min(src.w - 1, Math.max(0, sx))];
    }
    scene = { w: src.w, h: src.h, data: out };
  }
  scene = boxBlur(scene, c.blur);
  // grain field (paper texture, own stream so shared parts stay seed-compatible)
  const grainAt = c.grain > 0 ? grainField(outW, outH, c.grain, seed * 7 + 13) : null;
  const d = scene.data;
  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    const i = y * outW + x;
    // soft-edged diagonal shadow plus sensor noise
    const t = Math.min(1, Math.max(0, ((x / outW + y / outH) / 2 - 0.45) / 0.1));
    const u = Math.max(1e-9, rnd());
    const n = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()) * c.noise;
    let v = d[i] * (1 - c.shadow * t) + n;
    if (grainAt) v *= grainAt(x, y);
    v *= c.tint;
    d[i] = Math.min(1, Math.max(0, v));
  }
  // glare: saturating specular blobs (needs paper < 1 to be visible, so a
  // glare condition implies a 0.9 paper tint like a real photo)
  if (c.glare > 0) {
    if (c.tint === 1) for (let i = 0; i < d.length; i++) d[i] *= 0.9;
    for (let k = 0; k < 2; k++) {
      const gx = (0.2 + rnd() * 0.6) * outW, gy = (0.2 + rnd() * 0.6) * outH;
      const sigma = 0.10 * outW;
      const x0 = Math.max(0, Math.floor(gx - 3 * sigma)), x1 = Math.min(outW - 1, Math.ceil(gx + 3 * sigma));
      const y0 = Math.max(0, Math.floor(gy - 3 * sigma)), y1 = Math.min(outH - 1, Math.ceil(gy + 3 * sigma));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * outW + x;
        const dd = (x - gx) ** 2 + (y - gy) ** 2;
        const g = c.glare * Math.exp(-dd / (2 * sigma * sigma));
        d[i] = Math.min(1, d[i] + g);
      }
    }
  }
  let rgba = grayToRgba(scene);
  if (c.jpegQ > 0) {
    const encoded = jpeg.encode({ data: rgba, width: outW, height: outH }, c.jpegQ);
    const decoded = jpeg.decode(encoded.data, { useTArray: true, formatAsRGBA: true });
    rgba = new Uint8ClampedArray(decoded.data);
  }
  const det = detectSheetGroups(rgba, outW, outH, manifest);
  if (!det.ok) return null;
  const g = det.found.groups[0];
  const gray = toGray(rgba, outW, outH);
  const v1 = gradeSheet(manifest, gray, g.H, undefined, "v1");
  const v2d = gradeSheetV2Detailed(manifest, gray, g.H, undefined);
  const quality = assessCaptureQuality(gray, g.H, [0, 0, manifest.page.w / 1000, manifest.page.h / 1000], g.pxPerMm);
  return { truthQ, truthD, pxPerMm: g.pxPerMm, v1, v2: v2d, quality };
}

function countSheet(r, truthQ, truthD) {
  const groups = { marked: { n: 0, correct: 0, review: 0, silent: 0 }, blank: { n: 0, correct: 0, review: 0, silent: 0 }, digit: { n: 0, correct: 0, review: 0, silent: 0 } };
  for (const q of r.questions) {
    const want = truthQ.get(q.q), k = want ? groups.marked : groups.blank; k.n++;
    if (q.zone === "REVIEW") k.review++;
    else if (want ? q.markedOptions.join() === want : q.markedOptions.length === 0) k.correct++;
    else k.silent++;
  }
  for (const [grid, list] of [["id", r.idDigits], ["section", r.sectionDigits]])
    for (const x of list) {
      groups.digit.n++;
      if (x.uncertain) groups.digit.review++;
      else if (x.digit === truthD.get(`${grid}:${x.col}`)) groups.digit.correct++;
      else groups.digit.silent++;
    }
  return groups;
}

function bootstrapCi(sheets, key, B = 2000) {
  // sheets: per-sheet {n, correct, review, silent}; returns 95% CI of the silent rate
  const valid = sheets.filter((s) => s.n > 0);
  if (valid.length === 0) return null;
  const rates = [];
  const r = rng(SEED * 31 + 7);
  for (let b = 0; b < B; b++) {
    let silent = 0, n = 0;
    for (let i = 0; i < valid.length; i++) {
      const s = valid[Math.floor(r() * valid.length)];
      silent += s.silent; n += s.n;
    }
    rates.push(silent / n);
  }
  rates.sort((a, b2) => a - b2);
  return [+rates[Math.floor(B * 0.025)].toFixed(4), +rates[Math.floor(B * 0.975)].toFixed(4)];
}

function run(factor, value, overrides = {}) {
  const c = { ...BASE, ...overrides };
  const readers = ["v1", "v2"];
  const out = { factor, value, sheets: N, detected: 0, pxPerMm: 0, readers: {} };
  for (const rd of readers) {
    out.readers[rd] = {
      marked: { n: 0, correct: 0, review: 0, silent: 0, perSheet: [] },
      blank: { n: 0, correct: 0, review: 0, silent: 0, perSheet: [] },
      digit: { n: 0, correct: 0, review: 0, silent: 0, perSheet: [] },
    };
  }
  const qualityAgg = { sharpness: 0, glareFrac: 0 };
  for (let s = 0; s < N; s++) {
    const r = trial(c, SEED + s);
    if (!r) continue;
    out.detected++; out.pxPerMm += r.pxPerMm;
    qualityAgg.sharpness += r.quality.sharpness;
    qualityAgg.glareFrac += r.quality.glareFrac;
    for (const rd of readers) {
      const graded = rd === "v1" ? r.v1 : r.v2;
      const g = countSheet(graded, r.truthQ, r.truthD);
      const dst = out.readers[rd];
      for (const k of ["marked", "blank", "digit"]) {
        for (const f of ["n", "correct", "review", "silent"]) dst[k][f] += g[k][f];
        dst[k].perSheet.push(g[k]);
      }
    }
  }
  out.pxPerMm = out.detected ? +(out.pxPerMm / out.detected).toFixed(2) : null;
  out.quality = out.detected
    ? { sharpness: +(qualityAgg.sharpness / out.detected).toFixed(4), glareFrac: +(qualityAgg.glareFrac / out.detected).toFixed(4) }
    : null;
  for (const rd of readers) {
    for (const k of ["marked", "blank", "digit"]) {
      const g = out.readers[rd][k];
      g.silentCi = bootstrapCi(g.perSheet, "silent");
      delete g.perSheet;
    }
  }
  return out;
}

const PLAN = {
  base: [0],
  ink: [0.1, 0.25, 0.4, 0.5, 0.55, 0.6, 0.65, 0.75, 0.85],
  cover: [0.85, 0.7, 0.6, 0.5, 0.4, 0.3],
  ghost: [0.4, 0.55, 0.65, 0.75, 0.85],
  blur: [2, 4, 6],
  shadow: [0.2, 0.4, 0.6],
  frameW: [2000, 1600, 1200, 900],
  tilt: [0.03, 0.06],
  grain: [0.05, 0.12],
  tint: [0.85, 0.7],
  glare: [0.5, 0.9],
  curl: [1, 2],
  jpegQ: [60, 30],
};
const COMBOS = [
  ["ink0.5+cover0.6", { ink: 0.5, cover: 0.6 }],
  ["blur4+shadow0.4", { blur: 4, shadow: 0.4 }],
  ["frameW1200+shadow0.4", { frameW: 1200, shadow: 0.4 }],
  ["grain0.12+blur4", { grain: 0.12, blur: 4 }],
  ["glare0.9+blur4", { glare: 0.9, blur: 4 }],
  ["curl2+frameW1600", { curl: 2, frameW: 1600 }],
  ["ghost0.55+blur4", { ghost: 0.55, blur: 4 }],
  ["tint0.7+frameW900", { tint: 0.7, frameW: 900 }],
];

const rows = [];
for (const [f, vals] of Object.entries(PLAN)) {
  if (ONLY.length && !ONLY.includes(f)) continue;
  for (const v of vals) {
    const r = run(f, v, f === "base" ? {} : { [f]: v });
    rows.push(r);
    const p = (rd, k) => {
      const g = r.readers[rd][k];
      return g.n ? `${(100 * g.correct / g.n).toFixed(1)}/${(100 * g.review / g.n).toFixed(1)}/${(100 * g.silent / g.n).toFixed(1)}` : "-";
    };
    console.log(`${f}=${v} det ${r.detected}/${N} pxmm ${r.pxPerMm} q(${r.quality?.sharpness}/${r.quality?.glareFrac})`);
    console.log(`  v1 | marked ${p("v1", "marked")} | blank ${p("v1", "blank")} | digit ${p("v1", "digit")}`);
    console.log(`  v2 | marked ${p("v2", "marked")} | blank ${p("v2", "blank")} | digit ${p("v2", "digit")}`);
  }
}
if (ONLY.length === 0 || ONLY.includes("combo")) {
  for (const [name, ov] of COMBOS) {
    const r = run("combo", name, ov);
    rows.push(r);
    const p = (rd, k) => {
      const g = r.readers[rd][k];
      return g.n ? `${(100 * g.correct / g.n).toFixed(1)}/${(100 * g.review / g.n).toFixed(1)}/${(100 * g.silent / g.n).toFixed(1)}` : "-";
    };
    console.log(`combo=${name} det ${r.detected}/${N} pxmm ${r.pxPerMm} q(${r.quality?.sharpness}/${r.quality?.glareFrac})`);
    console.log(`  v1 | marked ${p("v1", "marked")} | blank ${p("v1", "blank")} | digit ${p("v1", "digit")}`);
    console.log(`  v2 | marked ${p("v2", "marked")} | blank ${p("v2", "blank")} | digit ${p("v2", "digit")}`);
  }
}

// per-bubble v2 measurement dump for threshold studies (plan §6): one sheet
// of the ink sweep and the ghost sweep, with the sheet's baseline + refMark
const dump = [];
if (ONLY.length === 0 || ONLY.includes("ink") || ONLY.includes("ghost")) {
  for (const [factor, value] of [["ink", 0.65], ["ink", 0.85], ["ghost", 0.55], ["ghost", 0.65], ["ink", 0.25]]) {
    if (ONLY.length && !ONLY.includes(factor)) continue;
    const r = trial({ ...BASE, [factor]: value }, SEED);
    if (!r) continue;
    const measurements = r.v2.measurements.map((m, i) => ({
      bubble: i,
      fill: +m.fill.toFixed(3),
      meanDark: +m.meanDark.toFixed(4),
      darkPeak: +m.darkPeak.toFixed(4),
      regionFrac: +m.regionFrac.toFixed(3),
      regionDark: +m.regionDark.toFixed(3),
    }));
    dump.push({ factor, value, sheet: SEED, baseline: r.v2.baseline, refMark: r.v2.refMark, measurements });
  }
}

writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify({ sheetsPerCondition: N, seed: SEED, base: BASE, rows }, null, 1));
if (dump.length) writeFileSync(new URL("./measurements-v2.json", import.meta.url), JSON.stringify(dump));

// CSV in the owner's column format + reader column + silent-rate CI
let csv = "factor,value,sheets,detected,px_per_mm,reader,group,n,correct,flagged_for_review,silent_error,silent_ci95\n";
for (const r of rows) {
  for (const rd of ["v1", "v2"]) {
    for (const [g, key] of [["marked", "marked"], ["blank", "blank"], ["digit", "digit"]]) {
      const s = r.readers[rd][key];
      csv += [r.factor, r.value, r.sheets, r.detected, r.pxPerMm, rd, g, s.n, s.correct, s.review, s.silent, s.silentCi ? s.silentCi.join("-") : ""].join(",") + "\n";
    }
  }
}
writeFileSync(new URL("./results.csv", import.meta.url), csv);
console.log(`\nwrote results.json, results.csv${dump.length ? ", measurements-v2.json" : ""}`);
