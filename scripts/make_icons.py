#!/usr/bin/env python3
"""Generate iOMR PWA + Tauri icons from a simple bubble-sheet motif.
Deterministic: drawn programmatically, no photo assets."""
from PIL import Image, ImageDraw, ImageFont
import os

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, "..", "..", "assets", "fonts", "LiberationSans-Bold.ttf")

INK = (20, 32, 46, 255)        # #14202e
ACCENT = (10, 125, 67, 255)    # #0a7d43
PAPER = (247, 249, 251, 255)   # #f7f9fb


def rounded(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def make(size, maskable=False):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = 0 if maskable else round(size * 0.08)
    inner = size - 2 * pad
    # paper background card
    rounded(d, [pad, pad, pad + inner, pad + inner], radius=round(size * 0.18), fill=PAPER)
    # three bubble rows (bubble motif), left column
    m = round(size * 0.16)
    row_h = inner * 0.18
    bx = pad + m
    by = pad + m
    r = round(row_h * 0.32)
    filled_rows = 1
    for row in range(3):
        cy = by + row * row_h + row_h / 2
        for col in range(4):
            cx = bx + col * row_h * 1.35 + row_h / 2
            rr = r if row != filled_rows else round(r * 0.85)
            if row == filled_rows:
                d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=INK)
            else:
                d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=INK, width=max(1, round(size * 0.014)))
    # accent check ribbon
    rounded(d, [pad + inner * 0.62, pad + inner * 0.62, pad + inner * 0.94, pad + inner * 0.94],
            radius=round(size * 0.1), fill=ACCENT)
    # iOMR text under bubbles
    try:
        f = ImageFont.truetype(FONT, round(size * 0.13))
        d.text((bx, by + 3 * row_h + size * 0.02), "iOMR", font=f, fill=INK)
    except Exception:
        pass
    return img


out = os.path.join(HERE, "..", "apps", "pwa", "public", "icons")
os.makedirs(out, exist_ok=True)
make(192).save(os.path.join(out, "pwa-192.png"))
make(512).save(os.path.join(out, "pwa-512.png"))
make(512, maskable=True).save(os.path.join(out, "pwa-maskable-512.png"))
# desktop/tauri source icon
src = os.path.join(HERE, "..", "apps", "desktop", "src-tauri", "icons")
os.makedirs(src, exist_ok=True)
make(1024).save(os.path.join(src, "app-icon.png"))
make(1024, maskable=True).save(os.path.join(src, "app-icon-maskable.png"))
print("icons written")
