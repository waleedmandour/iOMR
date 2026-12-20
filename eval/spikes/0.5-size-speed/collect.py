#!/usr/bin/env python3
"""Spike 0.5 - consolidate size and speed measurements into out/0.5-size.json.

Sources: models/download-log.json + manifest.json (curl timings, sha256),
node_modules (wasm sizes), eval/research/dependency-report.json (registry
sizes), 0.1 results (timings). Paths derive from this file's location so the
script runs on any clone (review H-05).
"""
import glob
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SPIKES = os.path.dirname(HERE)          # eval/spikes
REPO = os.path.dirname(SPIKES)          # repo root
OUT = os.path.join(HERE, "out")
os.makedirs(OUT, exist_ok=True)

# model payload (on disk, measured)
model_dir = os.path.join(SPIKES, "0.1-recognizer", "models", "Xenova", "trocr-small-handwritten")
model_files = {}
for p in sorted(glob.glob(model_dir + "/**/*", recursive=True)):
    if os.path.isfile(p):
        model_files[os.path.relpath(p, model_dir)] = os.path.getsize(p)
model_total_mb = sum(model_files.values()) / 1e6

dl_log_path = os.path.join(SPIKES, "0.1-recognizer", "models", "download-log.json")
dl_log = json.load(open(dl_log_path)) if os.path.exists(dl_log_path) else {}
dl_seconds = sum(v["seconds"] for v in dl_log.values())
dl_mb = sum(v["bytes"] for v in dl_log.values()) / 1e6

dep = json.load(open(os.path.join(REPO, "eval", "research", "dependency-report.json")))

def unpacked_mb(pkg):
    b = dep.get(pkg, {}).get("unpackedBytes")
    return round(b / 1e6, 2) if b else None

ort_wasm = {}
for p in glob.glob(os.path.join(SPIKES, "0.1-recognizer", "node_modules",
                                "onnxruntime-web", "dist", "*.wasm")):
    ort_wasm[os.path.basename(p)] = round(os.path.getsize(p) / 1e6, 2)

res01 = json.load(open(os.path.join(SPIKES, "0.1-recognizer", "out", "0.1-results.json")))
t = res01["timingsMs"]

# scan-time projection. PRODUCT target workload (40 questions, ~20 handwriting
# boxes) vs the validated fixture v3 (260 bubbles, 2 boxes) - both stated so
# the benchmark and the layout fixture can no longer drift apart (review
# H-04.2). Bubble reading is a single page-level warp (or direct sample-point
# projection) - ~260 inner-disc samples cost single-digit ms in JS
# TypedArrays, not the old "1-2 s" region-warp estimate.
n_boxes_product = 20
greedy_s = t["greedyPerCropMedian"] / 1000
score_s = t["scoreBatchMedian"] / 1000
proj = {
    "handwritingPerBox": {
        "greedyMs": t["greedyPerCropMedian"],
        "scoreBatchMs": t["scoreBatchMedian"],
        "scorePerVariantMs": t["scorePerVariantMedian"],
        "note": "encoder runs once per crop in the harness; batch memory >= 182 MB per call (review H-04.1) - N-best verification is the planned fix",
    },
    "worstCase20Boxes": {
        "seconds": round(n_boxes_product * (greedy_s + score_s), 1),
        "note": "PRODUCT workload: greedy + full verification (key + up to 40 contrast) per box, CPU. Fixture v3 itself has 2 boxes (~2.3 s at these medians).",
    },
    "bubbleStage": {
        "secondsEstimate": "<0.2",
        "note": "260 bubbles: one page-level homography + direct inner-disc sampling (no per-region warps); not yet measured in-browser",
    },
    "bar": "scan-to-result <= 10 s on a mid-range phone (product workload)",
    "verdict": "NOT MET on CPU path as-is; requires one or more of: adaptive verification "
               "(N-best instead of 40-contrast batches), review-first UX (default), "
               "WebGPU (measured toggle only), or lighter q8/fp16 decoder. Re-measure at Phase 3.",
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
                              "license": "Apache-2.0", "unpackedMB": 14.73,
                              "note": "UNVERIFIED: not in dependency-report.json yet - fetch and audit before pinning (review H-05.5)"},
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
