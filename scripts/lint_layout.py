#!/usr/bin/env python3
"""Layout-contract linter (docs/LAYOUT-CONTRACT.md): runs check_layout() for
every paper format and prints the manifest element counts. Fails on any
violation (audit C-03/H-08: page overflow, quiet-zone breaches, ink inside
bubble measurement windows)."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "eval", "spikes", "0.4-layout"))

from build_sheet import PAPERS, build_manifest  # noqa: E402

fail = 0
for name, p in PAPERS.items():
    try:
        m = build_manifest(p)
        n_q = sum(1 for b in m["bubbles"] if b["kind"] == "question")
        n_d = len(m["bubbles"]) - n_q
        print(f"{name}: OK  ({m['page']['paper']} {p['w']:.0f}x{p['h']:.0f} mm, "
              f"{n_q} question + {n_d} digit bubbles, {len(m['textBoxes'])} boxes, "
              f"layoutHash {m['layoutHash'][:12]}…)")
    except AssertionError as e:
        print(f"{name}: LAYOUT VIOLATION: {e}")
        fail += 1
print("layout lint:", "OK" if not fail else f"{fail} violation(s)")
sys.exit(1 if fail else 0)
