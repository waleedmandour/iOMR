/**
 * Full pipeline round trip (the TS mirror of spike 0.4): manifest → render
 * → detect markers → fit homography → sample bubbles → grade. The same
 * code path the PWA worker runs, exercised on synthetic images in Node.
 */
import { describe, expect, it } from "vitest";
import { AR } from "../src/index.js";
import { computeLayout, finalizeManifest, homography4, gradeBubbles, decideQuestion, decideDigit, type Pt } from "@iomr/schema";
import type { AssessmentSpec } from "@iomr/schema";
import { renderSheet, warpSheet, grayToRgba, sampleBubbleWindow, sampleBilinear } from "../src/raster.js";

const SPEC: AssessmentSpec = {
  title: "Pipeline Round Trip",
  templateId: 9,
  paper: "A4",
  mcqCount: 40,
  optionsPerQuestion: 4,
  shortAnswerCount: 2,
};

const FILLS = new Set(["5:B", "12:A", "23:D", "31:C", "40:B"]);
const DIGIT_FILLS = new Set(["id:2:5", "id:0:1", "id:1:9", "id:3:4", "id:4:7", "id:5:0", "id:6:3",
  "section:0:2", "section:1:0", "section:2:6"]);
const LETTERS = ["A", "B", "C", "D"];

interface DetectResult {
  centers: Array<Pt>;
  H: Float64Array; // page mm → image px
  pxPerMm: number;
}

function detectAndMap(img: { w: number; h: number; data: Float32Array }, pageW: number, pageH: number): DetectResult {
  const rgba = grayToRgba(img);
  const detector = new AR.Detector({ dictionaryName: "ARUCO_MIP_36h12" });
  const markers = detector.detectImage(img.w, img.h, rgba);
  const byId = new Map<number, { x: number; y: number }>();
  for (const m of markers) {
    if (![0, 1, 2, 3].includes(m.id)) continue;
    const cx = m.corners.reduce((a, p) => a + p.x, 0) / 4;
    const cy = m.corners.reduce((a, p) => a + p.y, 0) / 4;
    byId.set(m.id, { x: cx, y: cy });
  }
  expect([...byId.keys()].sort()).toEqual([0, 1, 2, 3]);
  const pageCorners = [
    { x: 20, y: 20 }, // TL marker center in page mm (inset 12 + side/2 8)
    { x: pageW - 20, y: 20 },
    { x: pageW - 20, y: pageH - 20 },
    { x: 20, y: pageH - 20 },
  ];
  const imgPts = [0, 1, 2, 3].map((id) => byId.get(id)!) as Array<Pt>;
  const H = homography4(pageCorners, imgPts);
  // px/mm from the homography scale (top edge length / 170 mm)
  const a = imgPts[0];
  const b = imgPts[1];
  const pxPerMm = Math.hypot(b.x - a.x, b.y - a.y) / (pageW - 40);
  return { centers: imgPts, H, pxPerMm };
}

describe("manifest → raster → detector", () => {
  it("the detector finds ids 0-3 at the manifest centres (±0.3 mm)", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const pxPerMm = 11.8; // handwriting gate
    const img = renderSheet(manifest, { pxPerMm, seed: 1 });
    const rgba = grayToRgba(img);
    const detector = new AR.Detector({ dictionaryName: "ARUCO_MIP_36h12" });
    const markers = detector.detectImage(img.w, img.h, rgba);
    expect(markers.length).toBeGreaterThanOrEqual(4);
    for (const m of manifest.markers) {
      const found = markers.filter((d: { id: number }) => d.id === m.id);
      expect(found.length).toBeGreaterThanOrEqual(1);
      const cx = found[0].corners.reduce((a: number, p: { x: number }) => a + p.x, 0) / 4;
      const cy = found[0].corners.reduce((a: number, p: { y: number }) => a + p.y, 0) / 4;
      const expX = (m.center[0] / 1000) * pxPerMm;
      const expY = (m.center[1] / 1000) * pxPerMm;
      const errMm = Math.hypot(cx - expX, cy - expY) / pxPerMm;
      expect(errMm).toBeLessThan(0.3);
    }
  });

  it("rendered QR has the exact module grid (625/625 like fixture v3)", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const img = renderSheet(manifest, { pxPerMm: 11.8, seed: 2 });
    // QR occupies a 25 mm square; sample the grid centre of each module
    // through the identity homography and compare against the expected
    // darkness pattern from the same payload bytes.
    const { qrMatrixFor } = await import("../src/qr.js");
    const { packTemplateQr } = await import("@iomr/schema");
    const qr = qrMatrixFor(packTemplateQr(manifest.spec.templateId, manifest.layoutHash));
    const pxPerMm = 11.8;
    let dark = 0;
    let expected = 0;
    const [qx, qy, qs] = manifest.qr.rect;
    const mod = qs / qr.n;
    for (let r = 0; r < qr.n; r++) {
      for (let c = 0; c < qr.n; c++) {
        const x = ((qx + c * mod + mod / 2) / 1000) * pxPerMm;
        const y = ((qy + r * mod + mod / 2) / 1000) * pxPerMm;
        const v = sampleBilinear(img, x, y);
        if (qr.modules[r * qr.n + c] === 1) {
          expected++;
          if (v < 0.5) dark++;
        } else {
          expect(v).toBeGreaterThan(0.5);
        }
      }
    }
    expect(dark).toBe(expected);
    expect(expected).toBeGreaterThan(200);
  });
});

describe("grading round trip through the camera path", () => {
  it("recovers every synthetic fill exactly (clean image)", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const img = renderSheet(manifest, { pxPerMm: 8.5, fills: { questions: FILLS, digits: DIGIT_FILLS }, seed: 3 });
    const det = detectAndMap(img, manifest.page.w / 1000, manifest.page.h / 1000);
    expect(det.pxPerMm).toBeGreaterThan(8);

    const questionBubbles = manifest.bubbles.filter((b) => b.kind === "question");
    let correct = 0;
    for (let q = 1; q <= 40; q++) {
      const row = questionBubbles.filter((b) => b.q === q);
      const windows = row.map((b) => sampleBubbleWindow(img, det.H, b.cx, b.cy, b.r));
      const graded = gradeBubbles(windows);
      const outcome = decideQuestion(q, LETTERS, graded);
      const want = [...FILLS].find((f) => f.startsWith(`${q}:`));
      if (want) {
        expect(outcome.zone).toBe("AUTO_CONFIRMED");
        expect(outcome.markedOptions).toEqual([want.split(":")[1]]);
        correct++;
      } else {
        expect(outcome.markedOptions).toEqual([]);
        expect(outcome.zone).toBe("AUTO_CONFIRMED");
      }
    }
    expect(correct).toBe(5);

    // identifier grids
    for (const grid of ["id", "section"] as const) {
      const cols = grid === "id" ? 7 : 3;
      for (let col = 0; col < cols; col++) {
        const row = manifest.bubbles.filter((b) => b.kind === "digit" && b.grid === grid && b.col === col);
        const windows = row.map((b) => sampleBubbleWindow(img, det.H, b.cx, b.cy, b.r));
        const out = decideDigit(col, gradeBubbles(windows));
        const want = [...DIGIT_FILLS].find((f) => f.startsWith(`${grid}:${col}:`));
        expect(out.uncertain).toBe(false);
        expect(out.digit).toBe(Number(want!.split(":")[2]));
      }
    }
  });

  it("recovers fills under illumination gradient + noise + 6° rotation warp", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const img = renderSheet(manifest, {
      pxPerMm: 9,
      fills: { questions: FILLS, digits: DIGIT_FILLS },
      illum: 0.35,
      noise: 0.05,
      seed: 4,
    });
    // rotate by 6° and place the page at ~85 % of a realistic 12 MP frame
    // (2400x3200 px -> ~9.6 px/mm at full width, above the 8 px/mm gate)
    const theta = (6 * Math.PI) / 180;
    const scale = 0.85 * (2400 / img.w);
    const rot = (x: number, y: number): Pt => ({
      x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 180,
      y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 140,
    });
    const corners: [Pt, Pt, Pt, Pt] = [
      rot(0, 0),
      rot(img.w, 0),
      rot(img.w, img.h),
      rot(0, img.h),
    ];
    const scene = warpSheet(img, corners, 2400, 3200, 0.55, 42);
    const det = detectAndMap(scene, manifest.page.w / 1000, manifest.page.h / 1000);
    expect(det.pxPerMm).toBeGreaterThan(7.5);

    const questionBubbles = manifest.bubbles.filter((b) => b.kind === "question");
    for (let q = 1; q <= 40; q++) {
      const row = questionBubbles.filter((b) => b.q === q);
      const windows = row.map((b) => sampleBubbleWindow(scene, det.H, b.cx, b.cy, b.r));
      const outcome = decideQuestion(q, LETTERS, gradeBubbles(windows));
      const want = [...FILLS].find((f) => f.startsWith(`${q}:`));
      if (want) {
        expect(outcome.markedOptions).toEqual([want.split(":")[1]]);
      } else {
        expect(outcome.markedOptions).toEqual([]);
      }
    }
    for (const grid of ["id", "section"] as const) {
      const cols = grid === "id" ? 7 : 3;
      for (let col = 0; col < cols; col++) {
        const row = manifest.bubbles.filter((b) => b.kind === "digit" && b.grid === grid && b.col === col);
        const windows = row.map((b) => sampleBubbleWindow(scene, det.H, b.cx, b.cy, b.r));
        const out = decideDigit(col, gradeBubbles(windows));
        const want = [...DIGIT_FILLS].find((f) => f.startsWith(`${grid}:${col}:`));
        expect(out.digit).toBe(Number(want!.split(":")[2]));
      }
    }
  });

  it("double marks land in REVIEW (uncertain, never guessed)", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const fills = new Set(["7:A", "7:C"]);
    const img = renderSheet(manifest, { pxPerMm: 8.5, fills: { questions: fills }, seed: 5 });
    const det = detectAndMap(img, manifest.page.w / 1000, manifest.page.h / 1000);
    const row = manifest.bubbles.filter((b) => b.kind === "question" && b.q === 7);
    const windows = row.map((b) => sampleBubbleWindow(img, det.H, b.cx, b.cy, b.r));
    const outcome = decideQuestion(7, LETTERS, gradeBubbles(windows));
    expect(outcome.zone).toBe("REVIEW");
    expect(outcome.markedOptions.sort()).toEqual(["A", "C"]);
  });

  it("sectioned sheet (bands + shifted rows) grades exactly through the camera path", async () => {
    const sectionedSpec: AssessmentSpec = {
      ...SPEC,
      mcqCount: 20,
      shortAnswerCount: 0,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10, optionsPerQuestion: 5 },
      ],
    };
    const manifest = await finalizeManifest(computeLayout(sectionedSpec));
    expect(manifest.sectionBands?.length).toBe(2);
    const fills = new Set(["3:B", "15:E"]); // one fill in each part (E only exists on listening rows)
    const img = renderSheet(manifest, { pxPerMm: 8.5, fills: { questions: fills }, seed: 6 });
    const det = detectAndMap(img, manifest.page.w / 1000, manifest.page.h / 1000);
    expect(det.pxPerMm).toBeGreaterThan(8);

    const questionBubbles = manifest.bubbles.filter((b) => b.kind === "question");
    for (let q = 1; q <= 20; q++) {
      const row = questionBubbles.filter((b) => b.q === q);
      const expectedLetters = q <= 10 ? ["A", "B", "C", "D"] : ["A", "B", "C", "D", "E"];
      const windows = row.map((b) => sampleBubbleWindow(img, det.H, b.cx, b.cy, b.r));
      const outcome = decideQuestion(q, expectedLetters, gradeBubbles(windows));
      const want = [...fills].find((f) => f.startsWith(`${q}:`));
      if (want) {
        expect(outcome.zone).toBe("AUTO_CONFIRMED");
        expect(outcome.markedOptions).toEqual([want.split(":")[1]]);
      } else {
        expect(outcome.markedOptions).toEqual([]);
        expect(outcome.zone).toBe("AUTO_CONFIRMED");
      }
    }
  });
});
