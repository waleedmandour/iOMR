#!/usr/bin/env python3
"""Spike 0.4 - layout round trip, stage 2: measure.

v3 (external audit 2026-12-20):
- takes the manifest path as an argument (A4 or Letter; page size comes from
  the manifest - no more hardcoded 210x297);
- geometry stats run on the synthetic raster (exact geometry check);
- NEW realistic-fill simulation (H-01): filled bubbles are re-drawn as
  imperfect human-like marks (random offset, rotation, partial coverage,
  pencil grays, hatch strokes) and the grader's inner-disc dark fractions are
  measured on THAT raster - the old solid-disc separation of 1.00 was
  tautological;
- decodes the printed QR and compares the 24-byte binary payload byte-exact.

Bar: region centre error <= 0.3 mm - honestly labelled PDF-to-RASTER layout
fidelity, not a print/scan claim (physical round is Stage B).
"""
import json
import os
import sys

import cv2
import numpy as np

from build_sheet import qr_payload  # same 24-byte payload format

HERE = os.path.dirname(os.path.abspath(__file__))
DICT_CV = cv2.aruco.DICT_ARUCO_MIP_36h12

man_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "out", "a4", "manifest.json")
outdir = os.path.dirname(man_path)
manifest = json.load(open(man_path))
img = cv2.imread(os.path.join(outdir, "raster-1.png"), cv2.IMREAD_GRAYSCALE)
img_bgr = cv2.imread(os.path.join(outdir, "raster-1.png"))
PAGE_W_MM = manifest["page"]["w"]
H_px, W_px = img.shape
pxmm_img = W_px / PAGE_W_MM
print(f"[{manifest['page']['paper']}] raster {W_px}x{H_px}  px/mm={pxmm_img:.4f}")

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

# --- 2b. printed QR verification ---------------------------------------------
# cv2.detectAndDecode mangles binary payloads (UTF-8 string), so the authored
# 24-byte payload is verified by SAMPLING the printed module matrix through
# the homography instead - decoder-independent (review C-06).
from build_sheet import qr_matrix  # noqa: E402  (same payload + matrix code)

decoded, _, _ = cv2.QRCodeDetector().detectAndDecode(img_bgr)
payload = qr_payload(manifest["layoutHash"])
expect_mat, qver = qr_matrix(payload)
qx, qy, qw, _ = manifest["qr"]["rect"]
qmod = qw / expect_mat.shape[0]
sampled = np.zeros_like(expect_mat)
for r in range(expect_mat.shape[0]):
    for c in range(expect_mat.shape[1]):
        p = mm_to_px([qx + (c + 0.5) * qmod, qy + (r + 0.5) * qmod])
        patch = img[int(p[1]) - 1:int(p[1]) + 2, int(p[0]) - 1:int(p[0]) + 2]
        sampled[r, c] = 1 if patch.mean() < 128 else 0
match = int((sampled == expect_mat).sum())
qr_ok = match == expect_mat.size
print(f"QR: v{qver}, {expect_mat.shape[0]} modules, 24 B binary payload; "
      f"module match {match}/{expect_mat.size} ({'byte-exact geometry' if qr_ok else 'MISMATCH'}) "
      f"[cv2 string decode: {len(decoded)} B - binary-mangled, informational only]")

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
        worst.append((e, label, b["filled"]))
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
        print("worst bubbles (err_mm, label, filled):",
              [(round(e, 3), q, f) for e, q, f in worst[:6]])
    return np.array(errs), missing, np.array(frac_empty), np.array(frac_filled)

errs, missing, frac_e, frac_f = bubble_stats(img, 200, report_worst=True)
print(f"bubbles measured: {len(errs)}/{len(manifest['bubbles'])} (missing {missing})")
print(f"bubble centre error mm: median={np.median(errs):.4f} p95={np.percentile(errs, 95):.4f} max={errs.max():.4f}")

# --- 4. text box geometry measurement ----------------------------------------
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

# --- 5. realistic-fill simulation (H-01) --------------------------------------
def realistic_fill(source, seed=42):
    """Replace synthetic solid discs with imperfect human-like marks."""
    rng = np.random.default_rng(seed)
    sim = source.copy()
    for b in manifest["bubbles"]:
        if not b["filled"]:
            continue
        p = mm_to_px([b["cx"], b["cy"]])
        rpx = b["r"] * pxmm_img
        cpx = (int(round(p[0])), int(round(p[1])))
        cv2.circle(sim, cpx, int(np.ceil(rpx * 1.12)), 255, -1)   # erase disc+ring
        cv2.circle(sim, cpx, int(round(rpx)), 30, 1)               # redraw ring
        cx = p[0] + rng.uniform(-0.3, 0.3) * pxmm_img              # off-centre mark
        cy = p[1] + rng.uniform(-0.3, 0.3) * pxmm_img
        ax = int(rpx * rng.uniform(0.55, 0.9))                     # partial coverage
        ay = int(rpx * rng.uniform(0.55, 0.9))
        cv2.ellipse(sim, (int(cx), int(cy)), (ax, ay), rng.uniform(0, 180),
                    0, 360, int(rng.uniform(60, 150)), -1)
        for _ in range(int(rng.integers(2, 5))):                   # hatch strokes
            a2 = rng.uniform(0, 180)
            ln = rpx * rng.uniform(1.2, 2.0)
            dx, dy = np.cos(np.deg2rad(a2)) * ln / 2, np.sin(np.deg2rad(a2)) * ln / 2
            cv2.line(sim, (int(cx - dx), int(cy - dy)), (int(cx + dx), int(cy + dy)),
                     int(rng.uniform(80, 180)), max(1, int(rng.uniform(2, 5))))
    return sim

sim = realistic_fill(img)
fill_sim = {}
for thr in (128, 150, 180):
    _, m3, fe3, ff3 = bubble_stats(sim, thr)
    fill_sim[thr] = {
        "missing": m3,
        "empty_dark_frac_max": float(fe3.max()) if len(fe3) else None,
        "filled_dark_frac_min": float(ff3.min()) if len(ff3) else None,
        "filled_dark_frac_median": float(np.median(ff3)) if len(ff3) else None,
        "filled_below_0.5": int((ff3 < 0.5).sum()) if len(ff3) else None,
        "separation_min": float(ff3.min() - fe3.max()) if len(ff3) and len(fe3) else None,
    }
    print(f"realistic fill thr={thr}: {fill_sim[thr]}")

# --- 6. B/W photocopy simulation on the synthetic raster (geometry) -----------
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
    "paper": manifest["page"]["paper"],
    "pxmm": pxmm_img,
    "qr_byte_exact": qr_ok,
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
    "realistic_fill_simulation": fill_sim,
    "photocopy_simulation": copy_results,
}
with open(os.path.join(outdir, "roundtrip-results.json"), "w") as f:
    json.dump(results, f, indent=1)
print(f"saved -> {os.path.join(outdir, 'roundtrip-results.json')}")
