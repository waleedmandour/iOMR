#!/usr/bin/env python3
"""Spike 0.3 - printed calibration sheet for the phone capture test.

A4 with the four corner fiducials (rendered from the js-aruco2 dictionary
data, the product convention), a 100 mm reference square, ruler ticks every
10 mm on two edges, and the px/mm gates printed on the sheet. Built through
the same absolute-mm Typst path as spike 0.4 (typst-py here).
"""
import json
import os
import subprocess
import sys

import cv2
import numpy as np
import typst

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "0.2-markers"))
from render_js import load_js_dict, render_marker  # noqa: E402

OUT = HERE
PAGE_W_MM, PAGE_H_MM = 210.0, 297.0
MARKER_MM, INSET_MM = 16.0, 12.0
DICT_NAME = "ARUCO_MIP_36h12"


def marker_centers_mm():
    h = MARKER_MM / 2.0
    xs = [INSET_MM + h, PAGE_W_MM - INSET_MM - h]
    ys = [INSET_MM + h, PAGE_H_MM - INSET_MM - h]
    return [(xs[0], ys[0]), (xs[1], ys[0]), (xs[1], ys[1]), (xs[0], ys[1])]


def build_marker_pngs():
    """Render markers at 600 dpi with the js dictionary conventions."""
    nbits, mark, codes = load_js_dict(DICT_NAME)
    pxmm = 600 / 25.4
    cell = int(round(MARKER_MM * pxmm / mark))
    side = cell * mark
    ndata = mark - 2
    paths = []
    for cid in range(4):
        page = np.full((side, side), 255, np.uint8)
        code = codes[cid]
        cv2.rectangle(page, (0, 0), (side - 1, side - 1), 0, -1)
        for i in range(ndata):
            for j in range(ndata):
                if code[i * ndata + j] == "1":
                    x, y = (j + 1) * cell, (i + 1) * cell
                    cv2.rectangle(page, (x, y), (x + cell - 1, y + cell - 1), 255, -1)
        p = os.path.join(OUT, f"calib_marker{cid}.png")
        cv2.imwrite(p, page)
        paths.append(p)
    return paths


def gen_typst(paths):
    L = []
    L.append('#set page(width: 210mm, height: 297mm, margin: 0mm)')
    L.append('#set document(title: "iOMR Camera Calibration Sheet", author: "Dr. Waleed Mandour")')
    L.append('#set text(lang: "en", font: "Liberation Sans", size: 9pt)')
    for cid, p in enumerate(paths):
        x, y = marker_centers_mm()[cid]
        # measured on typst-py 0.15.2 (review H-07): `alt: none` does NOT
        # satisfy pdf_standards ua-1 (still "missing alt text"); a descriptive
        # string does - fiducials get a short meaningful alt
        L.append(f'#place(dx: {x - MARKER_MM / 2:.3f}mm, dy: {y - MARKER_MM / 2:.3f}mm, '
                 f'image("{os.path.basename(p)}", width: {MARKER_MM}mm, height: {MARKER_MM}mm, '
                 f'alt: "ArUco fiducial marker {cid}, print alignment corner {cid + 1} of 4"))')
    L.append('#place(dx: 20mm, dy: 38mm, text(font: "Liberation Serif", size: 18pt, weight: "bold", [iOMR - Camera Calibration Sheet]))')
    L.append('#place(dx: 20mm, dy: 50mm, [Spike 0.3 - print at 100% scale (no "fit to page"), A4, no scaling])')
    L.append('#place(dx: 20mm, dy: 58mm, [Photograph this sheet with each test phone in good, even light. Fill the frame, all four squares visible.])')
    # 100 mm reference square
    L.append('#place(dx: 55mm, dy: 80mm, rect(width: 100mm, height: 100mm, stroke: 0.6pt + black))')
    L.append('#place(dx: 60mm, dy: 82mm, text(size: 8pt, [100 mm x 100 mm reference square]))')
    # ruler ticks: top edge, every 10 mm from x=20..190 at y=200
    for k in range(18):
        x = 20 + k * 10
        h = 4 if k % 5 == 0 else 2.5
        L.append(f'#place(dx: {x:.1f}mm, dy: 205mm, line(start: (0pt, 0pt), end: (0pt, {h}mm), stroke: 0.4pt + black))')
        if k % 5 == 0:
            L.append(f'#place(dx: {x:.1f}mm, dy: 210.5mm, text(size: 7pt, [{x}]))')
    for k in range(10):
        y = 20 + k * 10
        h = 4 if k % 5 == 0 else 2.5
        L.append(f'#place(dx: 196mm, dy: {y + 10:.1f}mm, line(start: (0pt, 0pt), end: ({h}mm, 0pt), stroke: 0.4pt + black))')
    L.append('#place(dx: 20mm, dy: 222mm, [Ruler: ticks every 10 mm, labels every 50 mm (top), 30-120 mm (right).])')
    L.append('#place(dx: 20mm, dy: 236mm, text(size: 9pt, [Gates: >= 8 px/mm for bubbles, >= 11.8 px/mm for handwriting.]))')
    L.append('#place(dx: 20mm, dy: 246mm, text(size: 8pt, fill: luma(90), [Report JSON from capture-test-page.html should say which gate your phone passes.]))')
    L.append('#place(dx: 34mm, dy: 284.5mm, text(size: 6.5pt, [Created by Dr. Waleed Mandour, 2026.]))')
    L.append('#place(dx: 34mm, dy: 288.3mm, text(size: 6.5pt, fill: luma(90), [Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge.]))')
    return "\n".join(L)


def main():
    # out/js-dicts.json comes from the js-aruco2 package itself; regenerate on
    # a clean checkout so the calibration sheet builds reproducibly
    dicts_path = os.path.join(HERE, "..", "0.2-markers", "out", "js-dicts.json")
    if not os.path.exists(dicts_path):
        subprocess.run(["node", os.path.join("..", "0.2-markers", "export_dicts.js")],
                       check=True, cwd=HERE)
    paths = build_marker_pngs()
    src = gen_typst(paths)
    src_path = os.path.join(OUT, "calibration-sheet.typ")
    with open(src_path, "w") as f:
        f.write(src)
    pdf = os.path.join(OUT, "calibration-sheet.pdf")
    try:
        typst.compile(src_path, output=pdf, font_paths=["/usr/share/fonts/truetype/liberation"],
                      root=OUT, format="pdf", timestamp=1734651600, pdf_standards=["ua-1"])
        print("pdf standard: pdf/ua-1")
    except TypeError:
        typst.compile(src_path, output=pdf, font_paths=["/usr/share/fonts/truetype/liberation"],
                      root=OUT, format="pdf", timestamp=1734651600)
        print("pdf standard: pdf 1.7 tagged")
    print("wrote", pdf, os.path.getsize(pdf), "bytes")
    manifest = {
        "dictionary": DICT_NAME,
        "markerSideMm": MARKER_MM,
        "insetMm": INSET_MM,
        "pageMm": [PAGE_W_MM, PAGE_H_MM],
        "cornerIds": [0, 1, 2, 3],
        "markerCentersMm": [[round(x, 3), round(y, 3)] for x, y in marker_centers_mm()],
    }
    with open(os.path.join(OUT, "calibration-manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    print("wrote calibration-manifest.json")


if __name__ == "__main__":
    main()
