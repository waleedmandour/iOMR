// Synthetic benchmark of the iOMR bubble reader. Usage (from anywhere):
//   node --experimental-strip-types iomr-pilot-benchmark.mjs <repo, built at tag desktop-v0.3.0-rc.1> [sheetsPerCondition] [seed]
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
const repo = resolve(process.argv[2]);
const N = Number(process.argv[3] ?? 20);
const SEED = Number(process.argv[4] ?? 2026);
const at = (p) => import(resolve(repo, p));
const { computeLayout, finalizeManifest } = await at("packages/omr-schema/dist/index.js");
const { renderSheet, warpSheet, grayToRgba } = await at("packages/omr-render/dist/index.js");
const { detectSheetGroups, toGray, gradeSheet } = await at("apps/pwa/src/lib/pipeline.ts");

const PXMM = 9.5;
const manifest = await finalizeManifest(computeLayout({ title: "Benchmark", templateId: 21, paper: "A4", mcqCount: 40, optionsPerQuestion: 4, shortAnswerCount: 0 }));
const blank = renderSheet(manifest, { pxPerMm: PXMM, seed: 1 });
const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const LETTERS = ["A", "B", "C", "D"];
const BASE = { ink: 0.25, cover: 0.85, ghost: null, blur: 0, shadow: 0, frameW: 2400, rot: 3, tilt: 0.01, noise: 0.02 };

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
  scene = boxBlur(scene, c.blur);
  const d = scene.data;
  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    const i = y * outW + x;
    // soft-edged diagonal shadow plus sensor noise
    const t = Math.min(1, Math.max(0, ((x / outW + y / outH) / 2 - 0.45) / 0.1));
    const u = Math.max(1e-9, rnd());
    const n = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()) * c.noise;
    d[i] = Math.min(1, Math.max(0, d[i] * (1 - c.shadow * t) + n));
  }
  const rgba = grayToRgba(scene);
  const det = detectSheetGroups(rgba, outW, outH, manifest);
  if (!det.ok) return null;
  const g = det.found.groups[0];
  const graded = gradeSheet(manifest, toGray(rgba, outW, outH), g.H);
  return { graded, truthQ, truthD, pxPerMm: g.pxPerMm };
}

function run(factor, value) {
  const c = { ...BASE, [factor]: value };
  const t = { factor, value, sheets: N, detected: 0, pxPerMm: 0,
    marked: { n: 0, correct: 0, review: 0, silent: 0 }, blank: { n: 0, correct: 0, review: 0, silent: 0 },
    digit: { n: 0, correct: 0, review: 0, silent: 0 } };
  for (let s = 0; s < N; s++) {
    const r = trial(c, SEED + s);
    if (!r) continue;
    t.detected++; t.pxPerMm += r.pxPerMm;
    for (const q of r.graded.questions) {
      const want = r.truthQ.get(q.q), k = want ? t.marked : t.blank; k.n++;
      if (q.zone === "REVIEW") k.review++;
      else if (want ? q.markedOptions.join() === want : q.markedOptions.length === 0) k.correct++;
      else k.silent++;
    }
    for (const [grid, list] of [["id", r.graded.idDigits], ["section", r.graded.sectionDigits]])
      for (const x of list) {
        t.digit.n++;
        if (x.uncertain) t.digit.review++;
        else if (x.digit === r.truthD.get(`${grid}:${x.col}`)) t.digit.correct++;
        else t.digit.silent++;
      }
  }
  t.pxPerMm = t.detected ? +(t.pxPerMm / t.detected).toFixed(2) : null;
  return t;
}

const PLAN = {
  ink: [0.1, 0.25, 0.4, 0.5, 0.55, 0.6, 0.65, 0.75],
  cover: [0.85, 0.7, 0.6, 0.5, 0.4, 0.3],
  ghost: [0.4, 0.55, 0.65, 0.75, 0.85],
  blur: [2, 4, 6],
  shadow: [0.2, 0.4, 0.6],
  frameW: [2000, 1600, 1200, 900],
  tilt: [0.03, 0.06],
};
const rows = [];
for (const [f, vals] of Object.entries(PLAN)) for (const v of vals) {
  const r = run(f, v); rows.push(r);
  const p = (k) => k.n ? `${(100 * k.correct / k.n).toFixed(1)}/${(100 * k.review / k.n).toFixed(1)}/${(100 * k.silent / k.n).toFixed(1)}` : "-";
  console.log(`${f}=${v} det ${r.detected}/${N} pxmm ${r.pxPerMm} | marked ${p(r.marked)} | blank ${p(r.blank)} | digit ${p(r.digit)}`);
}
writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify({ sheetsPerCondition: N, seed: SEED, base: BASE, rows }, null, 1));
