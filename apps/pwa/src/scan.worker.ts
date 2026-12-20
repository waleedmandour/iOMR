/// <reference lib="webworker" />
/**
 * Scan worker: marker detection → homography → bubble grading → handwriting
 * crops. Off the main thread so the review-first UI stays responsive
 * (roadmap H-04: Worker non-blocking inference).
 */
import { detectSheet, toGray, gradeSheet, rectifyBox, BUBBLE_GATE_PXMM, HANDWRITING_GATE_PXMM, type GrayView } from "./lib/pipeline.js";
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
}

export interface ScanOk {
  ok: true;
  pxPerMm: number;
  handwritingGate: boolean;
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
  | ({ type: "scan-result" } & ScanOk)
  | { type: "scan-error"; reason: string; detail: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (ev: MessageEvent<ScanRequest>) => {
  const req = ev.data;
  if (req.type !== "scan") return;
  try {
    const det = detectSheet(req.rgba, req.width, req.height, req.manifest.page.w / 1000, req.manifest.page.h / 1000);
    if (!det.ok) {
      ctx.postMessage({ type: "scan-error", reason: det.reason, detail: det.detail } satisfies ScanResponse);
      return;
    }
    const img = toGray(req.rgba, req.width, req.height);
    const graded = gradeSheet(req.manifest, img, det.markers.H);
    const crops: ScanOk["crops"] = [];
    const handwritingGate = det.markers.pxPerMm >= HANDWRITING_GATE_PXMM;
    if (req.handwriting && handwritingGate) {
      const cropPxmm = Math.min(det.markers.pxPerMm, 13);
      for (const t of req.manifest.textBoxes) {
        const box = rectifyBox(img, det.markers.H, t.rect as [number, number, number, number], cropPxmm);
        crops.push({ index: t.index, q: t.q, inkFraction: box.inkFraction, w: box.w, h: box.h, gray: box.gray });
      }
    }
    ctx.postMessage({
      type: "scan-result",
      ok: true,
      pxPerMm: det.markers.pxPerMm,
      handwritingGate,
      questions: graded.questions,
      idDigits: graded.idDigits,
      sectionDigits: graded.sectionDigits,
      crops,
      markers: { searchFound: det.markers.searchFound, candidatesKept: det.markers.candidatesKept },
    } satisfies ScanResponse);
  } catch (e) {
    ctx.postMessage({ type: "scan-error", reason: "crash", detail: String((e as Error)?.message ?? e) } satisfies ScanResponse);
  }
};

void BUBBLE_GATE_PXMM;
void (0 as unknown as GrayView);
