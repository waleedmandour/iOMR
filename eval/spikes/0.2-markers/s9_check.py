#!/usr/bin/env python3
"""S-9 record correction (review H-03): compare the OpenCV-generated marker
bit matrices against the js-aruco2 code strings for ids 0-3, both dictionaries.

Run: python3 s9_check.py   (after node export_dicts.js)
Compares the DATA-cell matrix (white cell = 1) from cv2.generateImageMarker
with the js-aruco2 binary code string (1 = white bit), row-major MSB-first.
"""
import json
import os

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CV_DICTS = {
    "ARUCO_MIP_36h12": cv2.aruco.DICT_ARUCO_MIP_36h12,
    "ARUCO_7X7_1000": cv2.aruco.DICT_7X7_1000,  # OpenCV name has no ARUCO prefix
}

dicts = json.load(open(os.path.join(HERE, "out", "js-dicts.json")))
all_ok = True
for name, cv_id in CV_DICTS.items():
    d = cv2.aruco.getPredefinedDictionary(cv_id)
    data = dicts[name]
    mark = data["markSize"]       # full grid incl. borders (8 for MIP, 9 for 7X7)
    n = mark - 2                  # data cells per side
    print(f"== {name} (markSize {mark}, {n}x{n} data) ==")
    for mid in range(4):
        cell = 16
        img = cv2.aruco.generateImageMarker(d, mid, mark * cell)  # FULL marker
        bits = np.zeros((n, n), dtype=int)
        for r in range(n):
            for c in range(n):
                blk = img[(r + 1) * cell:(r + 2) * cell, (c + 1) * cell:(c + 2) * cell]
                bits[r, c] = 1 if blk.mean() > 127 else 0  # 1 = white cell
        js_mat = np.array([int(ch) for ch in data["codes"][mid]]).reshape(n, n)
        ok = bool((bits == js_mat).all())
        all_ok &= ok
        print(f"  id {mid}: cv2 white-cell matrix == js code string -> {ok}")
print("VERDICT:", "cv2 and js-aruco2 bit matrices MATCH 1:1 for ids 0-3;"
      " OpenCV draws bit 1 WHITE (same as js) - the old S-9 claims"
      " ('[2, 413]', 'bit 1 black') did not reproduce" if all_ok else "MISMATCH FOUND")
raise SystemExit(0 if all_ok else 1)
