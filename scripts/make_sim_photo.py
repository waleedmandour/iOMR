#!/usr/bin/env python3
"""Generate a synthetic calibration-sheet photo (JPEG) for the Playwright
e2e test: raster of docs/templates calibration sheet + mild camera-like
degradation (lighting gradient, noise, JPEG). Output path = argv[1]."""
import subprocess
import sys
import tempfile

import cv2
import numpy as np

out_path = sys.argv[1]
repo = "/home/z/my-project"

with tempfile.TemporaryDirectory() as td:
    subprocess.run(["pdftoppm", "-r", "300", "-png",
                    f"{repo}/eval/spikes/0.3-capture/calibration-sheet.pdf",
                    f"{td}/cal"], check=True)
    import glob
    img = cv2.imread(glob.glob(f"{td}/cal-*.png")[0])
    assert img is not None

# mild camera character: lighting gradient + sensor noise + JPEG
h, w = img.shape[:2]
xs = np.linspace(0, 1, w, dtype=np.float32)
g = (1.02 - 0.12 * xs[None, :]).astype(np.float32)
img = np.clip(img.astype(np.float32) * g[..., None], 0, 255).astype(np.uint8)
rng = np.random.default_rng(7)
img = np.clip(img.astype(np.float32) + rng.normal(0, 5, img.shape), 0, 255).astype(np.uint8)
cv2.imwrite(out_path, img, [cv2.IMWRITE_JPEG_QUALITY, 85])
print(f"wrote {out_path} ({img.shape[1]}x{img.shape[0]})")
