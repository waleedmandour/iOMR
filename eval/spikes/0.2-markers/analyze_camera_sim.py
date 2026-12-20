#!/usr/bin/env python3
"""Aggregate camera-sim v2 detection results (audit Stage A item 2):
all-4 rate per (size, background family) + corner-error stats on the
recovered truth centres. Reads out/camera-sim/{scenes,results}.json."""
import json
import os
from collections import defaultdict

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.join(HERE, "out", "camera-sim")
scenes = {s["file"]: s for s in json.load(open(os.path.join(SIM, "scenes.json")))["scenes"]}
results = {r["file"]: r for r in json.load(open(os.path.join(SIM, "results.json")))}

by_cell = defaultdict(lambda: {"n": 0, "all4": 0, "errs": [], "found_ids": set()})
for f, s in scenes.items():
    r = results.get(f)
    found = {m["id"]: m["center"] for m in r["markers"]} if r else {}
    n_ok = sum(1 for cid in s["corner_ids"] if cid in found)
    cell = by_cell[(s["size_mm"], s["family"])]
    cell["n"] += 1
    cell["all4"] += n_ok == 4
    cell["found_ids"].update(found.keys())
    for cid, (tx, ty) in zip(s["corner_ids"], s["centers_det_px"]):
        if cid in found and not any(cid == i and np.hypot(found[i][0] - tx, found[i][1] - ty) > 80
                                    for i in found):
            fx, fy = found[cid]
            cell["errs"].append(float(np.hypot(fx - tx, fy - ty) / s["pxmm_det"]))

print("camera-sim v2 (desk backgrounds, rotation+shear+lighting, short-edge 1200):")
tot_n = tot_all4 = 0
for (size, family), c in sorted(by_cell.items()):
    errs = np.array(c["errs"]) if c["errs"] else np.array([np.nan])
    print(f"  {int(size):2d} mm {family:7s}: all4 {c['all4']}/{c['n']}"
          f" ({100 * c['all4'] / c['n']:.1f}%)  corner err mm: median {np.nanmedian(errs):.3f}"
          f" p95 {np.nanpercentile(errs, 95):.3f} max {np.nanmax(errs):.3f}")
    tot_n += c["n"]
    tot_all4 += c["all4"]
extra_ids = sorted(set().union(*[c["found_ids"] for c in by_cell.values()]) - {0, 1, 2, 3})
print(f"TOTAL: {tot_all4}/{tot_n} ({100 * tot_all4 / tot_n:.1f}%)  phantom ids seen: {extra_ids or 'none'}")
