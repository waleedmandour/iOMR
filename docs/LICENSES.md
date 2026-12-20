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
| Xenova/trocr-small-handwritten (ONNX q8: encoder 23.08 MB + decoder 40.53 MB) | MIT tag | huggingface.co/Xenova/trocr-small-handwritten, pinned rev `02bea33c` (SHA-256 manifest in `models/manifest.json`) |

### Base-model provenance and the IAM question (recorded 2026-12-20, audit C-08 / D-30)

The weights this project downloads are an ONNX **conversion** of
`microsoft/trocr-small-handwritten`, whose model card is titled
**"TrOCR (small-sized model, fine-tuned on IAM)"** (verified on the HF card
2026-12-20; the base repo itself carries **no licence tag** — the MIT tag
lives on the Xenova conversion only). IAM (Handwriting Database) terms
restrict use to **non-commercial research**, and the upstream licensing
question (github.com/microsoft/unilm#1620) remains open with no maintainer
clearance. Consequences, recorded as decision D-30:

- iOMR is developed and documented as a **non-commercial study / classroom
  tool** for the recogniser path.
- Any **paid distribution** (SaaS, paid app, licensed platform) of software
  bundling these weights requires qualified legal review of IAM-derived
  weights first; the licence tag on a model repo does not override upstream
  dataset terms.
- A parallel evaluation of **commercial-clean recogniser alternatives**
  (permissibly-licensed datasets or first-party consented data) is on the
  roadmap; every fine-tune dataset gets the same audit (the same caution
  applies to SROIE/CROHME/EMNIST variants).
- Custom-trained weights from the project's own consented collection face
  the consent-scope rule in `docs/DATA-COLLECTION.md` (model training is a
  separate explicit opt-in on the consent form since 2026-12-20).

### Version-reporting correction (audit H-05.5)

`onnxruntime-web` 1.31.1 above is the product **intended pin**; what
`npm ci` actually installs inside the 0.1 spike is
`onnxruntime-web 1.31.0-dev.20260914-8d85527a0` (pinned exactly by
`@huggingface/transformers` 4.3.2, alongside `onnxruntime-node` 1.30.0).
The WASM sizes measured in spike 0.5 come from that dev build. Phase 1
reports dependency versions from the installed lockfile graph
(`npm ls --all --json` / SBOM), not `dist-tags.latest`.

## Fonts

| Font | Planned role | Licence | Note |
| --- | --- | --- | --- |
| Source Serif 4 | headings (candidate, S-6) | SIL OFL 1.1 | embeddable, keep name attribution in notices |
| Source Sans 3 | body (candidate, S-6) | SIL OFL 1.1 | embeddable |
| Liberation Serif / Sans / Mono | Phase 0 spike PDFs | SIL OFL 1.1 (Liberation 2.x) | **vendored in `assets/fonts/`** (audit H-05.3) for deterministic cross-machine PDF bytes; OFL license text accompanies the font folder at release (THIRD_PARTY_NOTICES at Phase 1) |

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
