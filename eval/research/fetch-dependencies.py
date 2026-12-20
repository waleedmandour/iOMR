#!/usr/bin/env python3
"""Rule 1 of the master prompt: verify before you pin.
Queries npm and crates.io registries for the exact version and licence of every
dependency named in the master prompt, and writes eval/research/dependency-report.json.
Run with -I (reads only registry data)."""
import json, subprocess, time

UA = "ielts-omr-spike/0.1 (dependency licence research)"

NPM_PKGS = [
    "react", "react-dom", "typescript", "tailwindcss", "vite", "vite-plugin-pwa",
    "zod", "vitest", "fast-check", "@huggingface/transformers", "onnxruntime-web",
    "zxing-wasm", "js-aruco2", "eslint", "prettier", "pngjs",
]
CRATES = ["tauri", "typst", "typst-as-lib"]

def get_json(url, ua=UA):
    r = subprocess.run(["curl", "-sL", "--fail", "--max-time", "20", "-H", f"User-Agent: {ua}", url],
                       capture_output=True, text=True)
    return json.loads(r.stdout) if r.returncode == 0 else None

report = {}

for pkg in NPM_PKGS:
    d = get_json(f"https://registry.npmjs.org/{pkg.replace('/', '%2f')}")
    if not d:
        report[pkg] = {"error": "registry fetch failed"}
        continue
    latest = d.get("dist-tags", {}).get("latest")
    v = d.get("versions", {}).get(latest, {})
    report[pkg] = {
        "registry": "npm",
        "version": latest,
        "license": v.get("license"),
        "unpackedBytes": v.get("dist", {}).get("unpackedSize"),
        "publishedAt": d.get("time", {}).get(latest),
        "homepage": d.get("homepage", ""),
        "url": f"https://www.npmjs.com/package/{pkg}/v/{latest}",
    }
    print(f"npm  {pkg:32s} {latest:12s} {report[pkg]['license']}  "
          f"({(report[pkg]['unpackedBytes'] or 0)/1e6:.2f} MB unpacked, published {report[pkg]['publishedAt'][:10] if report[pkg]['publishedAt'] else '?'})", flush=True)

for crate in CRATES:
    d = get_json(f"https://crates.io/api/v1/crates/{crate}")
    if not d:
        report[crate] = {"error": "registry fetch failed"}
        continue
    c = d["crate"]
    report[crate] = {
        "registry": "crates.io",
        "version": c.get("max_stable_version") or c.get("newest_version"),
        "license": None,
        "updated": c.get("updated_at", "")[:10],
        "url": f"https://crates.io/crates/{crate}",
        "repository": c.get("repository"),
    }
    print(f"crate {crate:32s} {report[crate]['version']:12s} updated {report[crate]['updated']}", flush=True)
    time.sleep(1.5)  # crates.io rate limit

# crates.io list endpoint gives license per version
d = get_json("https://crates.io/api/v1/crates/tauri/versions")
if d:
    top = max(d["versions"], key=lambda v: v.get("created_at", ""))
    report["tauri"]["license"] = top.get("license")
    report["tauri"]["version"] = top.get("num")
    print(f"crate tauri licence: {top.get('license')}")
time.sleep(1.5)
d = get_json("https://crates.io/api/v1/crates/typst-as-lib/versions")
if d:
    top = max(d["versions"], key=lambda v: v.get("created_at", ""))
    report["typst-as-lib"]["license"] = top.get("license")
    report["typst-as-lib"]["version"] = top.get("num")
    print(f"crate typst-as-lib licence: {top.get('license')}")
time.sleep(1.5)
d = get_json("https://crates.io/api/v1/crates/typst/versions")
if d:
    top = max(d["versions"], key=lambda v: v.get("created_at", ""))
    report["typst"]["license"] = top.get("license")
    report["typst"]["version"] = top.get("num")
    print(f"crate typst licence: {top.get('license')}")

import os
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "dependency-report.json"), "w") as f:
    json.dump(report, f, indent=2)
print("written -> eval/research/dependency-report.json")
