#!/usr/bin/env python3
"""Render ArUco markers from the js-aruco2 dictionary data itself (the product
renders via js-aruco2 generateSVG, so the synthetic corpus must match it).

js-aruco2 conventions (verified against src/aruco.js):
- markSize = sqrt(nBits) + 2 cells; the detector warps the BLACK square to
  markSize x markSize and requires the 1-cell border ring to be black.
- data cell (i, j) is white when code[i*(markSize-2)+j] == '1' (code string is
  MSB-first, row-major - _hex2bin + Dictionary.find).
- generateSVG additionally draws a 1-cell WHITE border around the black square
  (quiet zone); the spike relies on the page's white margin instead.
"""
import json
import os
import re

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DICT_FILES = {
    "ARUCO_MIP_36h12": os.path.join(HERE, "node_modules", "js-aruco2", "src",
                                    "dictionaries", "aruco_mip_36h12.js"),
    "ARUCO_7X7_1000": os.path.join(HERE, "node_modules", "js-aruco2", "src",
                                   "dictionaries", "aruco_7x7_1000.js"),
}

_cache = {}

def load_js_dict(name):
    """Read the bit strings exported BY js-aruco2 itself (out/js-dicts.json) so
    the rendering convention cannot drift from the detector."""
    if name in _cache:
        return _cache[name]
    data = json.load(open(os.path.join(HERE, "out", "js-dicts.json")))[name]
    nbits = data["nBits"]
    mark = data["markSize"]
    codes = data["codes"]
    assert len(codes[0]) == nbits
    _cache[name] = (nbits, mark, codes)
    return _cache[name]


def render_marker(page, dict_name, marker_id, cx_px, cy_px, side_mm, pxmm):
    """Draw the black square centred at (cx_px, cy_px). Returns actual side px."""
    nbits, mark, codes = load_js_dict(dict_name)
    ndata = mark - 2
    cell = max(1, int(round(side_mm * pxmm / mark)))
    side_px = cell * mark
    x0 = int(round(cx_px - side_px / 2))
    y0 = int(round(cy_px - side_px / 2))
    cv2.rectangle(page, (x0, y0), (x0 + side_px - 1, y0 + side_px - 1), (0, 0, 0), -1)
    code = codes[marker_id]
    for i in range(ndata):
        for j in range(ndata):
            if code[i * ndata + j] == "1":
                x = x0 + (j + 1) * cell
                y = y0 + (i + 1) * cell
                cv2.rectangle(page, (x, y), (x + cell - 1, y + cell - 1), (255, 255, 255), -1)
    return side_px


if __name__ == "__main__":
    # empirical self-test: clean page, ids 0-3, both dictionaries
    page_w, page_h, pxmm = 210, 297, 19.2
    for name in DICT_FILES:
        _, mark, _ = load_js_dict(name)
        side = 16.0
        h = side / 2
        centers = [(12 + h, 12 + h), (210 - 12 - h, 12 + h),
                   (210 - 12 - h, 297 - 12 - h), (12 + h, 297 - 12 - h)]
        page = np.full((int(page_h * pxmm), int(page_w * pxmm), 3), 255, np.uint8)
        for cid, (cx, cy) in enumerate(centers):
            render_marker(page, name, cid, cx * pxmm, cy * pxmm, side, pxmm)
        small = cv2.resize(page, (1200, int(1200 * page_h / page_w)),
                           interpolation=cv2.INTER_AREA)
        out = os.path.join(HERE, "out", f"selftest_{name}.png")
        cv2.imwrite(out, small)
        print(f"{name}: markSize={mark}, wrote {out}")
    print("now run: node selftest.js")
