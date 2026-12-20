#!/usr/bin/env python3
"""Download the q8 ONNX build of Xenova/trocr-small-handwritten for offline use
by transformers.js (eval/spikes/0.1-recognizer). Caches into ./models/."""
import json, os, subprocess, sys, time

BASE = os.path.dirname(os.path.abspath(__file__))
DEST = os.path.join(BASE, "models", "Xenova", "trocr-small-handwritten")
os.makedirs(os.path.join(DEST, "onnx"), exist_ok=True)

FILES = [
    "config.json",
    "preprocessor_config.json",
    "tokenizer_config.json",
    "special_tokens_map.json",
    "sentencepiece.bpe.model",
    "onnx/encoder_model_quantized.onnx",
    "onnx/decoder_model_merged_quantized.onnx",
]

results = {}
for rel in FILES:
    url = f"https://huggingface.co/Xenova/trocr-small-handwritten/resolve/main/{rel}"
    out = os.path.join(DEST, rel.replace("/", "_").replace("onnx_", "onnx/"))
    out = os.path.join(DEST, rel)
    t0 = time.time()
    code = subprocess.call(["curl", "-sL", "--fail", "--max-time", "600", "-o", out, url])
    dt = time.time() - t0
    size = os.path.getsize(out) if os.path.exists(out) else 0
    results[rel] = {"http": code, "bytes": size, "seconds": round(dt, 1)}
    print(f"{code} {rel:45s} {size/1e6:8.2f} MB in {dt:6.1f}s", flush=True)

with open(os.path.join(BASE, "models", "download-log.json"), "w") as f:
    json.dump(results, f, indent=2)
total_mb = sum(r["bytes"] for r in results.values()) / 1e6
total_s = sum(r["seconds"] for r in results.values())
print(f"TOTAL {total_mb:.2f} MB in {total_s:.1f}s")
sys.exit(0 if all(r["http"] == 0 and r["bytes"] > 0 for r in results.values()) else 1)
