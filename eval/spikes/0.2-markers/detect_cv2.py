#!/usr/bin/env python3
"""Spike 0.2 - OpenCV reference detection over the same scenes (cross-check)."""
import cv2
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
scenes = json.load(open(os.path.join(OUT, "scenes.json")))["scenes"]

DICTS = {
    "ARUCO_MIP_36h12": cv2.aruco.DICT_ARUCO_MIP_36h12,
    "ARUCO_7X7_1000": cv2.aruco.DICT_7X7_1000,
}
dets = {k: cv2.aruco.ArucoDetector(cv2.aruco.getPredefinedDictionary(v)) for k, v in DICTS.items()}

results = []
for s in scenes:
    img = cv2.imread(os.path.join(OUT, "scenes", s["file"]))
    corners, ids, _ = dets[s["dict"]].detectMarkers(img)
    ms = []
    if ids is not None:
        for c, i in zip(corners, ids.flatten()):
            cx, cy = c[0].mean(axis=0)
            ms.append({"id": int(i), "center": [round(float(cx), 2), round(float(cy), 2)]})
    results.append({"file": s["file"], "dict": s["dict"], "markers": ms})

with open(os.path.join(OUT, "results-cv2.json"), "w") as f:
    json.dump(results, f)
print(f"cv2 reference done for {len(results)} scenes")
