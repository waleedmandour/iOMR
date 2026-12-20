#!/usr/bin/env python3
"""Spike 0.2 - marker detection rates.

Generates synthetic A4 pages with four corner ArUco markers, applies camera-like
augmentations (perspective, blur, noise, lighting gradient, JPEG), writes a
detection-scale JPEG (SHORT edge 1200 px) per scene plus a truth manifest
(review H-08: the search copy caps the short edge; the old comments said
long edge).

Renderer: OpenCV generateImageMarker (bit patterns cross-checked against the
js-aruco2 dictionaries - run s9_check.py; both draw bit 1 white). The detector under test runs in Node
(detect.js) - this script only produces scenes and truth.

NOTE: perspective scenes warp the page but keep the unwrapped-page truth, so
corner-error statistics are only meaningful for non-perspective scenes;
detection rates remain valid for every scene.
"""
import cv2
import json
import os
import sys

import numpy as np

from render_js import load_js_dict, render_marker

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
os.makedirs(os.path.join(OUT, "scenes"), exist_ok=True)

DICTS = ["ARUCO_MIP_36h12", "ARUCO_7X7_1000"]  # rendered from js-aruco2 data
SIZES_MM = [12, 14, 16, 18]           # printed marker square incl. border cells
RES_PXMM = [19.2, 15.5, 12.3, 11.0]   # simulated full-page photo resolutions
AUGS = ["clean", "perspective", "blur", "noise", "jpeg60", "hard"]
SEEDS = [0, 1, 2, 3, 4]
CORNER_IDS = [0, 1, 2, 3]             # TL, TR, BR, BL
PAGE_W_MM, PAGE_H_MM = 210.0, 297.0
INSET_MM = 12.0
SEARCH_SHORT_EDGE = 1200              # detector search-copy short edge (S-8)


def marker_centers_mm(size_mm):
    """Outer-edge inset 12 mm from each page corner -> marker centres (TL,TR,BR,BL)."""
    h = size_mm / 2.0
    xs = [INSET_MM + h, PAGE_W_MM - INSET_MM - h]
    ys = [INSET_MM + h, PAGE_H_MM - INSET_MM - h]
    return [(xs[0], ys[0]), (xs[1], ys[0]), (xs[1], ys[1]), (xs[0], ys[1])]


def render_page(dict_name, size_mm, pxmm):
    w = int(round(PAGE_W_MM * pxmm))
    h = int(round(PAGE_H_MM * pxmm))
    page = np.full((h, w, 3), 255, np.uint8)
    # faint simulated header content (kept far from markers and bubbles)
    cv2.rectangle(page, (int(20 * pxmm), int(20 * pxmm)),
                  (int(190 * pxmm), int(60 * pxmm)), (235, 235, 235), -1)
    cv2.line(page, (int(20 * pxmm), int(70 * pxmm)),
             (int(190 * pxmm), int(70 * pxmm)), (200, 200, 200), max(1, int(0.3 * pxmm)))
    for cid, (cx_mm, cy_mm) in zip(CORNER_IDS, marker_centers_mm(size_mm)):
        render_marker(page, dict_name, cid, cx_mm * pxmm, cy_mm * pxmm, size_mm, pxmm)
    return page


def apply_perspective(page, rng):
    """Corner displacement up to ~7% of the dimension (proxy for <=25 deg tilt)."""
    h, w = page.shape[:2]
    f = 0.07 * rng.uniform(0.5, 1.0)
    dx = [int(w * f * rng.uniform(-1, 1)) for _ in range(4)]
    dy = [int(h * f * rng.uniform(-1, 1)) for _ in range(4)]
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    dst = np.float32([[dx[0], dy[0]], [w + dx[1], dy[1]],
                      [w + dx[2], h + dy[2]], [dx[3], h + dy[3]]])
    Hm = cv2.getPerspectiveTransform(src, dst)
    return cv2.warpPerspective(page, Hm, (w, h), borderValue=(255, 255, 255))


def apply_lighting(page, rng):
    h, w = page.shape[:2]
    a = rng.uniform(0.65, 0.95)
    b = rng.uniform(-0.25, 0.25)
    c = rng.uniform(-0.25, 0.25)
    xs = np.linspace(0, 1, w, dtype=np.float32)
    ys = np.linspace(0, 1, h, dtype=np.float32)
    g = a + b * xs[None, :] + c * ys[:, None]
    return np.clip(page.astype(np.float32) * g[..., None], 0, 255).astype(np.uint8)


def downscale(page):
    """Marker-search copy: SHORT edge capped at 1200 px (long edge ~1697 on
    A4), keeping ~5.7 px/mm at page scale so a 16 mm marker is ~91 px. A
    long-edge cap produced 849 px pages and failed small-cell dictionaries -
    measured in this spike (see SPIKE-REPORT)."""
    h, w = page.shape[:2]
    s = SEARCH_SHORT_EDGE / min(h, w)
    return cv2.resize(page, (int(round(w * s)), int(round(h * s))),
                      interpolation=cv2.INTER_AREA)


def main():
    cv2.setNumThreads(2)
    scenes = []
    for dict_name in DICTS:
        for size_mm in SIZES_MM:
            for pxmm in RES_PXMM:
                for aug in AUGS:
                    for seed in SEEDS:
                        rng = np.random.default_rng(
                            seed * 7919 + int(pxmm * 10) * 31 + size_mm * 101)
                        page = render_page(dict_name, size_mm, pxmm)
                        if aug in ("perspective", "hard"):
                            page = apply_perspective(page, rng)
                        img = downscale(page)
                        if aug in ("blur", "hard"):
                            sigma = rng.uniform(0.8, 1.8)
                            k = int(2 * round(2 * sigma) + 1)
                            img = cv2.GaussianBlur(img, (k, k), sigma)
                        if aug in ("noise", "hard"):
                            n = rng.normal(0, rng.uniform(6, 14),
                                           img.shape).astype(np.float32)
                            img = np.clip(img.astype(np.float32) + n, 0, 255).astype(np.uint8)
                        if aug in ("noise", "jpeg60", "hard"):
                            img = apply_lighting(img, rng)
                        q = 60 if aug == "jpeg60" else (75 if aug == "hard" else 92)
                        name = f"{dict_name}_s{size_mm}_r{pxmm}_{aug}_k{seed}.jpg"
                        cv2.imwrite(os.path.join(OUT, "scenes", name), img,
                                    [cv2.IMWRITE_JPEG_QUALITY, q])
                        pxmm_det = img.shape[1] / PAGE_W_MM
                        centers = [[round(x * pxmm_det, 2), round(y * pxmm_det, 2)]
                                   for x, y in marker_centers_mm(size_mm)]
                        scenes.append({
                            "file": name, "dict": dict_name, "size_mm": size_mm,
                            "res_pxmm_full": pxmm, "aug": aug, "seed": seed,
                            "W": img.shape[1], "H": img.shape[0],
                            "pxmm_det": round(pxmm_det, 4),
                            "centers_det_px": centers, "corner_ids": CORNER_IDS,
                        })
    with open(os.path.join(OUT, "scenes.json"), "w") as f:
        json.dump({"search_short_edge": SEARCH_SHORT_EDGE,
                   "page_mm": [PAGE_W_MM, PAGE_H_MM],
                   "corner_ids": CORNER_IDS, "scenes": scenes}, f)
    print(f"wrote {len(scenes)} scenes -> {OUT}/scenes")


if __name__ == "__main__":
    sys.exit(main())
