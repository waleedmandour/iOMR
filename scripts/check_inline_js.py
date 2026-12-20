#!/usr/bin/env python3
"""Syntax-check every inline <script> of the shipped HTML pages and every
JS entry file. Added after the audit (C-01): one stray `});` shipped a
capture page whose entire script block never ran, while the Node validator
( a re-implementation) kept reporting PASS.
"""
import os
import re
import subprocess
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML_TARGETS = [
    "eval/spikes/0.3-capture/capture-page-template.html",
    "eval/spikes/0.3-capture/capture-test-page.html",
]
JS_TARGETS = [
    "eval/spikes/0.1-recognizer/harness.mjs",
    "eval/spikes/0.2-markers/export_dicts.js",
    "eval/spikes/0.2-markers/detect.js",
    "eval/spikes/0.2-markers/detect_sweep.js",
    "eval/spikes/0.2-markers/selftest.js",
    "eval/spikes/0.3-capture/build-page.js",
    "eval/spikes/0.3-capture/validate-page.js",
    "scripts/consent-form.js",
    "scripts/e2e-capture.mjs",
]

fail = 0
checked = 0
for rel in HTML_TARGETS:
    html = open(os.path.join(REPO, rel), encoding="utf-8").read()
    for i, m in enumerate(re.finditer(r"<script\b[^>]*>([\s\S]*?)</script>", html, re.I)):
        code = m.group(1)
        if not code.strip():
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
            f.write(code)
            tmp = f.name
        r = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
        os.unlink(tmp)
        checked += 1
        if r.returncode != 0:
            fail += 1
            print(f"FAIL {rel} script#{i}: {r.stderr.strip()[:300]}")
for rel in JS_TARGETS:
    p = os.path.join(REPO, rel)
    if not os.path.exists(p):
        continue
    r = subprocess.run(["node", "--check", p], capture_output=True, text=True)
    checked += 1
    if r.returncode != 0:
        fail += 1
        print(f"FAIL {rel}: {r.stderr.strip()[:300]}")

print(f"inline/JS syntax check: {checked} targets, {fail} failures")
sys.exit(1 if fail else 0)
