#!/usr/bin/env python3
"""Spike 0.1 - synthetic smoke data.

Renders word crops with system fonts (NOT handwriting - smoke tests only, per
the master prompt: handwriting-style fonts are never used for pass/fail
claims). Each crop is written exactly as labelled, in three conditions:
correct spelling, deliberate one-letter misspelling, and messy (blur+noise).

Two input variants per crop (the HANDWRITING POLICY spike question):
- padded: aspect-preserving, white-padded square
- squashed: distorted to a square
"""
import json
import os

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out", "synth")
os.makedirs(OUT, exist_ok=True)

FONTS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
]

# word -> (correct, misspelt) pairs; misspelt = one-letter edit of the correct
PAIRS = [
    ("station", "statoin"), ("village", "vilage"), ("climate", "climte"),
    ("bridge", "bridg"), ("museum", "musuem"), ("cottage", "cotttage"),
    ("harbour", "harbor"), ("council", "councel"),
    ("festival", "festivl"), ("carriage", "carige"), ("meadow", "meadoo"),
    ("science", "sience"), ("college", "colledge"), ("journey", "journy"),
    ("machine", "machne"), ("package", "pakage"), ("holiday", "holliday"),
    ("captain", "captian"), ("garden", "gardn"), ("kitchen", "kitcen"),
    ("morning", "morining"), ("section", "secion"), ("passage", "passge"),
    ("airport", "airprot"), ("receive", "recieve"), ("believe", "beleive"),
]
# review C-02: two pairs were accidentally identical to the correct word
# ("council".replace("c", "c") no-op, ("holiday", "holiday")) - assert so a
# labelled misspelling can never silently join the "correct" denominator.
for _c, _m in PAIRS:
    assert _c != _m, f"pair must differ: {_c}"

rng = np.random.default_rng(42)


def render_word(text, font_path, size, messy=False):
    font = ImageFont.truetype(font_path, size)
    bbox = font.getbbox(text)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    img = Image.new("L", (w + 40, h + 40), 255)
    d = ImageDraw.Draw(img)
    d.text((20 - bbox[0], 20 - bbox[1]), text, font=font, fill=0)
    img = img.rotate(rng.uniform(-2.5, 2.5), expand=True, fillcolor=255,
                     resample=Image.BICUBIC)
    arr = np.array(img)
    if messy:
        arr = cv2.GaussianBlur(arr, (5, 5), 1.4)
        arr = np.clip(arr.astype(np.float32) +
                      rng.normal(0, 16, arr.shape), 0, 255).astype(np.uint8)
    else:
        arr = cv2.GaussianBlur(arr, (3, 3), 0.6)
        arr = np.clip(arr.astype(np.float32) +
                      rng.normal(0, 6, arr.shape), 0, 255).astype(np.uint8)
    return arr


def variants(arr):
    """(padded, squashed) 320x320 inputs."""
    h, w = arr.shape
    s = max(h, w)
    padded = np.full((s, s), 255, np.uint8)
    y0, x0 = (s - h) // 2, (s - w) // 2
    padded[y0:y0 + h, x0:x0 + w] = arr
    squashed = cv2.resize(arr, (s, s), interpolation=cv2.INTER_AREA)
    return (cv2.resize(padded, (320, 320), interpolation=cv2.INTER_AREA),
            cv2.resize(squashed, (320, 320), interpolation=cv2.INTER_AREA))


def ink_fraction(arr):
    return float((arr < 128).mean())


def main():
    rows = []
    idx = 0
    for correct, misspelt in PAIRS:
        for label, text, messy in (("correct", correct, False),
                                   ("misspelt", misspelt, False),
                                   ("messy", correct if idx % 2 else misspelt, True)):
            font = FONTS[idx % len(FONTS)]
            size = int(rng.integers(44, 76))
            arr = render_word(text, font, size, messy=messy)
            pad, sq = variants(arr)
            for variant_name, im in (("padded", pad), ("squashed", sq)):
                name = f"{idx:03d}_{variant_name}.png"
                cv2.imwrite(os.path.join(OUT, name), im)
                rows.append({"file": name, "written": text, "key": correct,
                             "condition": label, "variant": variant_name,
                             "ink": round(ink_fraction(im), 4)})
            idx += 1
    # blank boxes
    for k in range(10):
        im = np.full((320, 320), 255, np.uint8)
        im = np.clip(im.astype(np.float32) + rng.normal(0, 5, im.shape), 0, 255).astype(np.uint8)
        for variant_name in ("padded", "squashed"):
            name = f"{idx:03d}_{variant_name}.png"
            cv2.imwrite(os.path.join(OUT, name), im)
            rows.append({"file": name, "written": "", "key": "", "condition": "blank",
                         "variant": variant_name, "ink": round(ink_fraction(im), 4)})
        idx += 1
    with open(os.path.join(OUT, "labels.json"), "w") as f:
        json.dump(rows, f, indent=1)
    print(f"wrote {len(rows)} crops -> {OUT}")


if __name__ == "__main__":
    main()
