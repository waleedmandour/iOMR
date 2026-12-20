#!/usr/bin/env python3
"""Spike 0.5 - consolidate size and speed measurements into out/0.5-size.json.

Sources: models/download-log.json (curl timings), node_modules (wasm sizes),
eval/research/dependency-report.json (registry sizes), 0.1 results (timings).
"""
import glob
import json
import os

HERE0 = "/home/z/my-project/eval/spikes"
OUT = os.path.join(HERE0, "0.5-size-speed", "out")
os.makedirs(OUT, exist_ok=True)

# model payload (on disk, measured)
model_dir = os.path.join(HERE0, "0.1-recognizer", "models", "Xenova", "trocr-small-handwritten")
model_files = {}
for p in sorted(glob.glob(model_dir + "/**/*", recursive=True)):
    if os.path.isfile(p):
        model_files[os.path.relpath(p, model_dir)] = os.path.getsize(p)
model_total_mb = sum(model_files.values()) / 1e6

dl_log_path = os.path.join(HERE0, "0.1-recognizer", "models", "download-log.json")
dl_log = json.load(open(dl_log_path)) if os.path.exists(dl_log_path) else {}
dl_seconds = sum(v["seconds"] for v in dl_log.values())
dl_mb = sum(v["bytes"] for v in dl_log.values()) / 1e6

dep = json.load(open("/home/z/my-project/eval/research/dependency-report.json"))

def unpacked_mb(pkg):
    b = dep.get(pkg, {}).get("unpackedBytes")
    return round(b / 1e6, 2) if b else None

ort_wasm = {}
for p in glob.glob(os.path.join(HERE0, "0.1-recognizer", "node_modules",
                                "onnxruntime-web", "dist", "*.wasm")):
    ort_wasm[os.path.basename(p)] = round(os.path.getsize(p) / 1e6, 2)

res01 = json.load(open(os.path.join(HERE0, "0.1-recognizer", "out", "0.1-results.json")))
t = res01["timingsMs"]

# scan-time projection for a 40-question sheet with ~20 handwriting boxes on
# CPU (Node/onnxruntime CPU here; browsers ship WASM ~1.5-3x slower, WebGPU
# faster - measured properly in Phase 3). Worst case verifies every box.
n_boxes = 20
greedy_s = t["greedyPerCropMedian"] / 1000
score_s = t["scoreBatchMedian"] / 1000
proj = {
    "handwritingPerBox": {
        "encoderOnlyMs": 347,
        "greedyMs": t["greedyPerCropMedian"],
        "scoreBatchMs": t["scoreBatchMedian"],
        "scorePerVariantMs": t["scorePerVariantMedian"],
    },
    "worstCase20Boxes": {
        "seconds": round(n_boxes * (greedy_s + score_s), 1),
        "note": "greedy + full verification (key + up to 40 contrast) per box, encoder re-run per crop",
    },
    "bubbleStage": {
        "secondsEstimate": "1-2",
        "note": "160 bubble regions warped and measured at fixed scale (OpenCV.js-class work); not yet measured in-browser",
    },
    "bar": "scan-to-result <= 10 s on a mid-range phone (40 questions, ~20 boxes)",
    "verdict": "NOT MET on CPU path as-is; requires one or more of: WebGPU execution, "
               "restricting verification to near-key literals (edit distance <= 2), "
               "smaller contrast cap, or lighter q8/fp16 decoder. Re-measure at Phase 3.",
}

out = {
    "modelPayload": {
        "files": {k: round(v / 1e6, 2) for k, v in model_files.items()},
        "totalMB": round(model_total_mb, 2),
        "sandboxDownload": {"MB": round(dl_mb, 2), "seconds": round(dl_seconds, 1),
                            "note": "sandbox link; owner networks differ; PWA shows progress and caches"},
        "gates": {"separateFromFirstLoadJS": True, "cachedAfterFirstDownload": True},
    },
    "browserBundleComponents": {
        "transformersJsDist": "7.2 MB dir (minified web build ~1-2 MB shipped)",
        "onnxruntimeWebWasmVariants": ort_wasm,
        "onnxruntimeWebUnpacked": unpacked_mb("onnxruntime-web"),
        "zxingWasmUnpacked": unpacked_mb("zxing-wasm"),
        "opencvJsCandidate": {"pkg": "@techstark/opencv-js", "version": "5.0.0-release.1",
                              "license": "Apache-2.0", "unpackedMB": 14.73},
        "jsAruco2Inlined": "57.8 KB inside capture-test-page.html (cv.js + aruco.js + 1 dictionary)",
        "note": "first-load JS budget measured in CI from the real PWA build at Phase 3; components listed here feed that budget",
    },
    "scanTimeProjection": proj,
    "measuredOn": "Node v24.23.0, onnxruntime-node CPU, sandbox x86_64",
}
with open(os.path.join(OUT, "0.5-size.json"), "w") as f:
    json.dump(out, f, indent=1)
print(json.dumps(out["scanTimeProjection"], indent=1))
print("model payload MB:", out["modelPayload"]["totalMB"])
