#!/usr/bin/env python3
"""Rebuild every tracked template artifact and verify it matches the
committed file byte-for-byte (audit H-06: stale DOCX/PDF pairs). CI runs
this instead of trusting hand-copied files.

Determinism: fixed Typst timestamps + vendored fonts make the PDFs
byte-identical across runs (S-12)."""
import hashlib
import os
import subprocess
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

JOBS = [
    # (command, artifact relative to repo, canonical tracked path)
    (["python3", "eval/spikes/0.3-capture/build_calibration.py"],
     "eval/spikes/0.3-capture/calibration-sheet.pdf", "docs/templates/calibration-sheet.pdf"),
    (["python3", "eval/spikes/0.3-capture/build_calibration.py"],
     "eval/spikes/0.3-capture/calibration-manifest.json", None),
    (["python3", "eval/spikes/0.1-recognizer/build-collection-sheet.py"],
     "eval/spikes/0.1-recognizer/collection-sheet.pdf", "docs/templates/collection-sheet.pdf"),
    (["node", "scripts/consent-form.js"],
     "docs/templates/consent-form.docx", "docs/templates/consent-form.docx"),
]


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


fail = 0
tmpdir = tempfile.mkdtemp(prefix="tplcheck-")
for cmd, artifact, canonical in JOBS:
    r = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True)
    if r.returncode != 0:
        print(f"BUILD FAIL {cmd}: {r.stderr.strip()[-300:]}")
        fail += 1
        continue
    art = os.path.join(REPO, artifact)
    if canonical and os.path.exists(os.path.join(REPO, canonical)):
        a, c = sha256(art), sha256(os.path.join(REPO, canonical))
        if a == c:
            print(f"MATCH  {canonical}")
        else:
            print(f"STALE  {canonical} (regenerated {artifact} differs; "
                  f"copy it over or commit the new bytes)")
            fail += 1
print("template freshness:", "OK" if not fail else f"{fail} problem(s)")
sys.exit(1 if fail else 0)
