#!/usr/bin/env python3
"""Spike 0.2 diagnostics.

Q1: does cv2 (reference) find markers on the same downscaled scenes where
    js-aruco2 fails? -> detector problem vs scene problem
Q2: what ids does js-aruco2 assign on ARUCO_7X7_1000 scenes? -> dictionary
    order mismatch between the OpenCV renderer and the js dictionary?
Q3: does illumination normalisation before js-aruco2 recover failing scenes?
"""
import json
import os
import subprocess

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
scenes = {s["file"]: s for s in json.load(open(os.path.join(OUT, "scenes.json")))["scenes"]}
aruco = {r["file"]: r for r in json.load(open(os.path.join(OUT, "results-aruco.json")))}

DICTS = {
    "ARUCO_MIP_36h12": cv2.aruco.DICT_ARUCO_MIP_36h12,
    "ARUCO_7X7_1000": cv2.aruco.DICT_7X7_1000,
}

# --- Q1: cv2 vs js all-4 rates on identical scenes ---------------------------
def cv2_all4(s):
    img = cv2.imread(os.path.join(OUT, "scenes", s["file"]))
    det = cv2.aruco.ArucoDetector(cv2.aruco.getPredefinedDictionary(DICTS[s["dict"]]))
    corners, ids, _ = det.detectMarkers(img)
    if ids is None:
        return 0
    return sum(1 for cid in s["corner_ids"] if cid in set(ids.flatten().tolist()))

js_all4 = lambda f: sum(1 for m in aruco[f]["markers"] if m["id"] in scenes[f]["corner_ids"])
by_aug_js, by_aug_cv = {}, {}
for f, s in scenes.items():
    by_aug_js.setdefault(s["aug"], []).append(js_all4(f) == 4)
    by_aug_cv.setdefault(s["aug"], []).append(cv2_all4(s) == 4)
print("aug          js-all4   cv2-all4   n")
for aug in by_aug_js:
    print(f"{aug:12s} {np.mean(by_aug_js[aug]):.3f}     {np.mean(by_aug_cv[aug]):.3f}      {len(by_aug_js[aug])}")

# --- Q2: ids found by js on 7X7_1000 clean scenes ----------------------------
print("\n7X7_1000 clean s16 r19.2 - ids found by js vs cv2:")
for k in range(5):
    f = f"ARUCO_7X7_1000_s16_r19.2_clean_k{k}.jpg"
    s = scenes[f]
    img = cv2.imread(os.path.join(OUT, "scenes", f))
    det = cv2.aruco.ArucoDetector(cv2.aruco.getPredefinedDictionary(DICTS["ARUCO_7X7_1000"]))
    corners, ids, _ = det.detectMarkers(img)
    cv_ids = sorted(ids.flatten().tolist()) if ids is not None else []
    js_ids = sorted(m["id"] for m in aruco[f]["markers"])
    print(f"  k{k}: expected {s['corner_ids']}  cv2 found {cv_ids}  js found {js_ids}")

# --- Q3: preprocessing recovery test on failing scenes -----------------------
# run js detector in Node over preprocessed variants of every failing scene
fails = [f for f in scenes if js_all4(f) != 4]
print(f"\n{len(fails)} failing scenes for js; preparing preprocessed variants")
pre = os.path.join(OUT, "pre")
os.makedirs(pre, exist_ok=True)
meta = {}
for i, f in enumerate(sorted(fails)):
    s = scenes[f]
    img = cv2.imread(os.path.join(OUT, "scenes", f))
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    # (a) illumination normalisation: divide by blurred background
    bg = cv2.GaussianBlur(gray, (51, 51), 0)
    norm = np.clip(gray.astype(np.float32) / np.maximum(bg.astype(np.float32), 1) * 255, 0, 255).astype(np.uint8)
    # (b) Otsu binary of the normalised image
    _, otsu = cv2.threshold(norm, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    variants = {"norm": norm, "otsu": otsu}
    for vn, vim in variants.items():
        name = f"{i:04d}_{vn}.png"
        cv2.imwrite(os.path.join(pre, name), vim)
        meta[name] = {"orig": f, "variant": vn}

with open(os.path.join(pre, "meta.json"), "w") as fjson:
    json.dump(meta, fjson)
print(f"preprocessed variants written -> {pre} ({len(meta)} files)")
