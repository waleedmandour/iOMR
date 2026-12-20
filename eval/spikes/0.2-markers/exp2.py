#!/usr/bin/env python3
"""Definitive 0.2 experiment: does the grey header content break js-aruco2,
and does illumination normalisation (divide by blurred background - already
planned for bubbles) fix it? Also saves variants for Node detection."""
import cv2
import numpy as np
import os

import gen_pages as gp
from render_js import render_marker

OUT = os.path.join(gp.OUT, "exp2")
os.makedirs(OUT, exist_ok=True)


def norm(img):
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    bg = cv2.GaussianBlur(g, (51, 51), 0)
    n = np.clip(g.astype(np.float32) / np.maximum(bg.astype(np.float32), 1) * 255, 0, 255)
    return cv2.cvtColor(n.astype(np.uint8), cv2.COLOR_GRAY2BGR)


for dict_name in ("ARUCO_7X7_1000", "ARUCO_MIP_36h12"):
    page = gp.render_page(dict_name, 16, 19.2)
    blank = np.full(page.shape, 255, np.uint8)
    h = 8.0
    for cid, (cx, cy) in enumerate(gp.marker_centers_mm(16)):
        render_marker(blank, dict_name, cid, cx * 19.2, cy * 19.2, 16, 19.2)
    variants = {
        "noheader_raw": gp.downscale(blank),
        "noheader_norm": norm(gp.downscale(blank)),
        "header_raw": gp.downscale(page),
        "header_norm": norm(gp.downscale(page)),
    }
    for name, img in variants.items():
        cv2.imwrite(os.path.join(OUT, f"{dict_name}_{name}.png"), img)
print("written")
