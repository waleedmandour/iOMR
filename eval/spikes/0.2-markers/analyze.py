#!/usr/bin/env python3
"""Spike 0.2 - aggregate detection results (js-aruco2 + cv2 reference) into
per-configuration tables and a comparison; writes out/summary-0.2.json."""
import json
import os
from collections import defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
scenes = {s["file"]: s for s in json.load(open(os.path.join(OUT, "scenes.json")))["scenes"]}
aruco = {r["file"]: r for r in json.load(open(os.path.join(OUT, "results-aruco.json")))}

def agg(det_results, label):
    """all-4 detection rate + corner error + px/mm error per configuration."""
    by_cfg = defaultdict(list)
    for f, s in scenes.items():
        r = det_results.get(f)
        found = {m["id"]: m["center"] for m in r["markers"]} if r else {}
        n_ok = sum(1 for cid in s["corner_ids"] if cid in found)
        persp = s["aug"] in ("perspective", "hard")
        # corner-error stats only valid where truth is unwrapped
        errs_mm = []
        for cid, (tx, ty) in zip(s["corner_ids"], s["centers_det_px"]):
            if cid in found and not persp:
                fx, fy = found[cid]
                errs_mm.append(float(np.hypot(fx - tx, fy - ty) / s["pxmm_det"]))
        # px/mm estimate from marker geometry
        pxmm_err = None
        c = [found.get(cid) for cid in s["corner_ids"]]
        if all(v is not None for v in c):
            # expected pair distances in mm
            w_mm, h_mm = 210.0 - 2 * (12.0 + s["size_mm"] / 2.0), 297.0 - 2 * (12.0 + s["size_mm"] / 2.0)
            d_expected = np.array([w_mm, w_mm, h_mm, h_mm, 1.0])
            (tl, tr, br, bl) = [np.array(v) for v in c]
            d_px = np.array([np.linalg.norm(tr - tl), np.linalg.norm(bl - tl) * 0 + np.linalg.norm(br - tr),
                             np.linalg.norm(bl - tl), np.linalg.norm(br - bl),
                             np.linalg.norm(tr - bl)])
            # top, top2, left, bottom, diagonal — recompute properly:
            d_px = np.array([np.linalg.norm(tr - tl), np.linalg.norm(br - tr),
                             np.linalg.norm(bl - tl), np.linalg.norm(br - bl),
                             np.linalg.norm(tr - bl)])
            d_exp = np.array([w_mm, w_mm, h_mm, h_mm, np.hypot(w_mm, h_mm)])
            est = float(np.sum(d_px * d_exp) / np.sum(d_exp ** 2))
            pxmm_err = abs(est - s["pxmm_det"]) / s["pxmm_det"]
        by_cfg[(s["dict"], s["size_mm"], s["aug"], s["res_pxmm_full"])].append(
            {"n_ok": n_ok, "errs": errs_mm, "pxmm_err": pxmm_err})
    rows = []
    for (d, size, aug, res), items in sorted(by_cfg.items()):
        all4 = sum(1 for i in items if i["n_ok"] == 4)
        errs = [e for i in items for e in i["errs"]]
        pe = [i["pxmm_err"] for i in items if i["pxmm_err"] is not None]
        rows.append({
            "dict": d, "size_mm": size, "aug": aug, "res_pxmm_full": res, "n": len(items),
            "all4_rate": round(all4 / len(items), 4),
            "marker_err_mm_median": round(float(np.median(errs)), 3) if errs else None,
            "marker_err_mm_p95": round(float(np.percentile(errs, 95)), 3) if errs else None,
            "pxmm_est_err_pct_median": round(float(np.median(pe)) * 100, 3) if pe else None,
        })
    return rows

aruco_rows = agg(aruco, "js-aruco2")
with open(os.path.join(OUT, "summary-aruco.json"), "w") as f:
    json.dump(aruco_rows, f, indent=1)

# compact views -----------------------------------------------------------
def pivot(rows, key):
    out = defaultdict(dict)
    for r in rows:
        out[r[key]][(r["size_mm"], r["res_pxmm_full"])] = r["all4_rate"]
    return out

print("=== js-aruco2 all-4 detection rate by (size_mm, res_pxmm_full) per aug ===")
for aug in ("clean", "perspective", "blur", "noise", "jpeg60", "hard"):
    rows = [r for r in aruco_rows if r["aug"] == aug]
    tot = np.mean([r["all4_rate"] for r in rows])
    worst = min(rows, key=lambda r: r["all4_rate"])
    print(f"{aug:12s} mean={tot:.3f}  worst: size{worst['size_mm']}mm@{worst['res_pxmm_full']}px/mm -> {worst['all4_rate']:.2f}")

print("\n=== worst configs overall (js-aruco2) ===")
for r in sorted(aruco_rows, key=lambda r: r["all4_rate"])[:10]:
    print(f"{r['dict']:16s} size={r['size_mm']}mm res={r['res_pxmm_full']} aug={r['aug']:12s} rate={r['all4_rate']:.2f} "
          f"err_med={r['marker_err_mm_median']}pxmm_err%={r['pxmm_est_err_pct_median']}")

print("\n=== overall by dict/size (all augs, all res) ===")
by_ds = defaultdict(list)
for r in aruco_rows:
    by_ds[(r["dict"], r["size_mm"])].append(r["all4_rate"])
for k in sorted(by_ds):
    print(f"{k[0]:16s} size={k[1]:2d}mm  mean all4 rate={np.mean(by_ds[k]):.4f}")

print("\n=== corner error mm (non-perspective, js-aruco2) ===")
errs_all = [r["marker_err_mm_median"] for r in aruco_rows if r["marker_err_mm_median"] is not None]
p95s = [r["marker_err_mm_p95"] for r in aruco_rows if r["marker_err_mm_p95"] is not None]
print(f"median of medians={np.median(errs_all):.3f}  worst median={max(errs_all):.3f}  worst p95={max(p95s):.3f}")

print("\n=== px/mm estimation error % (js-aruco2, all-4 scenes) ===")
pe = [r["pxmm_est_err_pct_median"] for r in aruco_rows if r["pxmm_est_err_pct_median"] is not None]
print(f"median={np.median(pe):.3f}%  p95={np.percentile(pe, 95):.3f}%  max={max(pe):.3f}%")
