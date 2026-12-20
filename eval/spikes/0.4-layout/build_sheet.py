#!/usr/bin/env python3
"""Spike 0.4 - layout round trip, stage 1: manifest -> Typst PDF -> raster.

Builds a LayoutManifest-style fixture (millimetres, origin top-left), renders
it through the SAME kind of absolute-mm Typst source the desktop app will
generate, compiles with the Typst 0.15 compiler (typst-py bindings here; the
product uses typst-as-lib), rasterises at 300 DPI with pdftoppm, and checks
determinism of the PDF bytes.
"""
import hashlib
import json
import os
import subprocess

import cv2
import numpy as np
import typst

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
os.makedirs(OUT, exist_ok=True)

PAGE_W_MM, PAGE_H_MM = 210.0, 297.0
MARKER_MM, INSET_MM = 16.0, 12.0
BUBBLE_R_MM = 2.1          # diameter 4.2 mm
PITCH_X_MM, PITCH_Y_MM = 7.0, 6.5
QR_MM = 25.0
BOX_H_MM, BOX_GAP_MM = 8.0, 2.0
DPI = 300
PXMM = DPI / 25.4          # 11.811 px/mm

DICT_NAME = "ARUCO_MIP_36h12"
DICT_CV = cv2.aruco.DICT_ARUCO_MIP_36h12
CORNER_IDS = [0, 1, 2, 3]  # TL, TR, BR, BL

FILLED = {(5, "B"), (12, "A"), (23, "D"), (31, "C"), (40, "B")}
OPTIONS = ["A", "B", "C", "D"]


def marker_centers_mm():
    h = MARKER_MM / 2.0
    xs = [INSET_MM + h, PAGE_W_MM - INSET_MM - h]
    ys = [INSET_MM + h, PAGE_H_MM - INSET_MM - h]
    return [(xs[0], ys[0]), (xs[1], ys[0]), (xs[1], ys[1]), (xs[0], ys[1])]


def build_manifest():
    """One source of truth, mirroring omr-schema::computeLayout (Phase 1)."""
    bubbles = []
    for q in range(1, 41):
        col = 0 if q <= 20 else 1
        row = (q - 1) % 20
        x0 = 32.0 + col * 92.0
        y = 72.0 + row * PITCH_Y_MM
        for k, opt in enumerate(OPTIONS):
            bubbles.append({
                "q": q, "option": opt,
                "cx": round(x0 + k * PITCH_X_MM, 3),
                "cy": round(y, 3), "r": BUBBLE_R_MM,
                "filled": (q, opt) in FILLED,
            })
    boxes = []
    for j in range(5):
        y = 210.0 + j * (BOX_H_MM + BOX_GAP_MM)
        boxes.append({
            "index": j,
            "rect": [20.0, round(y, 3), 150.0, BOX_H_MM],
            "baseline_y": round(y + 6.5, 3),
        })
    mcenters = marker_centers_mm()
    manifest = {
        "layoutVersion": 1,
        "page": {"w": PAGE_W_MM, "h": PAGE_H_MM, "paper": "A4"},
        "dictionary": DICT_NAME,
        "markers": [
            {"id": cid, "center": [round(cx, 3), round(cy, 3)], "side": MARKER_MM}
            for cid, (cx, cy) in zip(CORNER_IDS, mcenters)
        ],
        "qr": {"rect": [75.0, 262.0, QR_MM, QR_MM]},
        "bubbles": bubbles,
        "textBoxes": boxes,
    }
    canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":"))
    manifest["layoutHash"] = hashlib.sha256(canonical.encode()).hexdigest()
    return manifest


def marker_pngs():
    d = cv2.aruco.getPredefinedDictionary(DICT_CV)
    paths = []
    for cid in CORNER_IDS:
        p = os.path.join(OUT, f"marker{cid}.png")
        cv2.imwrite(p, cv2.aruco.generateImageMarker(d, cid, 378))  # 600 dpi quality
        paths.append(p)
    return paths


def qr_png(payload):
    import qrcode
    img = qrcode.make(payload, border=2, error_correction=qrcode.constants.ERROR_CORRECT_M)
    raw = os.path.join(OUT, "qr_raw.png")
    img.save(raw)
    p = os.path.join(OUT, "qr.png")
    q = cv2.imread(raw, cv2.IMREAD_GRAYSCALE)
    q = cv2.resize(q, (500, 500), interpolation=cv2.INTER_NEAREST)
    cv2.imwrite(p, q)
    return "qr.png"  # relative to OUT (typst root)


def mm(x):
    return f"{x:.3f}mm"


def gen_typst(manifest, marker_paths, qr_path):
    """Absolute-mm placement only. Geometry is NEVER recomputed here."""
    L = []
    L.append('#set page(width: 210mm, height: 297mm, margin: 0mm)')
    L.append('#set text(font: "Liberation Sans", size: 9pt)')
    # markers (top-left corners at the inset)
    for m, p in zip(manifest["markers"], marker_paths):
        x, y = m["center"][0] - m["side"] / 2, m["center"][1] - m["side"] / 2
        L.append(f'#place(dx: {mm(x)}, dy: {mm(y)}, image("{os.path.basename(p)}", width: {mm(m["side"])}, height: {mm(m["side"])}))')
    # QR
    qx, qy, qw, _qh = manifest["qr"]["rect"]
    L.append(f'#place(dx: {mm(qx)}, dy: {mm(qy)}, image("{qr_path}", width: {mm(qw)}, height: {mm(qw)}))')
    # header
    L.append('#place(dx: 20mm, dy: 18mm, text(font: "Liberation Serif", size: 16pt, weight: "bold", [Practice Test - Answer Sheet]))')
    L.append('#place(dx: 20mm, dy: 30mm, [Listening - Candidate name: ______________________])')
    L.append('#place(dx: 20mm, dy: 38mm, [Instructions: Use a dark pencil or pen. Fill one bubble completely per question.])')
    L.append(f'#place(dx: {mm(20.0)}, dy: {mm(52.0)}, line(start: (0pt, 0pt), end: ({mm(170.0)}, 0pt), stroke: 0.4pt))')
    L.append('#place(dx: 20mm, dy: 58mm, text(size: 8pt, [Questions 1-40: shade ONE bubble. Questions 41-46: write inside the boxes.]) )')
    # bubbles: 1. column labels row + circles
    L.append('#place(dx: 25mm, dy: 66mm, text(size: 7pt, [1-20]))')
    L.append('#place(dx: 117mm, dy: 66mm, text(size: 7pt, [21-40]))')
    for b in manifest["bubbles"]:
        if b["filled"]:
            rf = b["r"] * 0.85
            L.append(f'#place(dx: {mm(b["cx"] - rf)}, dy: {mm(b["cy"] - rf)}, circle(radius: {mm(rf)}, fill: black, stroke: none))')
        else:
            L.append(f'#place(dx: {mm(b["cx"] - b["r"])}, dy: {mm(b["cy"] - b["r"])}, circle(radius: {mm(b["r"])}, stroke: 0.25pt + black))')
        if b["option"] == "A":
            L.append(f'#place(dx: {mm(b["cx"] - 9.0)}, dy: {mm(b["cy"] - 1.4)}, text(size: 7pt, [{b["q"]}.]))')
    # text boxes
    for t in manifest["textBoxes"]:
        x, y, w, h = t["rect"]
        L.append(f'#place(dx: {mm(x)}, dy: {mm(y)}, rect(width: {mm(w)}, height: {mm(h)}, stroke: 0.4pt + black))')
        L.append(f'#place(dx: {mm(x + 1.0)}, dy: {mm(t["baseline_y"])}, line(start: (0pt, 0pt), end: ({mm(w - 2.0)}, 0pt), stroke: 0.3pt + luma(120)))')
        L.append(f'#place(dx: {mm(x + 0.8)}, dy: {mm(y + 0.3)}, text(size: 6pt, [{41 + t["index"]}.]))')
    # footer (non-affiliation notice) - kept 4 mm clear of QR and markers
    L.append('#place(dx: 20mm, dy: 289mm, text(size: 7pt, fill: luma(90), [Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge. Estimated band only.]))')
    return "\n".join(L)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    manifest = build_manifest()
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    mps = marker_pngs()
    qp = qr_png(json.dumps({
        "v": manifest["layoutVersion"],
        "t": "spike-fixture",
        "h": manifest["layoutHash"][:16],
    }, sort_keys=True, separators=(",", ":")))
    src = gen_typst(manifest, mps, qp)
    src_path = os.path.join(OUT, "sheet.typ")
    with open(src_path, "w") as f:
        f.write(src)
    pdf1 = os.path.join(OUT, "sheet1.pdf")
    pdf2 = os.path.join(OUT, "sheet2.pdf")
    pdf3 = os.path.join(OUT, "sheet3.pdf")
    fonts = ["/usr/share/fonts/truetype/liberation"]
    fixed_ts = 1734651600  # fixed creation timestamp for deterministic bytes
    typst.compile(src_path, output=pdf1, font_paths=fonts, root=OUT,
                  format="pdf", timestamp=fixed_ts)
    typst.compile(src_path, output=pdf2, font_paths=fonts, root=OUT,
                  format="pdf", timestamp=fixed_ts)
    typst.compile(src_path, output=pdf3, font_paths=fonts, root=OUT,
                  format="pdf")  # no timestamp: does Typst embed wall-clock time?
    h1, h2, h3 = sha256(pdf1), sha256(pdf2), sha256(pdf3)
    print("pdf sha256 compile#1 (timestamp fixed):", h1[:16])
    print("pdf sha256 compile#2 (timestamp fixed):", h2[:16])
    print("pdf sha256 compile#3 (wall clock)    :", h3[:16])
    print("deterministic (1==2):", h1 == h2, "| wall-clock differs (1!=3):", h1 != h3)
    # rasterise
    subprocess.run(["pdftoppm", "-r", str(DPI), "-png", pdf1,
                    os.path.join(OUT, "raster")], check=True)
    raster = os.path.join(OUT, "raster-1.png")
    img = cv2.imread(raster)
    print("raster:", img.shape, f"px/mm={img.shape[1] / PAGE_W_MM:.4f}")
    results = {
        "pdf_sha256": h1,
        "pdf_deterministic_with_timestamp": h1 == h2,
        "wall_clock_compile_differs": h1 != h3,
        "raster_px": list(img.shape[:2]),
        "pxmm": round(img.shape[1] / PAGE_W_MM, 4),
    }
    with open(os.path.join(OUT, "build-results.json"), "w") as f:
        json.dump(results, f, indent=1)


if __name__ == "__main__":
    main()
