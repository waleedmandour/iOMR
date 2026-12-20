# LICENSES

Target project licence: **MIT** (D1). Every dependency must be compatible with
an MIT repository (Operating Rule 3). Verified from the authoritative registry
on 2026-12-20; raw API payloads in `eval/research/`.

## Product dependencies (planned monorepo)

| Dependency | Version | Licence | Compatible with MIT repo | Source |
| --- | --- | --- | --- | --- |
| react, react-dom | 19.3.1 | MIT | ✔ | npmjs.com/package/react |
| typescript | 7.1.2 | Apache-2.0 | ✔ | npmjs.com/package/typescript |
| tailwindcss | 4.3.5 | MIT | ✔ | npmjs.com/package/tailwindcss |
| vite | 8.4.4 | MIT | ✔ | npmjs.com/package/vite |
| vite-plugin-pwa | 2.0.0 | MIT | ✔ (+ workbox packages, MIT) | npmjs.com/package/vite-plugin-pwa |
| zod | 4.6.7 | MIT | ✔ | npmjs.com/package/zod |
| vitest | 5.1.2 | MIT | ✔ | npmjs.com/package/vitest |
| fast-check | 5.0.1 | MIT | ✔ | npmjs.com/package/fast-check |
| @huggingface/transformers | 4.3.2 | Apache-2.0 | ✔ | npmjs.com/package/@huggingface/transformers |
| onnxruntime-web | 1.31.1 | MIT | ✔ | npmjs.com/package/onnxruntime-web |
| zxing-wasm | 3.1.9 | MIT | ✔ | npmjs.com/package/zxing-wasm |
| js-aruco2 | 2.0.0 | MIT | ✔ | github.com/damianofalcioni/js-aruco2 |
| tauri (Rust) | 2.13.1 | Apache-2.0 OR MIT | ✔ | crates.io/crates/tauri |
| typst, typst-as-lib (Rust) | 0.15.1 / 0.18.0 | Apache-2.0 / MIT | ✔ | crates.io |

### js-aruco2 sub-licences (important)

- Core detector (`src/aruco.js`, `cv.js`, `svd.js`, `posit*.js`): MIT.
- Dictionary data files (`src/dictionaries/*.js`): **BSD-2-Clause**,
  “Copyright 2017 Rafael Muñoz Salinas” (from the aruco project,
  sourceforge.net/projects/aruco). BSD-2 is MIT-compatible. Action (Phase 5):
  include the BSD-2 notice in THIRD-PARTY-NOTICES.

## Model weights

| Model | Licence | Source |
| --- | --- | --- |
| Xenova/trocr-small-handwritten (ONNX q8: encoder 23.08 MB + decoder 40.53 MB) | MIT | huggingface.co/Xenova/trocr-small-handwritten (repo rev 2026-10-28) |

TrOCR is based on Microsoft’s TrOCR (models MIT) and the handwritten datasets
used for fine-tuning are summarised on the model card; before redistributing a
custom-trained model (HANDWRITING POLICY fallback), check each training
dataset’s licence (per the master prompt).

## Fonts

| Font | Planned role | Licence | Note |
| --- | --- | --- | --- |
| Source Serif 4 | headings (candidate, S-6) | SIL OFL 1.1 | embeddable, keep name attribution in notices |
| Source Sans 3 | body (candidate, S-6) | SIL OFL 1.1 | embeddable |
| Liberation Serif / Sans | Phase 0 spike PDFs (stand-in) | SIL OFL 1.1 (Liberation 2.x) | sandbox-available |

## Spike-only tools (not shipped, licences logged for audit)

| Tool | Version | Licence |
| --- | --- | --- |
| opencv-python | 4.13.0 | Apache-2.0 |
| typst-py | 0.15.2 | Apache-2.0 |
| pngjs | 7.0.0 | MIT |
| jpeg-js | (npm latest) | MIT |

## Explicitly not used

GPL / AGPL / LGPL OMR projects — Auto Multiple Choice (GPL), FormScanner
(GPL), and any derivative: ideas may be studied, code may not be copied
(Operating Rule 3).
