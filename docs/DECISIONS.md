# DECISIONS — iOMR

Product name: **iOMR** (owner decision, 2026-12-20 — replaces the original
"ielts-omr" working name; D1 otherwise unchanged). One-line purpose:
privacy-first, offline IELTS-style paper-test practice marking — desktop
print/export app + on-device phone marking PWA.

Every external dependency was verified against its registry (npm / crates.io /
PyPI / Hugging Face) on 2026-12-20 before being pinned. Raw API responses are
kept in `eval/research/dependency-report.json` and `eval/research/hf-trocr.json`.

## Rule 1 verification: what the prompt said vs. what we found

| Claim in master prompt | Verified finding | Verdict |
| --- | --- | --- |
| `@huggingface/transformers` v4 | npm latest **4.3.2**, Apache-2.0, published 2026-10-27 | ✔ matches |
| TrOCR-small q8 ≈ 64 MB (encoder 23.1 + decoder 40.5) | HF repo: `encoder_model_quantized.onnx` **23.08 MB**, `decoder_model_merged_quantized.onnx` **40.53 MB** = **63.61 MB**; model licence tag **MIT**; repo updated 2026-10-28 | ✔ matches |
| js-aruco2 ships “ARUCO (7x7)” and “ARUCO_MIP_36h12” | js-aruco2 2.0.0 (MIT) ships **14** dictionaries: `ARUCO` (25 data bits → 7×7 printed, tau=3, 1023 codes), `ARUCO_MIP_36h12` (36 bits → 8×8, **tau=12**, 250 codes), `ARUCO_7X7_1000` (49 bits → 9×9, 1000 codes), `ARUCO_DEFAULT`, AprilTag h5/h7/h9/h10/h11, and others | ✔ but richer than stated; spike 0.2 measures which to use |
| OpenCV.js default builds do not expose ArUco | Community evidence: aruco missing/broken in stock opencv.js builds (opencv/opencv#15514; detectMarkers reported broken in opencv.js 4.9.0 builds) | ✔ keep js-aruco2 for detection; OpenCV.js only for homography/warp/threshold (D6 unchanged) |
| QR max ≈ 2,953 bytes | Spec limit for QR version 40-L byte mode; spike 0.5 recomputes the exact byte budget for a 1,200 B target | ✔ (D7 unchanged) |

Version pins verified on 2026-12-20 (latest at verification time; Phase 1 pins
exact versions in package.json / Cargo.toml):

| Dependency | Version | Licence | Registry / source |
| --- | --- | --- | --- |
| react / react-dom | 19.3.1 | MIT | npmjs.com/package/react |
| typescript | 7.1.2 | Apache-2.0 | npmjs.com/package/typescript |
| tailwindcss | 4.3.5 | MIT | npmjs.com/package/tailwindcss |
| vite | 8.4.4 | MIT | npmjs.com/package/vite |
| vite-plugin-pwa | 2.0.0 | MIT | npmjs.com/package/vite-plugin-pwa |
| zod | 4.6.7 | MIT | npmjs.com/package/zod |
| vitest | 5.1.2 | MIT | npmjs.com/package/vitest |
| fast-check | 5.0.1 | MIT | npmjs.com/package/fast-check |
| @huggingface/transformers | 4.3.2 | Apache-2.0 | npmjs.com/package/@huggingface/transformers |
| onnxruntime-web | 1.31.1 | MIT | npmjs.com/package/onnxruntime-web |
| zxing-wasm | 3.1.9 | MIT | npmjs.com/package/zxing-wasm |
| js-aruco2 | 2.0.0 | MIT (dict data BSD-2, see LICENSES.md) | npmjs.com/package/js-aruco2 · github.com/damianofalcioni/js-aruco2 |
| eslint / prettier | 10.17.0 / 3.10.3 | MIT | npmjs.com |
| pnpm | 12.30.1 | MIT | npmjs.com/package/pnpm |
| tauri (Rust) | 2.13.1 | Apache-2.0 OR MIT | crates.io/crates/tauri |
| typst (Rust) | 0.15.1 | Apache-2.0 | crates.io/crates/typst |
| typst-as-lib (Rust) | 0.18.0 | MIT | crates.io/crates/typst-as-lib |
| Xenova/trocr-small-handwritten (ONNX q8) | repo rev 2026-10-28 | MIT | huggingface.co/Xenova/trocr-small-handwritten |

Sandbox-only spike tools (not product dependencies, licences still logged):
`opencv-python` 4.13.0 (Apache-2.0, spike renderer/reference detector),
`typst-py` 0.15.2 (Apache-2.0, same 0.15.x compiler as the Rust crate),
`pngjs` 7.0.0 / `jpeg-js` (MIT) for Node image IO in spike harnesses.

## Spike-level decisions (options → pick, revisitable at gates)

- **S-1 Typst in Phase 0 spikes.** Options: (a) Rust `typst-as-lib` harness,
  (b) `typst` CLI binary, (c) `typst-py` bindings. Pick: **(c)** — the 0.15.2
  compiler is the same engine the desktop app will embed via typst-as-lib 0.18,
  and no Rust toolchain is needed in this sandbox. The product decision D3
  (typst-as-lib in Rust) is unchanged.
- **S-2 Marker rendering.** Options: (a) js-aruco2 `generateSVG` + SVG
  rasterizer, (b) OpenCV `generateImageMarker`. Pick: **(b)** for the synthetic
  corpus (deterministic raster at exact px/mm), with a bit-level cross-check of
  OpenCV vs js-aruco2 dictionary encodings. Product sheet rendering stays
  js-aruco2 `generateSVG` (D6) — the equivalence question “does the browser
  detector see what the PDF renderer drew” is exactly what spike 0.2/0.4 answer.
- **S-3 Marker search scale.** Product pipeline detects markers on a downscaled
  copy (long edge 1200 px) and refines corners at full resolution (per
  STUDENT SCAN PIPELINE step 2). Spike 0.2 measures detection at the 1200 px
  search scale — worst case.
- **S-4 Dictionary candidates.** Measure built-ins only (`ARUCO_MIP_36h12`,
  `ARUCO_7X7_1000`); a custom high-density dictionary (e.g. fitting 4×4 data
  bits) is logged as an option only if both built-ins fail the ≥98 % bar.
- **S-5 Detector input colour.** js-aruco2 consumes RGBA; product will convert
  the greyscale search copy back to RGBA (4 bytes/px) at detection scale —
  spike replicates this exactly (memory cost measured in 0.5).
- **S-6 Fonts.** Product candidates: **Source Serif 4** (headings) + **Source
  Sans 3** (body), both SIL OFL 1.1, embeddable via typst-as-lib `embed-fonts`.
  Phase 0 PDFs use sandbox Liberation fonts (SIL OFL 1.1) as stand-ins; the
  vendoring decision lands in Phase 1. Options recorded here so Gate 1 can
  override.
- **S-7 Perspective proxy.** Synthetic tilt ≈ corner displacement up to 7 % of
  the page dimension (~25° tilt proxy), matching the /eval augmentation spec.

## Conflicts found (Rule 1: log and report)

1. `cv2.aruco.drawMarker` no longer exists in OpenCV ≥ 4.9 — renamed to
   `generateImageMarker`; detection moved to the `cv2.aruco.ArucoDetector`
   class. Affects spike code only.
2. js-aruco2 package licence is MIT, but the shipped dictionary data files
   carry BSD-2 headers (© 2017 Rafael Muñoz Salinas, aruco project). MIT-compatible;
   recorded in LICENSES.md; attribution file needed at release (Phase 5).
3. The prompt’s D7 sentence “a QR can never exceed about 2,953 bytes” is the
   version-40-L ceiling — confirmed; treat 1,200 B as the reliability target,
   not the hard ceiling.

## Measured findings baked into decisions (Phase 0)

- **S-8 Marker search scale.** The marker-search copy caps the **short edge**
  at 1200 px (A4 → 1200×1697, ~5.7 px/mm page scale). A long-edge cap was
  measured to shrink A4 to 849 px wide and starve small-cell dictionaries
  (16 mm marker = 68 px instead of 91 px). The same trap was fixed in the
  capture test page. The exact search scale is re-confirmed by the sweep in
  SPIKE-REPORT § 0.2.
- **S-9 Dictionary single source.** Scenes AND the printed sheet must be
  rendered from the js-aruco2 dictionary data (`AR.Dictionary`), because the
  detectors' bit conventions differ from OpenCV's: measured cross-check shows
  OpenCV's `DICT_7X7_1000` ids 0-3 decode as js-aruco2 ids `[2, 413]`
  (different dictionary ordering), and OpenCV draws bit 1 black while
  js-aruco2 draws bit 1 white. js-aruco2's own `generateSVG` is the product
  renderer; the spike exports `AR.Dictionary` bit strings to JSON
  (`eval/spikes/0.2-markers/out/js-dicts.json`) so Python test-corpus
  rendering cannot drift from the browser detector.
- **S-10 No illumination normalisation before marker search.** Measured:
  normalising (divide by blurred background) *degraded* js-aruco2 detection
  (7×7 lost 2 of 4 markers). Marker search runs on the greyscale search copy
  as-is; illumination normalisation stays where the policy already places
  it — inside the bubble measurement step.
- **S-11 Phantom candidates.** js-aruco2 can report extra candidates inside
  real markers (Hamming ≤ tau within a marker's cells; measured id 129 at
  Hamming 10 on a clean page of ARUCO_MIP_36h12, tau 12). The pipeline
  already requires the four expected ids at the four expected corners;
  extra ids are ignored, and a real marker decoding as a *different expected
  id* counts as a detection failure in the spike metrics (conservative).
- **S-12 Deterministic PDFs need a fixed creation timestamp.** Measured with
  Typst 0.15 (typst-py): two compiles with the same fixed `timestamp`
  produce byte-identical PDFs; without it, bytes differ per compile. The
  Phase 1 snapshot test must pass a fixed timestamp (typst-as-lib exposes
  the same control), or the determinism bar fails.
- **S-13 transformers.js v4 calling conventions.** Verified against the
  installed 4.3.2 build: `model.generate(processorOutput, {max_new_tokens})`
  for greedy reading; teacher-forced scoring goes through the ONNX sessions
  directly (`sessions.model.handler.run(feeds, {outputs}, {})`) so the
  encoder runs once per crop and all accepted variants + contrast strings
  decode in one batched decoder call (14× faster than per-variant calls;
  measured in SPIKE-REPORT § 0.1). This is the Phase 4 implementation path
  for "run the encoder once and cache it".
- **S-14 Dictionary and size pick (spike 0.2 outcome).** Measured: with a
  realistic camera augmentation (noise + lighting gradient + JPEG), the
  built-in **ARUCO_MIP_36h12** detects all four corner markers in
  **100 % of scenes at every tested size (12-18 mm) and search scale
  (1200/1600/2000 px short edge)**, ~84-121 ms per page in JS. The harsher
  matrix (blur/noise applied at search scale, tilt fixtures that can push
  markers out of frame) still passes 100 % on clean/blur/noise/jpeg60 for
  this dictionary. Pick: **ARUCO_MIP_36h12, 16 mm markers, search copy
  short-edge 1200 px**, pending the owner's print-and-photograph round.
  `ARUCO_7X7_1000` (tau 14 but 9×9 cells) is reliable only at a 2000 px
  search scale (2.5× slower) and is rejected.

## Owner decisions (2026-12-20, second session)

- **D-20 Name.** The app is named **iOMR**; the name lives in one config
  constant (Phase 1: app metadata in `packages/omr-schema`) so it changes
  in one place. Repository: `github.com/waleedmandour/iOMR`.
- **D-21 Student header block (every sheet).** Following the official
  answer-sheet convention — name hand-written in block capitals, numbers
  *written in boxes and shaded digit-by-digit in a 0-9 grid*
  (docs/STANDARDS.md § 5) — the header carries exactly:
  - **Student name** — hand-written, cropped for the teacher,
    **never machine-read**;
  - **College** — hand-written, **never machine-read** (same handling);
  - **Student ID** — 7 digit positions, digits written in boxes beside the
    grid and shaded (identifier, machine-read on-device);
  - **Section** — 3 digit positions, same convention (identifier).
  Grader rules: exactly one shaded digit per position; 0 or ≥ 2 marks in a
  position ⇒ that identifier is **uncertain ⇒ review**, never guessed.
  Grids reuse the standard bubble geometry (4.2 mm dia, 7.0/6.5 mm pitch)
  and are validated in the round-trip fixture (spike 0.4 v2).
- **D-22 Attribution.** Every generated sheet footer reads
  **"Created by Dr. Waleed Mandour, 2026."** on the line *before*
  "Not affiliated with or endorsed by IELTS, the British Council, IDP or
  Cambridge.", placed clear of the corner-fiducial quiet zones (≥ 4 mm).
- **D-23 Standards alignment.** docs/STANDARDS.md is the mapping of record:
  ISO 216 paper; ISO/IEC 18004 QR (quiet zone now explicitly 4 modules —
  generator border raised 2 → 4); ISO 14289-1 / PDF/UA tagged output;
  WCAG 2.1 AA; RFC 4180/8259/3339 interchange; AES-GCM per NIST SP 800-38D
  / RFC 5116; IELTS candidate-facing conventions for the header block and
  fill instructions (pen-first, single-line corrections).

## Open items for STOP GATE 1

See `docs/SPIKE-REPORT.md` (measured numbers vs bars, owner actions: three
phone runs of spike 0.3, 15-writer handwriting collection per
`docs/DATA-COLLECTION.md`, print-and-photograph protocol).

