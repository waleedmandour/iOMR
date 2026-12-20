#!/usr/bin/env python3
"""Camera simulator v2 for the marker corpus (audit Stage A item 2).

The old matrix composited augs onto a clean fronto-parallel page. This
simulator renders the page into a **synthetic desk scene**: procedural
background, page occupying 68-88% of the frame, in-plane rotation,
perspective shear, lighting gradient, optional specular blob, sensor
noise, defocus blur, and JPEG — then caps the SHORT edge at 1200 px like
the product search copy. Truth marker centres go through the SAME
homography, so corner errors stay measurable.

Run: python3 camera_sim.py && node detect.js out/camera-sim/scenes.json
"""
import json
import os
import subprocess

import cv2
import numpy as np

import gen_pages as gp

HERE = os.path.dirname(os.path.abspath(__file__))
OUTDIR = os.path.join(HERE, "out", "camera-sim")
os.makedirs(os.path.join(OUTDIR, "scenes"), exist_ok=True)

if not os.path.exists(os.path.join(HERE, "out", "js-dicts.json")):
    subprocess.run(["node", os.path.join(HERE, "export_dicts.js")], check=True)

DICT_NAME = "ARUCO_MIP_36h12"   # the product dictionary (S-6/D6)
SIZES_MM = [14.0, 16.0]
SEEDS_PER_CELL = 15             # 2 sizes x 15 = 30 scenes per background family
FAMILIES = ["wood", "fabric", "plain"]


def desk_background(rng, family, w, h):
    """Procedural desk texture — mid-tone, no marker-like squares."""
    if family == "wood":
        base = rng.uniform(70, 120)
        img = np.full((h, w, 3), base, np.float32)
        for _ in range(rng.integers(30, 60)):
            y = rng.integers(0, h)
            img[y:, :] += rng.uniform(-12, 12)
        img += rng.normal(0, 6, img.shape)
    elif family == "fabric":
        yy, xx = np.mgrid[0:h, 0:w]
        img = rng.uniform(90, 130) + 8 * np.sin(xx / rng.uniform(2.5, 4)) * np.sin(yy / rng.uniform(2.5, 4))
        img = np.stack([img, img, img], axis=-1) + rng.normal(0, 7, (h, w, 3))
    else:
        img = np.full((h, w, 3), rng.uniform(80, 140), np.float32)
        img += rng.normal(0, 4, img.shape)
    # vignette
    yy, xx = np.mgrid[0:h, 0:w]
    r2 = ((xx / w - 0.5) ** 2 + (yy / h - 0.5) ** 2) * 2
    img *= (1.0 - 0.35 * r2)[..., None]
    return np.clip(img, 0, 255).astype(np.uint8)


def simulate_scene(page_render, pxmm_page, size_mm, rng, family):
    """Place the page into a desk scene with full camera-like degradation.
    Returns (scene, marker truth centres in px, scene scale factor)."""
    ph, pw = page_render.shape[:2]
    W, H = int(pw * rng.uniform(1.16, 1.5)), int(ph * rng.uniform(1.16, 1.5))
    scene = desk_background(rng, family, W, H)

    # page occupies 68-88% of the frame; in-plane rotation + perspective shear
    frac = rng.uniform(0.68, 0.88)
    theta = np.deg2rad(rng.uniform(-8, 8))
    rot = np.array([[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]])
    shear = rng.uniform(0.015, 0.05)
    quad_s = np.float32([[0, 0], [pw, 0], [pw, ph], [0, ph]])
    quad_s += np.float32([
        [rng.uniform(-1, 0) * shear * pw, rng.uniform(-1, 0) * shear * ph],
        [rng.uniform(0, 1) * shear * pw, rng.uniform(-1, 0) * shear * ph],
        [rng.uniform(0, 1) * shear * pw, rng.uniform(0, 1) * shear * ph],
        [rng.uniform(-1, 0) * shear * pw, rng.uniform(0, 1) * shear * ph]])
    ctr_s = quad_s.mean(axis=0)
    scale = np.float32(pw * frac / pw)  # == frac, kept explicit for clarity
    quad_r = ((quad_s - ctr_s) @ rot.T) * scale + np.array(
        [W / 2 + rng.uniform(-30, 30), H / 2 + rng.uniform(-30, 30)])
    quad_r = quad_r.astype(np.float32)

    Hm = cv2.getPerspectiveTransform(quad_s, quad_r)
    warped = cv2.warpPerspective(page_render, Hm, (W, H),
                                 flags=cv2.INTER_AREA, borderValue=(0, 0, 0))
    mask = np.full((ph, pw), 255, np.uint8)
    alpha = cv2.warpPerspective(mask, Hm, (W, H), flags=cv2.INTER_NEAREST)
    scene[alpha > 0] = warped[alpha > 0]

    # truth: marker centres through the SAME homography
    mm_centers = gp.marker_centers_mm(size_mm)
    truth_px = cv2.perspectiveTransform(
        np.float32([[[cx * pxmm_page, cy * pxmm_page]] for cx, cy in mm_centers]), Hm)[0]

    # illumination + optics + sensor + compression
    scene = gp.apply_lighting(scene, rng)
    if rng.random() < 0.4:  # specular blob
        cx, cy = rng.integers(0, W), rng.integers(0, H)
        blob = np.zeros((H, W), np.float32)
        cv2.circle(blob, (int(cx), int(cy)), int(rng.uniform(80, 220)), 90, -1)
        blob = cv2.GaussianBlur(blob, (0, 0), 60)
        scene = np.clip(scene.astype(np.float32) + blob[..., None], 0, 255).astype(np.uint8)
    if rng.random() < 0.8:
        scene = cv2.GaussianBlur(scene, (0, 0), rng.uniform(0.7, 1.4))
    scene = np.clip(scene.astype(np.float32) + rng.normal(0, rng.uniform(4, 9), scene.shape),
                    0, 255).astype(np.uint8)

    # product search copy: SHORT edge 1200
    s = 1200 / min(H, W)
    if s < 1:
        scene = cv2.resize(scene, (int(round(W * s)), int(round(H * s))),
                           interpolation=cv2.INTER_AREA)
        truth_px = truth_px * s
    return scene, truth_px, float(s)


def main():
    scenes = []
    n = 0
    for size in SIZES_MM:
        for family in FAMILIES:
            for k in range(SEEDS_PER_CELL):
                rng = np.random.default_rng(1000 + int(size) * 100 + k)
                pxmm_page = float(rng.uniform(9.0, 12.0))  # render res before sim
                page = gp.render_page(DICT_NAME, size, pxmm_page)
                scene, truth_px, scale = simulate_scene(page, pxmm_page, size, rng, family)
                fname = f"cam_{int(size)}_{family}_{k}.jpg"
                cv2.imwrite(os.path.join(OUTDIR, "scenes", fname), scene,
                            [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(35, 65))])
                scenes.append({
                    "file": fname, "dict": DICT_NAME, "size_mm": size,
                    "family": family,
                    "corner_ids": gp.CORNER_IDS,
                    "centers_det_px": [[round(float(x), 2), round(float(y), 2)]
                                       for x, y in truth_px],
                    "pxmm_det": round(pxmm_page * scale, 4),
                })
                n += 1
    with open(os.path.join(OUTDIR, "scenes.json"), "w") as f:
        json.dump({"scenes": scenes}, f)
    print(f"wrote {n} camera-sim scenes -> {OUTDIR}")


if __name__ == "__main__":
    main()
