// Independent iOMR reader benchmark: the PRINTED PDF (rasterised by poppler)
// -> synthetic pencil marks -> simulated phone photo -> the app's own
// detect -> quality gate -> grade steps (same order as scan.worker.ts).
//
// Needs: a built repo (pnpm install && pnpm -r build) and `pdftoppm`.
// Usage: node --experimental-strip-types eval/independent/iomr-independent-benchmark.mjs <suite> [sheets] [seed]
//   suites: layouts | exposure | marking | geometry
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";

const HERE = dirname(fileURLToPath(import.meta.url));
const repo = resolve(HERE, "../..");
const at = (p) => import(resolve(repo, p));
const { computeLayout, finalizeManifest, homography4, applyH } = await at("packages/omr-schema/dist/index.js");
const { renderSheetPdf } = await at("packages/omr-render/dist/index.js");
const P = await at("apps/pwa/src/lib/pipeline.ts");

const SUITE = process.argv[2] ?? "layouts";
const N = Number(process.argv[3] ?? 5);
const SEED = Number(process.argv[4] ?? 9001);
const fontDir = resolve(repo, "apps/desktop/public/fonts");
const fonts = {
  sans: readFileSync(join(fontDir, "LiberationSans-Regular.ttf")),
  serifBold: readFileSync(join(fontDir, "LiberationSerif-Bold.ttf")),
};
const LETTERS = ["A", "B", "C", "D", "E"];
const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const cache = new Map();
async function sheetFor(spec) {
  const key = JSON.stringify(spec);
  if (cache.has(key)) return cache.get(key);
  const manifest = await finalizeManifest(computeLayout(spec));
  const dir = mkdtempSync(join(tmpdir(), "iomr-"));
  writeFileSync(join(dir, "s.pdf"), await renderSheetPdf(manifest, fonts));
  execFileSync("pdftoppm", ["-r", "241", "-gray", "-singlefile", join(dir, "s.pdf"), join(dir, "s")]);
  const buf = readFileSync(join(dir, "s.pgm"));
  const head = buf.subarray(0, 40).toString("latin1").match(/^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/);
  const w = +head[1], h = +head[2], data = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) data[i] = buf[head[0].length + i] / 255;
  const out = { manifest, img: { w, h, data }, pxmm: w / (manifest.page.w / 1000) };
  cache.set(key, out);
  return out;
}

// ---- pencil marks --------------------------------------------------------
function stamp(img, x, y, level, rnd) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const i = y * img.w + x;
  img.data[i] = Math.min(img.data[i], Math.max(0, level + (rnd() - 0.5) * 0.16));
}
function fillWhere(img, cx, cy, reach, test, level, rnd) {
  for (let y = Math.floor(cy - reach); y <= cy + reach; y++)
    for (let x = Math.floor(cx - reach); x <= cx + reach; x++)
      if (test(x - cx, y - cy)) stamp(img, x, y, level, rnd);
}
const nearSegment = (x1, y1, x2, y2, half) => (x, y) => {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2 <= half * half;
};
function mark(img, pxmm, b, style, level, rnd) {
  const s = pxmm / 1000, r = b.r * s;
  const cx = b.cx * s + (rnd() - 0.5) * 0.15 * r, cy = b.cy * s + (rnd() - 0.5) * 0.15 * r;
  const disc = (rad, ox = 0) => (x, y) => (x - ox) ** 2 + y * y <= rad * rad;
  const line = 0.25 * pxmm; // half-width: a 0.5 mm pencil stroke
  const paint = (test) => fillWhere(img, cx, cy, 2 * r, test, level, rnd);
  if (style === "full") paint(disc(0.9 * r));
  else if (style === "half") paint((x, y) => x <= 0 && disc(0.9 * r)(x, y));
  else if (style === "offcentre") paint(disc(0.8 * r, 0.6 * r));
  else if (style === "dot") paint(disc(0.3 * r));
  else if (style === "tick") { paint(nearSegment(-0.6 * r, 0, -0.15 * r, 0.5 * r, line)); paint(nearSegment(-0.15 * r, 0.5 * r, 0.65 * r, -0.55 * r, line)); }
  else if (style === "cross") { paint(nearSegment(-0.65 * r, -0.65 * r, 0.65 * r, 0.65 * r, line)); paint(nearSegment(-0.65 * r, 0.65 * r, 0.65 * r, -0.65 * r, line)); }
  else if (style === "slash") paint(nearSegment(-0.7 * r, 0.7 * r, 0.7 * r, -0.7 * r, line));
  else if (style === "circled") paint((x, y) => Math.abs(Math.hypot(x, y) - 1.3 * r) <= line);
}

// ---- simulated phone photo ----------------------------------------------
const CAM = { paper: 0.88, black: 0.08, noise: 0.015, blur: 1, grad: 0.1, rot: 3, tilt: 0.015, turn: 0, jpegQ: 85, flat: false };
function boxBlur(d, w, h, rad) {
  if (!rad) return d;
  let src = d;
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -rad; k <= rad; k++) s += src[Math.min(h - 1, Math.max(0, y + k * dy)) * w + Math.min(w - 1, Math.max(0, x + k * dx))];
      out[y * w + x] = s / (2 * rad + 1);
    }
    src = out;
  }
  return src;
}
function photo(page, c, rnd) {
  const side = c.turn % 180 !== 0;
  const W = side ? 3200 : 2400, H = side ? 2400 : 3200;
  const pw = side ? page.h : page.w, ph = side ? page.w : page.h;
  const scale = c.flat ? Math.min(W / pw, H / ph) : 0.86 * Math.min(W / pw, H / ph);
  const th = c.flat ? 0 : (rnd() * 2 - 1) * c.rot * Math.PI / 180;
  const phi = th + c.turn * Math.PI / 180;
  const src = [{ x: 0, y: 0 }, { x: page.w, y: 0 }, { x: page.w, y: page.h }, { x: 0, y: page.h }];
  const dst = src.map((p) => {
    const dx = (p.x - page.w / 2) * scale, dy = (p.y - page.h / 2) * scale;
    const j = c.flat ? 0 : c.tilt * W;
    return { x: W / 2 + dx * Math.cos(phi) - dy * Math.sin(phi) + (rnd() * 2 - 1) * j,
             y: H / 2 + dx * Math.sin(phi) + dy * Math.cos(phi) + (rnd() * 2 - 1) * j };
  });
  const inv = homography4(dst, src);
  let d = new Float32Array(W * H);
  const bg = c.flat ? 1 : 0.4; // desk around the sheet
  const sample = (x, y) => {
    const p = applyH(inv, x, y);
    if (p.x < 0 || p.y < 0 || p.x >= page.w - 1 || p.y >= page.h - 1) return null;
    const x0 = p.x | 0, y0 = p.y | 0, fx = p.x - x0, fy = p.y - y0, i = y0 * page.w + x0;
    return page.data[i] * (1 - fx) * (1 - fy) + page.data[i + 1] * fx * (1 - fy) + page.data[i + page.w] * (1 - fx) * fy + page.data[i + page.w + 1] * fx * fy;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const v = sample(x + ox, y + oy);
      sum += v === null ? bg : c.black + (c.paper - c.black) * v;
    }
    d[y * W + x] = sum / 4;
  }
  d = boxBlur(d, W, H, c.blur);
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let v = d[i] * (1 - c.grad * (x / W + y / H) / 2);
    if (c.noise) v += Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) * c.noise;
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v * 255;
    rgba[i * 4 + 3] = 255;
  }
  if (!c.jpegQ) return { rgba, W, H };
  const dec = jpeg.decode(jpeg.encode({ data: rgba, width: W, height: H }, c.jpegQ).data, { useTArray: true, formatAsRGBA: true });
  return { rgba: new Uint8ClampedArray(dec.data), W, H };
}

// pencil pressure: fixed level, or uniform in behaviour.range per mark
const pick = (b, rnd) => (b.range ? b.range[0] + rnd() * (b.range[1] - b.range[0]) : b.level ?? 0.3);

// ---- one condition -------------------------------------------------------
// behaviour: what the student does on each question row
//   {style, level}            one mark (truth: that letter)
//   {blank:true}              nothing (truth: blank)
//   {second:{style,level}}    two marks (truth: the row MUST go to review)
//   {ghost:level}             erased first answer + new dark answer
//   {onlyMark:false, ...}     stray mark: truth stays blank
async function run(name, spec, behaviour, cam = {}) {
  const { manifest, img, pxmm } = await sheetFor(spec);
  const c = { ...CAM, ...cam };
  const t = { name, sheets: 0, detected: 0, gatePass: 0, gateFail: { res: 0, blur: 0, glare: 0 }, sharp: 0, glareFrac: 0,
    q: { n: 0, correct: 0, review: 0, silent: 0 }, d: { n: 0, correct: 0, review: 0, silent: 0 } };
  const perSheet = manifest.sheets?.length ?? 1;
  for (let s = 0; s < N; s++) {
    const rnd = rng(SEED + s * 101);
    const page = { w: img.w, h: img.h, data: Float32Array.from(img.data) };
    const truth = new Map(), digits = new Map();
    const qs = [...new Set(manifest.bubbles.filter((b) => b.kind === "question").map((b) => b.q))];
    // two-up pages repeat question numbers per half: key by half + number
    const half = (b) => (manifest.sheets?.length && b.cy >= manifest.sheets[1].origin[1] ? 1 : 0);
    for (let h = 0; h < perSheet; h++) for (const q of qs) {
      const row = manifest.bubbles.filter((b) => b.kind === "question" && b.q === q && half(b) === h);
      const k = Math.floor(rnd() * row.length);
      const other = (k + 1 + Math.floor(rnd() * (row.length - 1))) % row.length;
      if (behaviour.blank) truth.set(`${h}:${q}`, "");
      else if (behaviour.onlyMark === false) { mark(page, pxmm, row[k], behaviour.style, behaviour.level, rnd); truth.set(`${h}:${q}`, ""); }
      else {
        mark(page, pxmm, row[k], behaviour.style ?? "full", pick(behaviour, rnd), rnd);
        truth.set(`${h}:${q}`, row[k].option);
        if (behaviour.second) { mark(page, pxmm, row[other], behaviour.second.style, behaviour.second.level, rnd); truth.set(`${h}:${q}`, "MULTI"); }
        if (behaviour.ghost !== undefined) mark(page, pxmm, row[other], "full", behaviour.ghost, rnd);
      }
    }
    for (const b of manifest.bubbles.filter((b) => b.kind === "digit")) {
      const key = `${half(b)}:${b.grid}:${b.col}`;
      if (!digits.has(key)) digits.set(key, Math.floor(rnd() * 10));
      if (digits.get(key) === b.value) mark(page, pxmm, b, "full", behaviour.range ? pick(behaviour, rnd) : behaviour.digitLevel ?? 0.3, rnd);
    }
    const shot = photo(page, c, rnd);
    t.sheets += perSheet;
    const det = P.detectSheetGroups(shot.rgba, shot.W, shot.H, manifest);
    if (!det.ok) continue;
    const gray = P.toGray(shot.rgba, shot.W, shot.H);
    const groups = P.sheetGroups(manifest);
    for (const g of det.found.groups) {
      t.detected++;
      const quad = groups[g.index].pageQuadMm, xs = quad.map((p) => p.x), ys = quad.map((p) => p.y);
      const Q = P.assessCaptureQuality(gray, g.H, [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)], g.pxPerMm);
      t.sharp += Q.sharpness; t.glareFrac += Q.glareFrac;
      if (P.qualityOk(Q)) t.gatePass++;
      else { if (!Q.bubbleGate) t.gateFail.res++; if (!Q.blurGate) t.gateFail.blur++; if (!Q.glareGate) t.gateFail.glare++; }
      const yr = manifest.sheets?.length ? [manifest.sheets[g.index].origin[1], manifest.sheets[g.index + 1]?.origin[1] ?? manifest.page.h] : [0, manifest.page.h];
      const r = P.gradeSheet(manifest, gray, g.H, yr, "v2");
      for (const q of r.questions) {
        const want = truth.get(`${g.index}:${q.q}`);
        t.q.n++;
        if (q.zone === "REVIEW") t.q.review++;
        else if (q.markedOptions.join() === want) t.q.correct++;
        else t.q.silent++;
      }
      for (const [grid, list] of [["id", r.idDigits], ["section", r.sectionDigits]]) for (const x of list) {
        t.d.n++;
        if (x.uncertain) t.d.review++;
        else if (x.digit === digits.get(`${g.index}:${grid}:${x.col}`)) t.d.correct++;
        else t.d.silent++;
      }
    }
  }
  const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : "-");
  const row = { suite: SUITE, condition: name, seed: SEED, sheets: t.sheets, detected: t.detected, gate_pass: t.gatePass,
    fail_res: t.gateFail.res, fail_blur: t.gateFail.blur, fail_glare: t.gateFail.glare,
    sharpness: t.detected ? (t.sharp / t.detected).toFixed(4) : "", glare_frac: t.detected ? (t.glareFrac / t.detected).toFixed(3) : "",
    q_n: t.q.n, q_correct: t.q.correct, q_review: t.q.review, q_silent: t.q.silent, d_n: t.d.n, d_correct: t.d.correct, d_review: t.d.review, d_silent: t.d.silent };
  console.log(`${name.padEnd(26)} det ${t.detected}/${t.sheets} gate ${t.gatePass} (blur ${t.gateFail.blur} glare ${t.gateFail.glare}) sharp ${row.sharpness} | Q C/R/S ${pct(t.q.correct, t.q.n)}/${pct(t.q.review, t.q.n)}/${pct(t.q.silent, t.q.n)} | D ${pct(t.d.correct, t.d.n)}/${pct(t.d.review, t.d.n)}/${pct(t.d.silent, t.d.n)}`);
  return row;
}

// ---- suites --------------------------------------------------------------
const spec = (o = {}) => ({ title: "Benchmark", templateId: 21, paper: "A4", mcqCount: 40, optionsPerQuestion: 4, shortAnswerCount: 0, ...o });
const DARK = { style: "full", level: 0.3 };
const SUITES = {
  layouts: [40, 30, 20, 10, 5].map((n) => [`A4 ${n}q`, spec({ mcqCount: n }), DARK]).concat([
    ["Letter 40q", spec({ paper: "Letter" }), DARK],
    ["A4 40q A-E", spec({ optionsPerQuestion: 5 }), DARK],
    ["A4 40q + 4 written", spec({ shortAnswerCount: 4 }), DARK],
    ["two-up 20q", spec({ mcqCount: 20, sheetsPerPage: 2 }), DARK],
    ["two-up 10q", spec({ mcqCount: 10, sheetsPerPage: 2 }), DARK],
  ]),
  exposure: [40, 10].flatMap((n) => [1.0, 0.95, 0.88, 0.75, 0.6, 0.5].map((paper) => [`${n}q paper=${paper}`, spec({ mcqCount: n }), DARK, { paper }]))
    .concat([["40q clean flatbed scan", spec(), DARK, { flat: true, paper: 1, black: 0, noise: 0, blur: 0, grad: 0, jpegQ: 92 }]]),
  marking: [
    ["full dark", DARK], ["full HB medium", { style: "full", level: 0.5 }], ["full light", { style: "full", level: 0.7 }],
    ["full very light", { style: "full", level: 0.85 }], ["tick", { style: "tick", level: 0.3 }], ["cross", { style: "cross", level: 0.3 }],
    ["slash", { style: "slash", level: 0.3 }], ["dot", { style: "dot", level: 0.3 }], ["half filled", { style: "half", level: 0.3 }],
    ["off-centre", { style: "offcentre", level: 0.3 }], ["blank sheet", { blank: true }],
    ["circled bubble", { style: "circled", level: 0.3, onlyMark: false }],
    ["two dark marks", { ...DARK, second: DARK }], ["dark + HB medium", { ...DARK, second: { style: "full", level: 0.5 } }],
    ["dark + light", { ...DARK, second: { style: "full", level: 0.7 } }], ["dark + very light", { ...DARK, second: { style: "full", level: 0.85 } }],
    ["dark + tick", { ...DARK, second: { style: "tick", level: 0.3 } }],
    ["erased 0.75 + new dark", { ...DARK, ghost: 0.75 }],
    ["light answer + faint trace", { style: "full", level: 0.65, ghost: 0.82 }],
  ].map(([n, b]) => [n, spec(), b]),
  pressure: [
    ["all dark (0.30)", { level: 0.3, digitLevel: 0.3 }], ["all HB medium (0.50)", { level: 0.5, digitLevel: 0.5 }],
    ["all light (0.65)", { level: 0.65, digitLevel: 0.65 }], ["ID dark answers 0.40", { level: 0.4, digitLevel: 0.3 }],
    ["ID dark answers 0.50", { level: 0.5, digitLevel: 0.3 }], ["varied 0.15-0.45", { range: [0.15, 0.45] }],
    ["varied 0.25-0.55", { range: [0.25, 0.55] }], ["varied 0.35-0.65", { range: [0.35, 0.65] }],
  ].map(([n, b]) => [n, spec(), b]),
  gate: [10, 40].flatMap((n) => [0, 2, 4, 6].map((blur) => [`${n}q blur=${blur}`, spec({ mcqCount: n }), DARK, { blur }])),
  geometry: [["upright", {}], ["rotated 90", { turn: 90 }], ["rotated 180", { turn: 180 }], ["rotated 270", { turn: 270 }],
    ["strong tilt 0.05", { tilt: 0.05 }], ["rotation 12 deg", { rot: 12 }], ["shadow gradient 0.35", { grad: 0.35 }], ["jpeg q45", { jpegQ: 45 }],
  ].map(([n, cam]) => [n, spec(), DARK, cam]),
};

const rows = [];
for (const [name, sp, behaviour, cam] of SUITES[SUITE]) rows.push(await run(name, sp, behaviour, cam));
const keys = Object.keys(rows[0]);
writeFileSync(join(HERE, `results-${SUITE}.csv`), [keys.join(","), ...rows.map((r) => keys.map((k) => r[k]).join(","))].join("\n") + "\n");
