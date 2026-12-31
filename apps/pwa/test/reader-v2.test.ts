/**
 * Reader v2 end-to-end tests on synthetic camera scenes: each pilot
 * finding is reproduced through the REAL pipeline (render → warp →
 * detect → grade) with reader v1 and fixed with reader v2, on the SAME
 * image. Mirrors eval/benchmark/iomr-benchmark.mjs.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { computeLayout, finalizeManifest } from "@iomr/schema";
import type { AssessmentSpec, SheetManifest } from "@iomr/schema";
import { renderSheet, warpSheet, grayToRgba, type GrayImage } from "@iomr/render";
import {
  assessCaptureQuality,
  consensusOf3,
  gradeSheet,
  qualityOk,
  sampleWindowV2,
  toGray,
  detectSheetGroups,
  BUBBLE_GATE_PXMM,
  type GradedSheet,
} from "../src/lib/pipeline.js";

const SPEC: AssessmentSpec = {
  title: "Reader v2 Test",
  templateId: 21,
  paper: "A4",
  mcqCount: 40,
  optionsPerQuestion: 4,
  shortAnswerCount: 0,
};
const LETTERS = ["A", "B", "C", "D"];
const PXMM = 9.5;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paint(img: GrayImage, manifest: SheetManifest, b: { cx: number; cy: number; r: number }, level: number, cover: number, rnd: () => number): void {
  const s = PXMM / 1000;
  const r = b.r * s * cover;
  const cx = b.cx * s + (rnd() - 0.5) * 0.15 * b.r * s;
  const cy = b.cy * s + (rnd() - 0.5) * 0.15 * b.r * s;
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const i = y * img.w + x;
        img.data[i] = Math.min(img.data[i], Math.max(0, level + (rnd() - 0.5) * 0.16));
      }
    }
  }
}

interface Scene {
  truthQ: Map<number, string | null>;
  truthD: Map<string, number>;
  v1: GradedSheet;
  v2: GradedSheet;
  gray?: ReturnType<typeof toGray>;
  H?: Float64Array;
}

/** Render a synthetic filled sheet and grade it with BOTH readers on the
 * same image. Every 4th question is left blank; ghosts (erasures) land on
 * a different option of `ghostEvery` marked questions. */
function sceneWith(opts: { ink?: number; cover?: number; ghost?: number | null; ghostEvery?: number; frameW?: number; blur?: number; seed?: number; returnGray?: boolean } = {}): Scene {
  const { ink = 0.25, cover = 0.85, ghost = null, ghostEvery = 4, frameW = 2400, blur = 0, seed = 2026, returnGray = false } = opts;
  const manifestSync = MANIFEST;
  const blank = renderSheet(manifestSync, { pxPerMm: PXMM, seed: 1 });
  const rnd = rng(seed);
  const img: GrayImage = { w: blank.w, h: blank.h, data: Float32Array.from(blank.data) };
  const truthQ = new Map<number, string | null>();
  const truthD = new Map<string, number>();
  for (const b of manifestSync.bubbles) {
    if (b.kind === "question" && !truthQ.has(b.q)) truthQ.set(b.q, b.q % 4 === 0 ? null : LETTERS[b.q % 4]);
    else if (b.kind === "digit") {
      const k = `${b.grid}:${b.col}`;
      if (!truthD.has(k)) truthD.set(k, (b.col * 3 + 1) % 10);
    }
  }
  const ghosts = new Map<number, string>();
  // ghosts (erasure traces) also land on BLANK questions — that is where
  // the pilot saw v1 silently score an erasure as an answer
  if (ghost !== null) for (const [q, t] of truthQ) if (q % ghostEvery === 0) ghosts.set(q, LETTERS[(LETTERS.indexOf(t ?? LETTERS[q % 4]) + 1) % 4]);
  for (const b of manifestSync.bubbles) {
    if (b.kind === "question") {
      if (truthQ.get(b.q) === b.option) paint(img, manifestSync, b, ink, cover, rnd);
      else if (ghosts.get(b.q) === b.option) paint(img, manifestSync, b, ghost!, cover, rnd);
    } else if (truthD.get(`${b.grid}:${b.col}`) === b.value) paint(img, manifestSync, b, ink, cover, rnd);
  }
  const outW = frameW;
  const outH = Math.round(outW * 4 / 3);
  const scale = 0.85 * outW / img.w;
  const th = (rnd() * 2 - 1) * 3 * Math.PI / 180;
  const corners = [[0, 0], [img.w, 0], [img.w, img.h], [0, img.h]].map(([x, y]) => {
    const dx = (x - img.w / 2) * scale;
    const dy = (y - img.h / 2) * scale;
    return {
      x: outW / 2 + dx * Math.cos(th) - dy * Math.sin(th) + (rnd() * 2 - 1) * 0.01 * outW,
      y: outH / 2 + dx * Math.sin(th) + dy * Math.cos(th) + (rnd() * 2 - 1) * 0.01 * outW,
    };
  });
  let scene = warpSheet(img, corners as never, outW, outH, 0.55, seed);
  const d = scene.data;
  for (let i = 0; i < d.length; i++) {
    const u = Math.max(1e-9, rnd());
    d[i] = Math.min(1, Math.max(0, d[i] + Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()) * 0.02));
  }
  if (blur) {
    const box = (radius: number): void => {
      if (!radius) return;
      const { w, h } = scene;
      let src = scene.data;
      for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
        const out = new Float32Array(w * h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            let sum = 0;
            for (let k = -radius; k <= radius; k++)
              sum += src[Math.min(h - 1, Math.max(0, y + k * dy)) * w + Math.min(w - 1, Math.max(0, x + k * dx))];
            out[y * w + x] = sum / (2 * radius + 1);
          }
        src = out;
      }
      scene = { w, h, data: src };
    };
    box(blur);
  }
  const rgba = grayToRgba(scene);
  const det = detectSheetGroups(rgba, outW, outH, manifestSync);
  if (!det.ok) throw new Error("detection failed");
  const gray = toGray(rgba, outW, outH);
  const g = det.found.groups[0];
  return {
    truthQ,
    truthD,
    v1: gradeSheet(manifestSync, gray, g.H, undefined, "v1"),
    v2: gradeSheet(manifestSync, gray, g.H, undefined, "v2"),
    ...(returnGray ? { gray, H: g.H } : {}),
  };
}

function countGroups(r: GradedSheet, truthQ: Map<number, string | null>): { silentBlanks: number; silentAnswers: number; review: number; confirmedWrong: number } {
  let silentBlanks = 0;
  let silentAnswers = 0;
  let review = 0;
  let confirmedWrong = 0;
  for (const q of r.questions) {
    const want = truthQ.get(q.q);
    if (q.zone === "REVIEW") {
      review++;
      continue;
    }
    const answered = q.markedOptions.length === 1 ? q.markedOptions[0] : null;
    if (want === null) {
      if (answered !== null) silentAnswers++; // blank scored as an answer
    } else if (answered === null) silentBlanks++; // mark lost silently
    else if (answered !== want) confirmedWrong++;
  }
  return { silentBlanks, silentAnswers, review, confirmedWrong };
}

// manifest is built once (async) and shared by the scene helper
let MANIFEST: SheetManifest;
beforeAll(async () => {
  MANIFEST = await finalizeManifest(computeLayout(SPEC));
}, 30000);

describe("finding 1+2 end-to-end: light marks (lightness 0.65)", () => {
  it("v1 silently blanks most light marks; v2 has zero silent blanks", () => {
    const s = sceneWith({ ink: 0.65, seed: 2026 });
    const g1 = countGroups(s.v1, s.truthQ);
    expect(g1.silentBlanks).toBeGreaterThan(10); // reproduction: the pilot saw 93 %
    const g2 = countGroups(s.v2, s.truthQ);
    expect(g2.silentBlanks).toBe(0);
    expect(g2.silentAnswers).toBe(0);
    expect(g2.confirmedWrong).toBe(0);
    // useful, not just safe: nearly all marked rows auto-confirm
    const marked = [...s.truthQ.values()].filter((v) => v !== null).length;
    expect(g2.review).toBeLessThan(marked * 0.05);
  });

  it("lightness 0.85: v2 never accepts a mark as blank (review instead)", () => {
    const s = sceneWith({ ink: 0.85, seed: 2027 });
    const g1 = countGroups(s.v1, s.truthQ);
    expect(g1.silentBlanks).toBeGreaterThan(10); // v1: 100 % silent
    const g2 = countGroups(s.v2, s.truthQ);
    expect(g2.silentBlanks).toBe(0);
    expect(g2.silentAnswers).toBe(0);
  });
});

describe("finding 4 end-to-end: small marks (radius 0.30)", () => {
  it("v2 never accepts a radius-0.30 mark as blank; v1 silently loses 2/3", () => {
    const s = sceneWith({ cover: 0.3, seed: 2028 });
    const g1 = countGroups(s.v1, s.truthQ);
    expect(g1.silentBlanks).toBeGreaterThan(10); // reproduction (66 % in the pilot)
    const g2 = countGroups(s.v2, s.truthQ);
    expect(g2.silentBlanks).toBe(0);
    expect(g2.silentAnswers).toBe(0);
    expect(g2.confirmedWrong).toBe(0);
  });
});

describe("finding 5 end-to-end: erasure traces", () => {
  it("a ghost darker than the cut-off with no new answer is review, not an answer", () => {
    const s = sceneWith({ ghost: 0.55, ghostEvery: 2, seed: 2029 });
    const g1 = countGroups(s.v1, s.truthQ);
    expect(g1.silentAnswers).toBeGreaterThan(0); // reproduction: ghost scored as the answer
    const g2 = countGroups(s.v2, s.truthQ);
    expect(g2.silentAnswers).toBe(0);
    expect(g2.silentBlanks).toBe(0);
    expect(g2.confirmedWrong).toBe(0);
    // ghosts surface as review rows (suggestions included)
    expect(g2.review).toBeGreaterThan(0);
  });
});

describe("baseline behaviour (change 1)", () => {
  it("normal sheets keep blank rows confident (≤ 2 % flagged) with zero silent errors", () => {
    const s = sceneWith({ ink: 0.25, seed: 2030 });
    const g2 = countGroups(s.v2, s.truthQ);
    expect(g2.silentBlanks).toBe(0);
    expect(g2.silentAnswers).toBe(0);
    expect(g2.confirmedWrong).toBe(0);
    expect(g2.review).toBe(0); // blank rows stay confident, marks auto-confirm
    const g1 = countGroups(s.v1, s.truthQ);
    expect(g1.silentBlanks).toBe(0); // v1 parity on normal marks
  });

  it("digits: faint marks are flagged, never silently lost (finding 3)", () => {
    const s = sceneWith({ ink: 0.65, seed: 2031 });
    for (const [grid, list] of [["id", s.v2.idDigits], ["section", s.v2.sectionDigits]] as const) {
      for (const d of list) {
        if (!d.uncertain) expect(d.digit).toBe(s.truthD.get(`${grid}:${d.col}`));
      }
      // every digit column with a faint mark must be uncertain or exact
      expect(list.every((d) => d.uncertain || d.digit === s.truthD.get(`${grid}:${d.col}`))).toBe(true);
    }
  });
});

describe("finding 6: the bubble resolution gate is applied (one gate, both modes)", () => {
  it("a low-resolution frame fails bubbleGate; the gate verdict is exposed", () => {
    const low = gradeLowRes();
    expect(low).not.toBeNull();
    if (!low) return;
    expect(low.pxPerMm).toBeLessThan(BUBBLE_GATE_PXMM);
    expect(low.quality.bubbleGate).toBe(false);
    expect(qualityOk(low.quality)).toBe(false);
  });

  it("the shared gate function rejects blurred, glaring and low-res captures", () => {
    const mk = (pxPerMm: number, sharpness: number, glareFrac: number) => ({
      pxPerMm,
      sharpness,
      glareFrac,
      bubbleGate: pxPerMm >= BUBBLE_GATE_PXMM,
      blurGate: sharpness >= 0.02,
      glareGate: glareFrac <= 0.02,
    });
    expect(qualityOk(mk(9.7, 0.05, 0.0))).toBe(true);
    expect(qualityOk(mk(9.7, 0.005, 0.0))).toBe(false); // blurred
    expect(qualityOk(mk(9.7, 0.05, 0.5))).toBe(false); // glare
    expect(qualityOk(mk(4, 0.05, 0.0))).toBe(false); // below the bubble gate
  });
});

// helper: grade a low-res frame and return its measured quality
function gradeLowRes(): { pxPerMm: number; quality: ReturnType<typeof assessCaptureQuality> } | null {
  const blank = renderSheet(MANIFEST, { pxPerMm: PXMM, seed: 1 });
  const outW = 800;
  const outH = Math.round(outW * 4 / 3);
  const scale = 0.85 * outW / blank.w;
  const corners = [
    { x: outW * 0.1, y: outH * 0.1 },
    { x: outW * 0.1 + blank.w * scale, y: outH * 0.1 },
    { x: outW * 0.1 + blank.w * scale, y: outH * 0.1 + blank.h * scale },
    { x: outW * 0.1, y: outH * 0.1 + blank.h * scale },
  ];
  const scene = warpSheet(blank, corners as never, outW, outH, 0.55, 5);
  const rgba = grayToRgba(scene);
  const det = detectSheetGroups(rgba, outW, outH, MANIFEST);
  if (!det.ok) return null;
  const g = det.found.groups[0];
  const gray = toGray(rgba, outW, outH);
  return { pxPerMm: g.pxPerMm, quality: assessCaptureQuality(gray, g.H, [0, 0, MANIFEST.page.w / 1000, MANIFEST.page.h / 1000], g.pxPerMm) };
}

// proxy mirroring assessCaptureQuality's gate logic on injected metrics
function assessQualityProxy(pxPerMm: number, sharpness: number, glareFrac: number): { ok: boolean } {
  const real = { bubbleGate: pxPerMm >= BUBBLE_GATE_PXMM, blurGate: sharpness >= 0.02, glareGate: glareFrac <= 0.02 };
  return { ok: qualityOk({ pxPerMm, sharpness, glareFrac, ...real }) };
}

describe("live-capture consensus (change 3)", () => {
  it("three agreeing frames auto-confirm; disagreement sends the row to review", () => {
    const q = (zone: "AUTO_CONFIRMED" | "REVIEW", marked: string[]) => ({ q: 1, markedOptions: marked, fills: [], zone });
    const digits = (digit: number | null, uncertain: boolean) => [{ col: 0, digit, uncertain, fills: [] }];
    const a: GradedSheet = { questions: [q("AUTO_CONFIRMED", ["B"])], idDigits: digits(3, false), sectionDigits: [] };
    const b: GradedSheet = { questions: [q("AUTO_CONFIRMED", ["B"])], idDigits: digits(3, false), sectionDigits: [] };
    const c: GradedSheet = { questions: [q("AUTO_CONFIRMED", ["B"])], idDigits: digits(3, false), sectionDigits: [] };
    const agree = consensusOf3(a, b, c);
    expect(agree.questions[0].zone).toBe("AUTO_CONFIRMED");
    expect(agree.questions[0].markedOptions).toEqual(["B"]);
    expect(agree.idDigits[0].uncertain).toBe(false);
    expect(agree.idDigits[0].digit).toBe(3);

    const d: GradedSheet = { questions: [q("AUTO_CONFIRMED", ["C"])], idDigits: digits(4, false), sectionDigits: [] };
    const disagree = consensusOf3(a, b, d);
    expect(disagree.questions[0].zone).toBe("REVIEW");
    expect(disagree.questions[0].markedOptions).toEqual([]); // 2 vs 1 → ambiguous
    expect(disagree.idDigits[0].uncertain).toBe(true); // 3 vs 4 → unresolved

    // all three confidently blank → confident blank
    const blankRow: GradedSheet = { questions: [q("AUTO_CONFIRMED", [])], idDigits: digits(null, true), sectionDigits: [] };
    const blanks = consensusOf3(blankRow, blankRow, blankRow);
    expect(blanks.questions[0].zone).toBe("AUTO_CONFIRMED");
    expect(blanks.questions[0].markedOptions).toEqual([]);
    expect(blanks.idDigits[0].uncertain).toBe(true); // blank identifier stays review (D-21)
  });
});

describe("reader selection", () => {
  it("sampleWindowV2 returns a dense patch with rPx = side / 3.2", () => {
    const blank = renderSheet(MANIFEST, { pxPerMm: PXMM, seed: 2 });
    const gray = { w: blank.w, h: blank.h, data: blank.data };
    const H = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); // identity mm→px scaled
    const w = sampleWindowV2(gray, H, 100000, 100000, 2100);
    expect(w.patch.w).toBe(w.patch.h);
    expect(w.patch.rPx).toBeCloseTo(w.patch.w / 3.2, 6);
    expect(w.annulus.length).toBe(32);
  });

  it("gradeSheet defaults to the v1 reader (production behaviour unchanged)", async () => {
    const s = sceneWith({ ink: 0.65, seed: 2033, returnGray: true });
    if (!("gray" in s) || !("H" in s)) throw new Error("scene missing gray");
    const gray = (s as unknown as { gray: ReturnType<typeof toGray>; H: Float64Array }).gray;
    const H = (s as unknown as { H: Float64Array }).H;
    const defaulted = gradeSheet(MANIFEST, gray, H);
    const explicit = gradeSheet(MANIFEST, gray, H, undefined, "v1");
    expect(JSON.stringify(defaulted)).toBe(JSON.stringify(explicit));
    const v2 = gradeSheet(MANIFEST, gray, H, undefined, "v2");
    expect(JSON.stringify(v2)).not.toBe(JSON.stringify(defaulted)); // v2 sees what v1 misses
  });
});
