#!/usr/bin/env python3
"""Spike 0.4 - layout round trip, stage 2: measure.

Pipeline under test (mirrors the student app): raster the Typst PDF at 300 DPI
-> find the four ArUco markers -> homography from sheet-mm to image-px ->
project every manifest region into the image -> measure the actual printed
geometry (bubble centroids, box baselines) -> error in millimetres against the
manifest. Bar: region centre error <= 0.3 mm.
"""
import json
import os

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
PAGE_W_MM, PAGE_H_MM = 210.0, 297.0
DICT_CV = cv2.aruco.DICT_ARUCO_MIP_36h12

manifest = json.load(open(os.path.join(OUT, "manifest.json")))
img = cv2.imread(os.path.join(OUT, "raster-1.png"), cv2.IMREAD_GRAYSCALE)
H_px, W_px = img.shape
pxmm_img = W_px / PAGE_W_MM
print(f"raster {W_px}x{H_px}  px/mm={pxmm_img:.4f}")

# --- 1. marker detection -----------------------------------------------------
det = cv2.aruco.ArucoDetector(cv2.aruco.getPredefinedDictionary(DICT_CV))
corners, ids, _ = det.detectMarkers(img)
found = {}
for c, i in zip(corners, ids.flatten()):
    found[int(i)] = c[0].mean(axis=0)  # centre in px
expected_ids = [m["id"] for m in manifest["markers"]]
assert set(found) == set(expected_ids), f"markers found: {sorted(found)}"

marker_err_mm = []
det_pts_px, true_pts_mm = [], []
for m in manifest["markers"]:
    cx, cy = m["center"]
    tp = np.array([cx * pxmm_img, cy * pxmm_img])
    dp = found[m["id"]]
    marker_err_mm.append(float(np.hypot(*(dp - tp)) / pxmm_img))
    det_pts_px.append(dp)
    true_pts_mm.append([cx, cy])
marker_err_mm = np.array(marker_err_mm)
print(f"marker centre error mm: median={np.median(marker_err_mm):.4f} "
      f"max={marker_err_mm.max():.4f}  per-marker={np.round(marker_err_mm, 3)}")

# --- 2. homography sheet-mm -> image-px --------------------------------------
Hmat, _ = cv2.findHomography(np.float32(true_pts_mm), np.float32(det_pts_px))

def mm_to_px(pt):
    v = Hmat @ np.array([pt[0], pt[1], 1.0])
    return v[:2] / v[2]

# --- 3. bubble centroid measurement ------------------------------------------
def bubble_centre(b, source, thr):
    cx, cy, r = b["cx"], b["cy"], b["r"]
    p = mm_to_px([cx, cy])
    rad = r * 1.6 * pxmm_img
    x0, x1 = int(p[0] - rad), int(p[0] + rad + 1)
    y0, y1 = int(p[1] - rad), int(p[1] + rad + 1)
    win = source[y0:y1, x0:x1]
    dark = np.argwhere(win < thr)
    if len(dark) < 6:
        return None
    ys, xs = dark[:, 0], dark[:, 1]
    return np.array([x0 + xs.mean(), y0 + ys.mean()]), p

def bubble_stats(source, thr, report_worst=False):
    errs = []
    missing = 0
    frac_empty, frac_filled = [], []
    worst = []
    for b in manifest["bubbles"]:
        got = bubble_centre(b, source, thr)
        if got is None:
            missing += 1
            continue
        meas, proj = got
        e = float(np.hypot(*(meas - proj)) / pxmm_img)
        errs.append(e)
        label = (f"{b['q']}{b['option']}" if b["kind"] == "question"
                 else f"{b['grid']}:c{b['col']}r{b['row']}")
        worst.append((e, label, "", b["filled"]))
        # dark fraction inside the inner disc (0.7 r) as the grader will sample
        p = mm_to_px([b["cx"], b["cy"]])
        rr = int(0.7 * b["r"] * pxmm_img)
        x0, y0 = int(p[0]) - rr, int(p[1]) - rr
        disc = source[y0:y0 + 2 * rr, x0:x0 + 2 * rr]
        yy, xx = np.ogrid[:disc.shape[0], :disc.shape[1]]
        mask = (yy - rr) ** 2 + (xx - rr) ** 2 <= rr ** 2
        vals = disc[mask]
        frac = float((vals < thr).mean()) if vals.size else -1
        (frac_filled if b["filled"] else frac_empty).append(frac)
    if report_worst:
        worst.sort(reverse=True)
        print("worst bubbles (err_mm, q, opt, filled):",
              [(round(e, 3), q, o, f) for e, q, o, f in worst[:6]])
    return np.array(errs), missing, np.array(frac_empty), np.array(frac_filled)

errs, missing, frac_e, frac_f = bubble_stats(img, 200, report_worst=True)
print(f"bubbles measured: {len(errs)}/{len(manifest['bubbles'])} (missing {missing})")
print(f"bubble centre error mm: median={np.median(errs):.4f} p95={np.percentile(errs, 95):.4f} max={errs.max():.4f}")

# --- 4. text box geometry measurement ----------------------------------------
# bands kept clear of the neighbouring rect border (baseline sits 1.5 mm above
# the bottom border; band half-width 1.2 mm keeps it out) and clear of the
# item-number label (x starts at +20 mm).
base_err, top_err = [], []
for t in manifest["textBoxes"]:
    x, y, w, h = t["rect"]
    by = t["baseline_y"]
    xa, xb = int((x + 20) * pxmm_img), int((x + w - 5) * pxmm_img)
    for target, collect, half in ((by, base_err, 1.2), (y, top_err, 1.2)):
        ya, yb = int((target - half) * pxmm_img), int((target + half) * pxmm_img)
        band = img[ya:yb, xa:xb]
        rowmean = band.mean(axis=1)
        dark_rows = np.argwhere(rowmean < 180).flatten()
        if len(dark_rows) == 0:
            collect.append(None)
            continue
        weights = 255.0 - rowmean[dark_rows]
        centre_rows = float((dark_rows * weights).sum() / weights.sum())
        collect.append(abs((ya + centre_rows) / pxmm_img - target))
base_err = np.array([e for e in base_err if e is not None], dtype=float)
top_err = np.array([e for e in top_err if e is not None], dtype=float)
print(f"baseline error mm: n={len(base_err)} median={np.median(base_err):.4f} max={base_err.max():.4f}")
print(f"box top-border error mm: n={len(top_err)} median={np.median(top_err):.4f} max={top_err.max():.4f}")

# --- 5. B/W photocopy simulation (binarise) ----------------------------------
copy_results = {}
for thr in (120, 150, 180, 210):
    bw = np.where(img > thr, 255, 0).astype(np.uint8)
    e2, m2, fe2, ff2 = bubble_stats(bw, 128)
    copy_results[thr] = {
        "missing": m2,
        "median_err_mm": float(np.median(e2)) if len(e2) else None,
        "max_err_mm": float(e2.max()) if len(e2) else None,
        "empty_dark_frac_mean": float(fe2.mean()) if len(fe2) else None,
        "filled_dark_frac_mean": float(ff2.mean()) if len(ff2) else None,
        "separation": float(ff2.mean() - fe2.mean()) if len(ff2) and len(fe2) else None,
    }
    print(f"photocopy thr={thr}: {copy_results[thr]}")

results = {
    "pxmm": pxmm_img,
    "marker_centre_err_mm": {"median": float(np.median(marker_err_mm)),
                             "max": float(marker_err_mm.max()),
                             "per_marker": marker_err_mm.tolist()},
    "bubble_centre_err_mm": {"median": float(np.median(errs)),
                             "p95": float(np.percentile(errs, 95)),
                             "max": float(errs.max()), "missing": missing},
    "baseline_err_mm": {"median": float(np.median(base_err)), "max": float(base_err.max())},
    "box_top_border_err_mm": {"median": float(np.median(top_err)), "max": float(top_err.max())},
    "bubble_dark_frac_raw": {"empty": float(frac_e.mean()), "filled": float(frac_f.mean()),
                             "min_filled": float(frac_f.min()), "max_empty": float(frac_e.max())},
    "photocopy_simulation": copy_results,
}
with open(os.path.join(OUT, "roundtrip-results.json"), "w") as f:
    json.dump(results, f, indent=1)
print("saved -> out/roundtrip-results.json")
