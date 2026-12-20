#!/usr/bin/env python3
"""Download the q8 ONNX build of Xenova/trocr-small-handwritten for offline use
by transformers.js (eval/spikes/0.1-recognizer). Caches into ./models/.

Review C-05 fixes:
- tokenizer.json + generation_config.json added (AutoTokenizer needs the fast
  tokenizer JSON; without it harness.mjs crashes on a clean machine);
- URLs pinned to the exact commit SHA recorded in eval/research/hf-trocr.json
  (resolve/main is mutable and can silently change weights between runs);
- writes models/manifest.json with {filename: {sha256, bytes, revision}};
  harness.mjs verifies it at startup; --verify re-checks without downloading.
"""
import hashlib
import json
import os
import subprocess
import sys
import time

BASE = os.path.dirname(os.path.abspath(__file__))
REPO = "Xenova/trocr-small-handwritten"
DEST = os.path.join(BASE, "models", "Xenova", "trocr-small-handwritten")
with open(os.path.join(BASE, "..", "..", "research", "hf-trocr.json")) as f:
    REVISION = json.load(f)["sha"]

FILES = [
    "config.json",
    "generation_config.json",
    "preprocessor_config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "special_tokens_map.json",
    "sentencepiece.bpe.model",
    "onnx/encoder_model_quantized.onnx",
    "onnx/decoder_model_merged_quantized.onnx",
]


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify():
    man_path = os.path.join(BASE, "models", "manifest.json")
    if not os.path.exists(man_path):
        print("no models/manifest.json - run download-model.py first")
        return 1
    man = json.load(open(man_path))
    ok = True
    for rel, meta in sorted(man.items()):
        p = os.path.join(DEST, rel)
        if not os.path.exists(p):
            print(f"MISSING {rel}")
            ok = False
        elif sha256(p) != meta["sha256"]:
            print(f"HASH MISMATCH {rel}")
            ok = False
    print("verify:", "OK" if ok else "FAILED", f"({len(man)} files, revision {meta.get('revision', '?')[:12]})")
    return 0 if ok else 1


def download():
    os.makedirs(os.path.join(DEST, "onnx"), exist_ok=True)
    results = {}
    for rel in FILES:
        url = f"https://huggingface.co/{REPO}/resolve/{REVISION}/{rel}"
        out = os.path.join(DEST, rel)
        t0 = time.time()
        code = subprocess.call(["curl", "-sL", "--fail", "--max-time", "600", "-o", out, url])
        dt = time.time() - t0
        size = os.path.getsize(out) if os.path.exists(out) else 0
        results[rel] = {"http": code, "bytes": size, "seconds": round(dt, 1)}
        print(f"{code} {rel:45s} {size/1e6:8.2f} MB in {dt:6.1f}s", flush=True)

    manifest = {}
    for rel in FILES:
        p = os.path.join(DEST, rel)
        if os.path.exists(p):
            manifest[rel] = {"sha256": sha256(p), "bytes": os.path.getsize(p), "revision": REVISION}
    with open(os.path.join(BASE, "models", "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1, sort_keys=True)
    with open(os.path.join(BASE, "models", "download-log.json"), "w") as f:
        json.dump(results, f, indent=2)
    total_mb = sum(r["bytes"] for r in results.values()) / 1e6
    print(f"TOTAL {total_mb:.2f} MB | pinned revision {REVISION[:12]}")
    ok = all(r["http"] == 0 and r["bytes"] > 0 for r in results.values())
    print("download:", "OK" if ok else "FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(verify() if "--verify" in sys.argv else download())
