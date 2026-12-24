/**
 * Pipeline tests on synthetic camera scenes rendered by @iomr/render —
 * the same code path the scan worker runs, exercised in Node.
 */
import { describe, expect, it } from "vitest";
import { computeLayout, finalizeManifest } from "@iomr/schema";
import type { AssessmentSpec } from "@iomr/schema";
import { renderSheet, warpSheet, grayToRgba } from "@iomr/render";
import { AR } from "@iomr/render/detector";
import { detectSheet, detectSheetGroups, sheetGroups, toGray, gradeSheet, bilinear } from "../src/lib/pipeline.js";

const SPEC: AssessmentSpec = {
  title: "PWA Pipeline Test",
  templateId: 21,
  paper: "A4",
  mcqCount: 40,
  optionsPerQuestion: 4,
  shortAnswerCount: 2,
};

const FILLS = new Set(["3:C", "17:A", "28:D", "39:B"]);
const DIGITS = new Set(["id:0:1", "id:1:9", "id:2:5", "id:3:4", "id:4:7", "id:5:0", "id:6:3",
  "section:0:2", "section:1:0", "section:2:6"]);

describe("detectSheet", () => {
  it("finds markers and reports ≥ 8 px/mm on a realistic frame", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const img = renderSheet(manifest, { pxPerMm: 9.5, seed: 10 });
    const theta = (5 * Math.PI) / 180;
    const scale = 0.85 * (2400 / img.w);
    const rot = (x: number, y: number) => ({
      x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 170,
      y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 140,
    });
    const scene = warpSheet(
      img,
      [rot(0, 0), rot(img.w, 0), rot(img.w, img.h), rot(0, img.h)],
      2400,
      3200,
      0.55,
      77,
    );
    const rgba = grayToRgba(scene);
    const det = detectSheet(rgba, scene.w, scene.h, manifest.page.w / 1000, manifest.page.h / 1000);
    expect(det.ok).toBe(true);
    if (!det.ok) return;
    expect(det.markers.pxPerMm).toBeGreaterThan(8);
    expect(det.markers.candidatesKept).toBe(4);
  });

  it("fails gracefully with fewer than 4 markers", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const img = renderSheet(manifest, { pxPerMm: 9.5, seed: 11 });
    const rgba = grayToRgba(img);
    // cover the BL marker corner with white (glare or a second sheet hiding the corner)
    const covered = new Uint8ClampedArray(rgba);
    const cx = (20 / 210) * img.w;
    const cy = ((297 - 20) / 297) * img.h;
    for (let y = Math.max(0, Math.floor(cy - 100)); y < Math.min(img.h, Math.ceil(cy + 100)); y++) {
      for (let x = Math.max(0, Math.floor(cx - 100)); x < Math.min(img.w, Math.ceil(cx + 100)); x++) {
        const i = (y * img.w + x) * 4;
        covered[i] = 250;
        covered[i + 1] = 250;
        covered[i + 2] = 250;
      }
    }
    const det = detectSheet(covered, img.w, img.h, manifest.page.w / 1000, manifest.page.h / 1000);
    expect(det.ok).toBe(false);
    if (!det.ok) expect(det.reason).toBe("no-markers");
  });
});

describe("gradeSheet through the worker path", () => {
  it("recovers question and identifier fills on a warped scene", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const img = renderSheet(manifest, {
      pxPerMm: 9.5,
      fills: { questions: FILLS, digits: DIGITS },
      illum: 0.3,
      noise: 0.04,
      seed: 12,
    });
    const rgba = grayToRgba(img);
    const det = detectSheet(rgba, img.w, img.h, manifest.page.w / 1000, manifest.page.h / 1000);
    expect(det.ok).toBe(true);
    if (!det.ok) return;
    const gray = toGray(rgba, img.w, img.h);
    const graded = gradeSheet(manifest, gray, det.markers.H);
    for (const q of graded.questions) {
      const want = [...FILLS].find((f) => f.startsWith(`${q.q}:`));
      if (want) expect(q.markedOptions).toEqual([want.split(":")[1]]);
      else expect(q.markedOptions).toEqual([]);
    }
    for (const d of graded.idDigits) {
      expect(d.uncertain).toBe(false);
      expect(d.digit).toBe(Number([...DIGITS].find((f) => f.startsWith(`id:${d.col}:`))!.split(":")[2]));
    }
    for (const d of graded.sectionDigits) {
      expect(d.digit).toBe(Number([...DIGITS].find((f) => f.startsWith(`section:${d.col}:`))!.split(":")[2]));
    }
  });

  it("flags double marks as REVIEW through decideQuestion", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const img = renderSheet(manifest, { pxPerMm: 9.5, fills: { questions: new Set(["10:A", "10:B"]) }, seed: 13 });
    const rgba = grayToRgba(img);
    const det = detectSheet(rgba, img.w, img.h, manifest.page.w / 1000, manifest.page.h / 1000);
    expect(det.ok).toBe(true);
    if (!det.ok) return;
    const graded = gradeSheet(manifest, toGray(rgba, img.w, img.h), det.markers.H);
    const q10 = graded.questions.find((q) => q.q === 10)!;
    expect(q10.zone).toBe("REVIEW");
    expect([...q10.markedOptions].sort()).toEqual(["A", "B"]);
  });
});

describe("sampling helpers", () => {
  it("bilinear samples corners of a gradient image", () => {
    const img = { w: 2, h: 2, data: new Float32Array([0, 0.5, 1, 1]) };
    expect(bilinear(img, 0, 0)).toBeCloseTo(0, 6);
    expect(bilinear(img, 1.5, 1.5)).toBeCloseTo(1, 6);
    expect(bilinear(img, 0.5, 0.5)).toBeCloseTo(0.625, 6);
  });
});


// --- two-up scan round trip (v7): uncut page → two sheets; cut half → one ---

const TU_SPEC: AssessmentSpec = {
  title: "Two-Up Scan Test",
  templateId: 65,
  paper: "A4",
  mcqCount: 20,
  optionsPerQuestion: 4,
  shortAnswerCount: 0,
  sheetsPerPage: 2,
};

const TU_FILLS = new Set(["1:A", "5:C", "12:B", "20:D"]);
const TU_DIGITS = new Set(["id:0:1", "id:1:2", "id:2:3", "id:3:4", "id:4:5", "id:5:6", "id:6:7",
  "section:0:1", "section:1:0", "section:2:1"]);

describe("detectSheetGroups (two-up)", () => {
  it("an uncut page reads as TWO sheets, each grading all 20 questions", async () => {
    const manifest = await finalizeManifest(computeLayout(TU_SPEC));
    const img = renderSheet(manifest, { pxPerMm: 9.5, fills: { questions: TU_FILLS, digits: TU_DIGITS, shortInk: [] }, illum: 0.25, noise: 0.03, seed: 70 });
    const theta = (4 * Math.PI) / 180;
    const scale = 0.85 * (2400 / img.w);
    const rot = (x: number, y: number) => ({ x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 170, y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 140 });
    const scene = warpSheet(img, [rot(0, 0), rot(img.w, 0), rot(img.w, img.h), rot(0, img.h)], 2400, 3200, 0.55, 71);
    const rgba = grayToRgba(scene);
    const det = detectSheetGroups(rgba, scene.w, scene.h, manifest);
    expect(det.ok).toBe(true);
    if (!det.ok) return;
    expect(det.found.groups.length).toBe(2);
    expect(det.found.groups[0].index).toBe(0);
    expect(det.found.groups[1].index).toBe(1);
    expect(det.found.groups[0].pxPerMm).toBeGreaterThanOrEqual(8);
    const ranges = sheetGroups(manifest);
    for (const g of det.found.groups) {
      const graded = gradeSheet(manifest, toGray(rgba, scene.w, scene.h), g.H, ranges[g.index].yRange);
      expect(graded.questions.length).toBe(20);
      expect(graded.questions.find((q) => q.q === 1)?.markedOptions).toEqual(["A"]);
      expect(graded.questions.find((q) => q.q === 20)?.markedOptions).toEqual(["D"]);
      expect(graded.idDigits.map((d) => d.digit)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(graded.sectionDigits.map((d) => d.digit)).toEqual([1, 0, 1]);
    }
  });

  it("a CUT half is scanned on its own (no cross-half reads)", async () => {
    const manifest = await finalizeManifest(computeLayout(TU_SPEC));
    const img = renderSheet(manifest, { pxPerMm: 9.5, fills: { questions: TU_FILLS, digits: TU_DIGITS, shortInk: [] }, illum: 0.2, noise: 0.02, seed: 72 });
    // keep only the TOP half on a plain desk background (the paper was cut)
    const cut: typeof img = { w: img.w, h: Math.floor(img.h / 2) + Math.round(img.h * 0.02), data: new Float32Array(img.w * (Math.floor(img.h / 2) + Math.round(img.h * 0.02))).fill(0.72) };
    cut.data.set(img.data.subarray(0, cut.w * Math.floor(img.h / 2)));
    const theta = (3 * Math.PI) / 180;
    const scale = 0.9 * (2200 / cut.w);
    const rot = (x: number, y: number) => ({ x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 120, y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 110 });
    const scene = warpSheet(cut, [rot(0, 0), rot(cut.w, 0), rot(cut.w, cut.h), rot(0, cut.h)], 2200, 2400, 0.5, 73);
    const rgba = grayToRgba(scene);
    const det = detectSheetGroups(rgba, scene.w, scene.h, manifest);
    expect(det.ok).toBe(true);
    if (!det.ok) return;
    expect(det.found.groups.length).toBe(1);
    expect(det.found.groups[0].index).toBe(0);
    const graded = gradeSheet(manifest, toGray(rgba, scene.w, scene.h), det.found.groups[0].H, sheetGroups(manifest)[0].yRange);
    expect(graded.questions.length).toBe(20);
    expect(graded.questions.find((q) => q.q === 5)?.markedOptions).toEqual(["C"]);
    expect(graded.idDigits.map((d) => d.digit)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("marker centres and expected ids come from the manifest (no hardcoding)", async () => {
    const manifest = await finalizeManifest(computeLayout(TU_SPEC));
    const groups = sheetGroups(manifest);
    for (const g of groups) {
      for (let i = 0; i < g.markerIds.length; i++) {
        const m = manifest.markers.find((mk) => mk.id === g.markerIds[i])!;
        expect(g.pageQuadMm[i]).toEqual({ x: m.center[0] / 1000, y: m.center[1] / 1000 });
      }
    }
    expect(groups[1].markerIds).toEqual([4, 5, 6, 7]);
  });
});
