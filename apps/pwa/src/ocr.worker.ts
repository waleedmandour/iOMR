/// <reference lib="webworker" />
/**
 * OCR worker — TrOCR-small-handwritten via transformers.js, fully on-device.
 * Model files are self-hosted (same origin /models/…) and cached by the
 * service worker; nothing ever hits a third-party CDN (privacy commitment).
 * Literal reading only: no spell correction, no auto-accept (D-26/D-10) —
 * every literal lands in the REVIEW zone.
 */
export interface OcrLoadRequest {
  type: "load";
  modelRoot: string; // e.g. "/models"
}

export interface OcrReadRequest {
  type: "read";
  crops: Array<{ index: number; q: number; w: number; h: number; gray: Float32Array }>;
}

export type OcrRequest = OcrLoadRequest | OcrReadRequest;

export interface OcrProgress {
  type: "progress";
  stage: string;
  loaded: number;
  total: number;
}

export interface OcrReady {
  type: "ready";
}

export interface OcrReadResult {
  type: "read-result";
  results: Array<{ index: number; q: number; literal: string | null }>;
}

export interface OcrError {
  type: "ocr-error";
  detail: string;
}

export type OcrResponse = OcrProgress | OcrReady | OcrReadResult | OcrError;

const ctx = self as unknown as DedicatedWorkerGlobalScope;

let processor: any = null;
let model: any = null;
let tokenizer: any = null;
let rawImageCtor: any = null;

async function loadModel(modelRoot: string, onProgress: (stage: string, loaded: number, total: number) => void): Promise<void> {
  const { env, AutoProcessor, AutoTokenizer, AutoModelForVision2Seq, RawImage } = await import(
    "@huggingface/transformers"
  );
  rawImageCtor = RawImage;
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  env.localModelPath = `${modelRoot}/`;
  const wasmEnv = env.backends?.onnx?.wasm;
  if (wasmEnv) {
    wasmEnv.wasmPaths = "/ort/";
    // single-threaded WASM in workers avoids cross-origin worker constraints
    wasmEnv.numThreads = 1;
  }
  const MODEL = "Xenova/trocr-small-handwritten";
  onProgress("tokenizer", 0, 0);
  tokenizer = await AutoTokenizer.from_pretrained(MODEL);
  onProgress("model", 0, 1);
  processor = await AutoProcessor.from_pretrained(MODEL, {
    progress_callback: (p: { status?: string; loaded?: number; total?: number; file?: string }) => {
      if (p?.status === "progress" && typeof p.loaded === "number" && typeof p.total === "number") {
        onProgress(p.file ?? "model", p.loaded, p.total);
      }
    },
  });
  model = await AutoModelForVision2Seq.from_pretrained(MODEL, {
    dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
    progress_callback: (p: { status?: string; loaded?: number; total?: number; file?: string }) => {
      if (p?.status === "progress" && typeof p.loaded === "number" && typeof p.total === "number") {
        onProgress(p.file ?? "model", p.loaded, p.total);
      }
    },
  });
}

function grayToPngSource(gray: Float32Array, w: number, h: number): { data: Uint8ClampedArray; width: number; height: number } {
  // normalise on local paper white and pad to square with paper white
  let white = 0;
  for (let i = 0; i < gray.length; i++) if (gray[i] > white) white = gray[i];
  white = Math.max(0.55, Math.min(1, white));
  const norm = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = Math.max(0, Math.min(1, gray[i] / white));
    const px = Math.round(v * 255);
    norm[i * 4] = px;
    norm[i * 4 + 1] = px;
    norm[i * 4 + 2] = px;
    norm[i * 4 + 3] = 255;
  }
  // pad to square (TrOCR prefers square-ish inputs; spike measures both)
  const side = Math.max(w, h);
  const out = new Uint8ClampedArray(side * side * 4).fill(255);
  const offX = Math.floor((side - w) / 2);
  const offY = Math.floor((side - h) / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = ((y + offY) * side + (x + offX)) * 4;
      out[d] = norm[s];
      out[d + 1] = norm[s + 1];
      out[d + 2] = norm[s + 2];
      out[d + 3] = 255;
    }
  }
  return { data: out, width: side, height: side };
}

async function readCrops(crops: Array<{ index: number; q: number; w: number; h: number; gray: Float32Array }>): Promise<Array<{ index: number; q: number; literal: string | null }>> {
  if (!model || !processor) throw new Error("model not loaded");
  const results: Array<{ index: number; q: number; literal: string | null }> = [];
  for (const crop of crops) {
    const src = grayToPngSource(crop.gray, crop.w, crop.h);
    const image = new rawImageCtor(src.data, src.width, src.height, 4);
    const procOut = await processor(image);
    const gen = await model.generate(procOut, { max_new_tokens: 12 });
    // ids are a 1×N tensor; strip specials (greedy literal, D-10)
    const ids: number[] = gen.tolist ? gen.tolist()[0] : Array.from(gen.data as Float32Array).map((v) => Math.round(v));
    const literal: string = tokenizer.decode(ids, { skip_special_tokens: true });
    results.push({ index: crop.index, q: crop.q, literal: literal.trim() === "" ? null : literal });
  }
  return results;
}

ctx.onmessage = async (ev: MessageEvent<OcrRequest>) => {
  const req = ev.data;
  try {
    if (req.type === "load") {
      await loadModel(req.modelRoot, (stage, loaded, total) => {
        ctx.postMessage({ type: "progress", stage, loaded, total } satisfies OcrProgress);
      });
      ctx.postMessage({ type: "ready" } satisfies OcrResponse);
    } else if (req.type === "read") {
      const results = await readCrops(req.crops);
      ctx.postMessage({ type: "read-result", results } satisfies OcrResponse);
    }
  } catch (e) {
    ctx.postMessage({ type: "ocr-error", detail: String((e as Error)?.message ?? e) } satisfies OcrResponse);
  }
};
