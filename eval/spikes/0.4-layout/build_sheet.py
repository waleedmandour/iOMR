#!/usr/bin/env python3
"""Spike 0.4 - layout round trip, stage 1: manifest -> Typst PDF -> raster.

v3 (external audit 2026-12-20):
- A/B/C/D option labels centered over every option column (C-03);
- questions 1-40 shaded + short answers 41-42 explained in the instructions
  (IELTS word-limit convention printed on the sheet);
- Student ID / Section labels moved clear of the name-box border (C-03);
- footers and instructions keep >= 6 mm printer margins (C-03);
- ArUco markers and QR drawn as VECTOR Typst rects from the bit matrices
  (C-06/H-01/H-02: no raster resampling, black square exactly 16 mm, quiet
  zone is pure page whitespace);
- QR payload is the compact 24-byte binary template format (revised D-7:
  schemaVersion + templateId + dictionaryCode + 128-bit layoutHash prefix +
  reserved) -> QR version 2, ~1.0 mm module pitch at 25 mm;
- parameterised A4 / US Letter layouts (C-03: Letter no longer overflows)
  with page-fit + quiet-zone assertions;
- PDF/UA-1 metadata (document title/author/lang) and pdf_standards compile.

Usage: python3 build_sheet.py [--paper a4|letter]
"""
import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess

import cv2
import numpy as np
import qrcode
import typst

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")

MARKER_MM, INSET_MM = 16.0, 12.0
BUBBLE_R_MM = 2.1          # diameter 4.2 mm
PITCH_X_MM = 7.0
BOX_H_MM, BOX_GAP_MM = 8.0, 2.0
DPI = 300

DICT_NAME = "ARUCO_MIP_36h12"
DICT_CV = cv2.aruco.DICT_ARUCO_MIP_36h12
CORNER_IDS = [0, 1, 2, 3]  # TL, TR, BR, BL
OPTIONS = ["A", "B", "C", "D"]

FILLED = {(5, "B"), (12, "A"), (23, "D"), (31, "C"), (40, "B")}
ID_COLS, SECTION_COLS, GRID_ROWS = 7, 3, 10
GRID_FILL = {("id", 2): 5, ("section", 0): 2}   # sample shaded digits
ID_ORIGIN_X, SECTION_ORIGIN_X = 20.0, 80.0
WRITE_BOX_Y = 58.5               # digit write-boxes top
QR_X, QR_Y = 110.0, 62.0

# per-paper layout parameters (computeLayout seed; Phase 1 moves this to
# packages/omr-schema shared with the PWA)
PAPERS = {
    "a4": {
        "w": 210.0, "h": 297.0, "paper": "A4",
        "grid_y0": 68.5, "grid_pitch_y": 6.5,
        "q_y0": 137.0, "q_pitch_y": 6.5,
        "box_y": 264.5, "footer_y": 284.6,
        "qr_size": 25.0,
    },
    "letter": {
        "w": 215.9, "h": 279.4, "paper": "US Letter",
        "grid_y0": 67.5, "grid_pitch_y": 5.8,
        "q_y0": 131.0, "q_pitch_y": 5.9,
        "box_y": 248.0, "footer_y": 267.3,
        "qr_size": 22.0,
    },
}

QR_DICT_CODES = {"ARUCO_MIP_36h12": 1}  # pinned in docs/LAYOUT-CONTRACT.md


def marker_centers_mm(p):
    h = MARKER_MM / 2.0
    xs = [INSET_MM + h, p["w"] - INSET_MM - h]
    ys = [INSET_MM + h, p["h"] - INSET_MM - h]
    return [(xs[0], ys[0]), (xs[1], ys[0]), (xs[1], ys[1]), (xs[0], ys[1])]


def rects_intersect(a, b, pad=0.0):
    """a, b = [x, y, w, h]; pad grows both rects (quiet-zone checks)."""
    return not (a[0] + a[2] + pad <= b[0] or b[0] + b[2] + pad <= a[0] or
                a[1] + a[3] + pad <= b[1] or b[1] + b[3] + pad <= a[1])


def build_manifest(p):
    """One source of truth, mirroring omr-schema::computeLayout (Phase 1)."""
    bubbles = []
    # --- question bubbles (two columns, 1-20 / 21-40) ---
    for q in range(1, 41):
        col = 0 if q <= 20 else 1
        row = (q - 1) % 20
        x0 = 32.0 + col * 92.0
        y = p["q_y0"] + row * p["q_pitch_y"]
        for k, opt in enumerate(OPTIONS):
            bubbles.append({
                "kind": "question", "q": q, "option": opt,
                "cx": round(x0 + k * PITCH_X_MM, 3),
                "cy": round(y, 3), "r": BUBBLE_R_MM,
                "filled": (q, opt) in FILLED,
            })
    # --- identifier digit grids (Student ID 7, Section 3) ---
    digit_write_boxes = []
    for grid_id, origin_x, cols in (("id", ID_ORIGIN_X, ID_COLS),
                                    ("section", SECTION_ORIGIN_X, SECTION_COLS)):
        for col in range(cols):
            bx = origin_x + col * PITCH_X_MM + 0.5
            digit_write_boxes.append({"grid": grid_id, "col": col,
                                      "rect": [round(bx, 3), WRITE_BOX_Y, 5.0, 5.0]})
            for row in range(GRID_ROWS):
                bubbles.append({
                    "kind": "digit", "grid": grid_id, "col": col, "row": row,
                    "value": row,
                    "cx": round(origin_x + col * PITCH_X_MM, 3),
                    "cy": round(p["grid_y0"] + row * p["grid_pitch_y"], 3),
                    "r": BUBBLE_R_MM,
                    "filled": GRID_FILL.get((grid_id, col)) == row,
                })
    # --- short-text boxes ---
    boxes = []
    for j in range(2):
        y = p["box_y"] + j * (BOX_H_MM + BOX_GAP_MM)
        boxes.append({
            "index": j,
            "rect": [34.0, round(y, 3), 134.0, BOX_H_MM],
            "baseline_y": round(y + 6.5, 3),
        })
    # --- label ink: single source for renderer AND linter (review pass 2) ---
    # bands: column headers sit beside row 0 (x-clear of windows); the A-D
    # row is the single band between the digit grids and the question block
    labels = []
    for x, txt in ((20.0, "1-20"), (112.0, "21-40")):
        labels.append({"text": txt, "size": 6, "fill": "black",
                       "rect": [x, round(p["q_y0"] - 1.2, 3), 8.0, 2.4]})
    for col_x0 in (32.0, 124.0):
        for k, opt in enumerate(OPTIONS):
            labels.append({"text": opt, "size": 6, "fill": "black",
                           "rect": [round(col_x0 + k * PITCH_X_MM - 3.5, 3),
                                    round(p["q_y0"] - 6.1, 3), 7.0, 2.4]})
    for origin_x in (ID_ORIGIN_X, SECTION_ORIGIN_X):
        for row in range(GRID_ROWS):
            labels.append({"text": str(row), "size": 6, "fill": "black",
                           "rect": [round(origin_x - 7.8, 3),
                                    round(p["grid_y0"] + row * p["grid_pitch_y"] - 1.6, 3),
                                    4.0, 3.2]})
    for b in bubbles:
        if b["kind"] == "question" and b["option"] == "A":
            labels.append({"text": f'{b["q"]}.', "size": 7, "fill": "black",
                           "rect": [round(b["cx"] - 9.0, 3),
                                    round(b["cy"] - 1.6, 3), 5.0, 2.9]})
    mcenters = marker_centers_mm(p)
    manifest = {
        "layoutVersion": 3,
        "page": {"w": p["w"], "h": p["h"], "paper": p["paper"]},
        "dictionary": DICT_NAME,
        "header": {
            "nameBox": {"rect": [20.0, 45.5, 70.0, 9.0], "machineRead": False},
            "collegeBox": {"rect": [95.0, 45.5, 75.0, 9.0], "machineRead": False},
            "studentIdGrid": {"origin": [ID_ORIGIN_X, p["grid_y0"]], "cols": ID_COLS,
                              "rows": GRID_ROWS, "machineRead": True,
                              "expectedDigits": ID_COLS},
            "sectionGrid": {"origin": [SECTION_ORIGIN_X, p["grid_y0"]], "cols": SECTION_COLS,
                            "rows": GRID_ROWS, "machineRead": True,
                            "expectedDigits": SECTION_COLS},
        },
        "digitWriteBoxes": digit_write_boxes,
        "markers": [
            {"id": cid, "center": [round(cx, 3), round(cy, 3)], "side": MARKER_MM}
            for cid, (cx, cy) in zip(CORNER_IDS, mcenters)
        ],
        # qr.rect = SYMBOL bounds (quiet zone is page whitespace; >= 4 modules)
        "qr": {"rect": [QR_X, QR_Y, p["qr_size"], p["qr_size"]]},
        "bubbles": bubbles,
        "textBoxes": boxes,
        "labelBoxes": labels,
    }
    check_layout(manifest, p)
    canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":"))
    manifest["layoutHash"] = hashlib.sha256(canonical.encode()).hexdigest()
    return manifest


def check_layout(manifest, p):
    """Layout-contract linter (review C-03/H-08): page fit + fiducial quiet
    zones + measurement-window clearances. Fails the BUILD, not the scan."""
    w, h = p["w"], p["h"]
    marker_rects = [[m["center"][0] - m["side"] / 2, m["center"][1] - m["side"] / 2,
                     m["side"], m["side"]] for m in manifest["markers"]]
    # 1. page fit with >= 6 mm printer margin for every manifest element
    for b in manifest["bubbles"]:
        win = [b["cx"] - 3.36, b["cy"] - 3.36, 6.72, 6.72]
        assert 10.0 <= win[0] and win[0] + win[2] <= w - 10.0, f"bubble x off page: {b}"
        assert 10.0 <= win[1] and win[1] + win[3] <= h - 10.0, f"bubble y off page: {b}"
    for m in manifest["markers"]:
        x, y = m["center"]
        assert (INSET_MM >= 6.0 and x + m["side"] / 2 <= w - 6.0
                and y + m["side"] / 2 <= h - 6.0), f"marker off page: {m}"
    for t in manifest["textBoxes"]:
        x, y, bw, bh = t["rect"]
        assert x >= 6.0 and x + bw <= w - 6.0, f"box off page: {t}"
        assert y >= 6.0 and y + bh <= h - 6.0, f"box off page: {t}"
    qx, qy, qw, _ = manifest["qr"]["rect"]
    assert qx + qw <= w - 6.0 and qy + qw <= h - 6.0, "qr off page"
    # 2. fiducial quiet zones: text boxes and the QR keep the full 4 mm;
    #    the bubble grids sit 1.9 mm from the marker edge on purpose (measured
    #    safe in spikes 0.2/0.4 - real-photo confirmation is a Stage B gate)
    QUIET_TEXT = 4.0
    for t in manifest["textBoxes"]:
        for mr in marker_rects:
            assert not rects_intersect(t["rect"], mr, QUIET_TEXT), f"box in marker quiet zone: {t}"
    assert not rects_intersect(manifest["qr"]["rect"], marker_rects[1], QUIET_TEXT), "qr in TR quiet zone"
    # 3. bubble measurement windows must not contain digit-write-box ink
    for t in manifest["digitWriteBoxes"]:
        for b in manifest["bubbles"]:
            win = [b["cx"] - 3.36, b["cy"] - 3.36, 6.72, 6.72]
            assert not rects_intersect(t["rect"], win), f"write box in bubble window: {t} vs {b}"
    # 4. bubble ink stays >= 1.5 mm clear of marker ink (measured rule)
    for b in manifest["bubbles"]:
        for mr in marker_rects:
            assert not rects_intersect([b["cx"] - b["r"], b["cy"] - b["r"], 2 * b["r"], 2 * b["r"]],
                                       mr, 1.5), f"bubble too close to marker: {b}"
    # 5. label ink (column headers, A-D, digit row labels, question numbers)
    #    must never enter a bubble measurement window (review pass 2 gap)
    for lb in manifest.get("labelBoxes", []):
        for b in manifest["bubbles"]:
            win = [b["cx"] - 3.36, b["cy"] - 3.36, 6.72, 6.72]
            assert not rects_intersect(lb["rect"], win), f"label ink in bubble window: {lb} vs {b}"


def marker_bits(cid):
    """Extract the 8x8 bit matrix (1 = white cell) from the OpenCV renderer;
    the vector Typst drawing and every detector then share one matrix."""
    d = cv2.aruco.getPredefinedDictionary(DICT_CV)
    cell = 16
    img = cv2.aruco.generateImageMarker(d, cid, 8 * cell)
    binimg = (img < 127).astype(np.uint8)
    bits = np.zeros((8, 8), dtype=int)
    for r in range(8):
        for c in range(8):
            blk = binimg[r * cell:(r + 1) * cell, c * cell:(c + 1) * cell]
            bits[r, c] = 1 if blk.mean() < 0.5 else 0
    return bits


def qr_matrix(payload):
    """Symbol-only QR matrix (border=0; quiet zone is page whitespace)."""
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=0)
    qr.add_data(payload)
    qr.make(fit=True)
    return np.array(qr.get_matrix(), dtype=int), qr.version


def qr_payload(layout_hash):
    """Compact binary template QR (revised D-7, review C-06):
    1 B schemaVersion | 2 B templateId | 1 B dictionaryCode |
    16 B layoutHash prefix (128-bit) | 4 B reserved  ->  24 bytes, QR v2."""
    return struct.pack(">BHB16sI", 2, 42, QR_DICT_CODES[DICT_NAME],
                       bytes.fromhex(layout_hash[:32]), 0)


def mm(x):
    return f"{x:.3f}mm"


def gen_typst(manifest, p, bits_by_id, qrmat):
    """Absolute-mm placement only. Geometry is NEVER recomputed here."""
    L = []
    L.append('#set page(width: %s, height: %s, margin: 0mm)' % (mm(p["w"]), mm(p["h"])))
    L.append('#set document(title: "iOMR Practice Test - Answer Sheet", author: "Dr. Waleed Mandour")')
    L.append('#set text(lang: "en", font: "Liberation Sans", size: 9pt)')
    # vector fiducial markers: black square exactly 16 mm + white data cells
    for m, bits in zip(manifest["markers"], bits_by_id):
        x0, y0 = m["center"][0] - m["side"] / 2, m["center"][1] - m["side"] / 2
        cell = m["side"] / bits.shape[0]
        L.append(f'#place(dx: {mm(x0)}, dy: {mm(y0)}, rect(width: {mm(m["side"])}, height: {mm(m["side"])}, fill: black))')
        for r in range(bits.shape[0]):
            for c in range(bits.shape[1]):
                if bits[r, c] == 1:
                    L.append(f'#place(dx: {mm(x0 + c * cell)}, dy: {mm(y0 + r * cell)}, rect(width: {mm(cell)}, height: {mm(cell)}, fill: white))')
    # vector QR (symbol only; quiet zone is surrounding page white)
    qx, qy, qw, _ = manifest["qr"]["rect"]
    qmod = qw / qrmat.shape[0]
    for r in range(qrmat.shape[0]):
        for c in range(qrmat.shape[1]):
            if qrmat[r, c] == 1:
                L.append(f'#place(dx: {mm(qx + c * qmod)}, dy: {mm(qy + r * qmod)}, rect(width: {mm(qmod)}, height: {mm(qmod)}, fill: black))')
    # header - title and instructions kept clear of the TL marker quiet zone
    L.append('#place(dx: 34mm, dy: 17.5mm, text(font: "Liberation Serif", size: 16pt, weight: "bold", [iOMR Practice Test - Answer Sheet]))')
    L.append('#place(dx: 20mm, dy: 32.5mm, text(size: 8pt, [Instructions: use a black or dark blue pen. Questions 1-40: shade ONE bubble completely per question.]))')
    L.append('#place(dx: 20mm, dy: 37.5mm, text(size: 8pt, [Questions 41-42: write inside the boxes, NO MORE THAN TWO WORDS AND/OR A NUMBER. Write name and college in BLOCK CAPITALS.]))')
    # student data block (D-21): write-ins + digit grids
    L.append('#place(dx: 20mm, dy: 43mm, text(size: 7pt, fill: luma(90), [Student name (block capitals):]))')
    L.append('#place(dx: 95mm, dy: 43mm, text(size: 7pt, fill: luma(90), [College:]))')
    for key in ("nameBox", "collegeBox"):
        x, y, w, h = manifest["header"][key]["rect"]
        L.append(f'#place(dx: {mm(x)}, dy: {mm(y)}, rect(width: {mm(w)}, height: {mm(h)}, stroke: 0.4pt + black))')
    # ID/Section labels sit clear of the name-box bottom border (y = 54.5)
    L.append('#place(dx: 20mm, dy: 55.4mm, text(size: 7pt, fill: luma(90), [Student ID (7 digits):]))')
    L.append('#place(dx: 80mm, dy: 55.4mm, text(size: 7pt, fill: luma(90), [Section:]))')
    for t in manifest["digitWriteBoxes"]:
        x, y, w, h = t["rect"]
        L.append(f'#place(dx: {mm(x)}, dy: {mm(y)}, rect(width: {mm(w)}, height: {mm(h)}, stroke: 0.4pt + black))')
    # digit row labels (0-9) left of each grid - clear of the measurement
    # window (centre +/- 1.6 r = 3.36 mm), vertically centered on the bubble;
    # rendered FROM the manifest so ink and linter cannot drift (review pass 2)
    # question column headers + A-D option labels (C-03) likewise
    for lb in manifest["labelBoxes"]:
        x, y, bw, bh = lb["rect"]
        L.append(f'#place(dx: {mm(x)}, dy: {mm(y)}, box(width: {mm(bw)}, height: {mm(bh)}, '
                 f'align(center + horizon, text(size: {lb["size"]}pt, fill: {lb["fill"]}, [{lb["text"]}]))))')
    for b in manifest["bubbles"]:
        if b["filled"]:
            rf = b["r"] * 0.85
            L.append(f'#place(dx: {mm(b["cx"] - rf)}, dy: {mm(b["cy"] - rf)}, circle(radius: {mm(rf)}, fill: black, stroke: none))')
        else:
            L.append(f'#place(dx: {mm(b["cx"] - b["r"])}, dy: {mm(b["cy"] - b["r"])}, circle(radius: {mm(b["r"])}, stroke: 0.25pt + black))')
    # text boxes
    for t in manifest["textBoxes"]:
        x, y, w, h = t["rect"]
        L.append(f'#place(dx: {mm(x)}, dy: {mm(y)}, rect(width: {mm(w)}, height: {mm(h)}, stroke: 0.4pt + black))')
        L.append(f'#place(dx: {mm(x + 1.0)}, dy: {mm(t["baseline_y"])}, line(start: (0pt, 0pt), end: ({mm(w - 2.0)}, 0pt), stroke: 0.3pt + luma(120)))')
        L.append(f'#place(dx: {mm(x + 0.8)}, dy: {mm(y + 0.3)}, text(size: 6pt, [{41 + t["index"]}.]))')
    # footer (D-22): attribution line before the non-affiliation notice,
    # x from 34 mm and >= 6 mm bottom printer margin
    L.append(f'#place(dx: 34mm, dy: {mm(p["footer_y"])}, text(size: 6.5pt, [Created by Dr. Waleed Mandour, 2026.]))')
    L.append(f'#place(dx: 34mm, dy: {mm(p["footer_y"] + 3.8)}, text(size: 6.5pt, fill: luma(90), [Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge. Estimated band only.]))')
    return "\n".join(L)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def compile_pdf(src_path, output, root):
    """PDF/UA-1 when the binding supports pdf_standards, else tagged PDF.
    Vendored OFL fonts first (assets/fonts) so bytes are machine-independent."""
    fonts = [os.path.join(HERE, "..", "..", "assets", "fonts"),
             "/usr/share/fonts/truetype/liberation"]
    fixed_ts = 1734651600
    try:
        typst.compile(src_path, output=output, font_paths=fonts, root=root,
                      format="pdf", timestamp=fixed_ts, pdf_standards=["ua-1"])
        return "pdf/ua-1"
    except TypeError:
        typst.compile(src_path, output=output, font_paths=fonts, root=root,
                      format="pdf", timestamp=fixed_ts)
        return "pdf 1.7 tagged"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--paper", choices=list(PAPERS), default="a4")
    args = ap.parse_args()
    p = PAPERS[args.paper]
    outdir = os.path.join(OUT, args.paper)
    os.makedirs(outdir, exist_ok=True)

    manifest = build_manifest(p)  # runs check_layout, raises on violation
    with open(os.path.join(outdir, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    bits_by_id = [marker_bits(cid) for cid in CORNER_IDS]
    qrmat, qver = qr_matrix(qr_payload(manifest["layoutHash"]))
    print(f"QR: version {qver}, {qrmat.shape[0]} modules, payload 24 B, "
          f"module pitch {p['qr_size'] / qrmat.shape[0]:.3f} mm")
    src = gen_typst(manifest, p, bits_by_id, qrmat)
    src_path = os.path.join(outdir, "sheet.typ")
    with open(src_path, "w") as f:
        f.write(src)
    pdf1 = os.path.join(outdir, "sheet1.pdf")
    pdf2 = os.path.join(outdir, "sheet2.pdf")
    std = compile_pdf(src_path, pdf1, outdir)
    compile_pdf(src_path, pdf2, outdir)
    h1, h2 = sha256(pdf1), sha256(pdf2)
    print(f"pdf standard: {std}")
    print("deterministic (fixed timestamp):", h1 == h2)
    raster = os.path.join(outdir, "raster-1.png")
    if shutil.which("pdftoppm"):
        subprocess.run(["pdftoppm", "-r", str(DPI), "-png", pdf1,
                        os.path.join(outdir, "raster")], check=True)
    else:
        # poppler is absent on some CI runners - PyMuPDF (pinned) renders the
        # same page; found by the first CI run of the Playwright e2e
        import fitz
        doc = fitz.open(pdf1)
        doc[0].get_pixmap(dpi=DPI).save(raster)
    img = cv2.imread(raster)
    print("raster:", img.shape, f"px/mm={img.shape[1] / p['w']:.4f}")
    results = {
        "paper": p["paper"], "pdf_standard": std,
        "pdf_sha256": h1, "pdf_deterministic": h1 == h2,
        "qr_version": qver, "qr_modules": int(qrmat.shape[0]),
        "raster_px": list(img.shape[:2]),
    }
    with open(os.path.join(outdir, "build-results.json"), "w") as f:
        json.dump(results, f, indent=1)


if __name__ == "__main__":
    main()
