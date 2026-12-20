#!/usr/bin/env python3
"""Focused sweep: search-scale x marker-size x dictionary on a realistic
camera-like aug (noise+lighting+JPEG, no crop-out perspective). Finds the
search scale where the >=98% bar is met. Detection runs in Node (detect_sweep.js)."""
import cv2
import json
import os

import numpy as np

import gen_pages as gp
from render_js import render_marker

OUT = os.path.join(gp.OUT, "sweep")
os.makedirs(OUT, exist_ok=True)
if os.path.exists(os.path.join(OUT, "scenes.json")):
    os.remove(os.path.join(OUT, "scenes.json"))

SCALES = [1200, 1600, 2000]  # short edge of the search copy
SIZES = [12, 14, 16, 18]
RES = [15.5, 12.3, 11.0]     # full-photo px/mm (worst three)
SEEDS = [0, 1, 2]

def realistic_aug(img, rng):
    n = rng.normal(0, rng.uniform(6, 12), img.shape).astype(np.float32)
    img = np.clip(img.astype(np.float32) + n, 0, 255).astype(np.uint8)
    xs = np.linspace(0, 1, img.shape[1], dtype=np.float32)
    ys = np.linspace(0, 1, img.shape[0], dtype=np.float32)
    g = 0.75 + 0.2 * xs[None, :] - 0.15 * ys[:, None]
    img = np.clip(img.astype(np.float32) * g[..., None], 0, 255).astype(np.uint8)
    return img

scenes = []
for dict_name in ("ARUCO_7X7_1000", "ARUCO_MIP_36h12"):
    for size in SIZES:
        for pxmm in RES:
            for seed in SEEDS:
                rng = np.random.default_rng(seed * 104729 + size * 101 + int(pxmm * 10))
                page = np.full((int(round(297 * pxmm)), int(round(210 * pxmm)), 3), 255, np.uint8)
                for cid, (cx, cy) in enumerate(gp.marker_centers_mm(size)):
                    render_marker(page, dict_name, cid, cx * pxmm, cy * pxmm, size, pxmm)
                img = cv2.resize(page, None, fx=1, fy=1, interpolation=cv2.INTER_AREA)
                for scale in SCALES:
                    s = scale / min(page.shape[:2])
                    det_img = cv2.resize(page, (int(round(page.shape[1] * s)), int(round(page.shape[0] * s))),
                                         interpolation=cv2.INTER_AREA)
                    det_img = realistic_aug(det_img, rng)
                    name = f"{dict_name}_s{size}_r{pxmm}_{scale}_k{seed}.jpg"
                    cv2.imwrite(os.path.join(OUT, name), det_img, [cv2.IMWRITE_JPEG_QUALITY, 85])
                    pxmm_det = det_img.shape[1] / 210.0
                    h = size / 2.0
                    xs = [12 + h, 210 - 12 - h]
                    ys = [12 + h, 297 - 12 - h]
                    centres = [[round(x * pxmm_det, 2), round(y * pxmm_det, 2)]
                               for x, y in [(xs[0], ys[0]), (xs[1], ys[0]), (xs[1], ys[1]), (xs[0], ys[1])]]
                    scenes.append({"file": name, "dict": dict_name, "size_mm": size,
                                   "res_pxmm_full": pxmm, "search_scale": scale, "seed": seed,
                                   "pxmm_det": round(pxmm_det, 3), "centers_det_px": centres,
                                   "corner_ids": [0, 1, 2, 3]})
with open(os.path.join(OUT, "scenes.json"), "w") as f:
    json.dump({"scenes": scenes}, f)
print(f"wrote {len(scenes)} sweep scenes -> {OUT}")
