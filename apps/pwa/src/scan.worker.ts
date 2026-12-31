/// <reference lib="webworker" />
/**
 * Scan worker: marker detection → homography → bubble grading → handwriting
 * crops. Off the main thread so the review-first UI stays responsive
 * (roadmap H-04: Worker non-blocking inference).
 *
 * v0.3: marker centres, expected ids and sheet groups come from the
 * MANIFEST (no hardcoded insets, no id ceiling). A two-up page (layout v7)
 * returns TWO sheet results — one per half — in `sheets`; a cut sheet
 * photo yields only the visible half.
 *
 * rc.2 accuracy work: the reader version (v1 = rc.1 reader, v2 = continuous
 * darkness + per-sheet baseline) is selectable per request and STORED IN
 * EVERY SCAN RESULT; the bubble resolution gate (BUBBLE_GATE_PXMM) is now
 * actually applied — the result carries the full capture-quality verdict
 * (resolution + blur + glare, plan change 3) and the callers reject.
 */
import { detectSheetGroups, toGray, gradeSheet, rectifyBox, assessCaptureQuality, sheetGroups, DEFAULT_READER, HANDWRITING_GATE_PXMM, type GrayView, type ReaderVersion } from "./lib/pipeline.js";
import type { SheetManifest } from "@iomr/schema";

export interface ScanRequest {
  type: "scan";
  /** full-resolution RGBA pixels */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  manifest: SheetManifest;
  /** px/mm for handwriting crop extraction (defaults to capture px/mm) */
  handwriting?: boolean;
  /** which reader grades this scan (defaults to DEFAULT_READER) */
  reader?: ReaderVersion;
}

export interface ScanOk {
  ok: true;
  /** which printed sheet of the page this result is (0 = full page or top half) */
  sheetIndex: number;
  pxPerMm: number;
  handwritingGate: boolean;
  /** which reader graded this sheet (stored in every scan result) */
  reader: ReaderVersion;
  /** capture-quality verdict (resolution + blur + glare), one gate for
   *  both modes; `bubbleGate` is the rc.1 BUBBLE_GATE_PXMM check that the
   *  worker previously ignored. Callers reject when qualityOk is false. */
  quality: {
    pxPerMm: number;
    sharpness: number;
    glareFrac: number;
    bubbleGate: boolean;
    blurGate: boolean;
    glareGate: boolean;
    ok: boolean;
  };
  questions: ScanOkQuestion[];
  idDigits: Array<{ col: number; digit: number | null; uncertain: boolean; fills: number[] }>;
  sectionDigits: Array<{ col: number; digit: number | null; uncertain: boolean; fills: number[] }>;
  crops: Array<{ index: number; q: number; inkFraction: number; w: number; h: number; gray: Float32Array }>;
  markers: { searchFound: number; candidatesKept: number };
}

export interface ScanOkQuestion {
  q: number;
  markedOptions: string[];
  fills: number[];
  zone: "AUTO_CONFIRMED" | "REVIEW";
}

export type ScanResponse =
  | { type: "scan-result"; sheets: ScanOk[] }
  | { type: "scan-error"; reason: string; detail: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (ev: MessageEvent<ScanRequest>) => {
  const req = ev.data;
  if (req.type !== "scan") return;
  try {
    const reader = req.reader ?? DEFAULT_READER;
    const det = detectSheetGroups(req.rgba, req.width, req.height, req.manifest);
    if (!det.ok) {
      ctx.postMessage({ type: "scan-error", reason: det.reason, detail: det.detail } satisfies ScanResponse);
      return;
    }
    const img = toGray(req.rgba, req.width, req.height);
    const allGroups = sheetGroups(req.manifest);
    const sheets: ScanOk[] = [];
    for (const group of det.found.groups) {
      const yRange = findYRange(req.manifest, group.index);
      const graded = gradeSheet(req.manifest, img, group.H, yRange, reader);
      const crops: ScanOk["crops"] = [];
      const handwritingGate = group.pxPerMm >= HANDWRITING_GATE_PXMM;
      // capture quality on the printed sheet's rectangle (half page for
      // two-up) — the SAME gate Teacher Mode applies (plan change 3)
      const quad = allGroups[group.index].pageQuadMm;
      const xs = quad.map((p) => p.x);
      const ys = quad.map((p) => p.y);
      const rect: [number, number, number, number] = [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs) - Math.min(...xs),
        Math.max(...ys) - Math.min(...ys),
      ];
      const q = assessCaptureQuality(img, group.H, rect, group.pxPerMm);
      if (req.handwriting && handwritingGate) {
        const cropPxmm = Math.min(group.pxPerMm, 13);
        for (const t of req.manifest.textBoxes) {
          if (t.rect[1] < yRange[0] || t.rect[1] >= yRange[1]) continue;
          const box = rectifyBox(img, group.H, t.rect as [number, number, number, number], cropPxmm);
          crops.push({ index: t.index, q: t.q, inkFraction: box.inkFraction, w: box.w, h: box.h, gray: box.gray });
        }
      }
      sheets.push({
        ok: true,
        sheetIndex: group.index,
        pxPerMm: group.pxPerMm,
        handwritingGate,
        reader,
        quality: { ...q, ok: q.bubbleGate && q.blurGate && q.glareGate },
        questions: graded.questions,
        idDigits: graded.idDigits,
        sectionDigits: graded.sectionDigits,
        crops,
        markers: { searchFound: det.found.searchFound, candidatesKept: det.found.candidatesKept },
      });
    }
    ctx.postMessage({ type: "scan-result", sheets } satisfies ScanResponse);
  } catch (e) {
    ctx.postMessage({ type: "scan-error", reason: "crash", detail: String((e as Error)?.message ?? e) } satisfies ScanResponse);
  }
};

function findYRange(manifest: SheetManifest, sheetIndex: number): [number, number] {
  if (manifest.sheets?.length) {
    const sh = manifest.sheets[sheetIndex];
    const next = manifest.sheets[sheetIndex + 1]?.origin[1] ?? manifest.page.h;
    return [sh.origin[1], next];
  }
  return [0, manifest.page.h];
}

void (0 as unknown as GrayView);
