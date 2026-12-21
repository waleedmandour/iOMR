/**
 * Pipeline tests on synthetic camera scenes rendered by @iomr/render —
 * the same code path the scan worker runs, exercised in Node.
 */
import { describe, expect, it } from "vitest";
import { computeLayout, finalizeManifest } from "@iomr/schema";
import type { AssessmentSpec } from "@iomr/schema";
import { renderSheet, warpSheet, grayToRgba } from "@iomr/render";
import { AR } from "@iomr/render/detector";
import { detectSheet, toGray, gradeSheet, bilinear } from "../src/lib/pipeline.js";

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
