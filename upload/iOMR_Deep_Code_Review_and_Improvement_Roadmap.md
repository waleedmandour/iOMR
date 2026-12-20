# iOMR — Complete Code Review (A to Z) and Research-Backed Improvement Roadmap

**Repository reviewed:** `https://github.com/waleedmandour/iOMR`
**Commit audited:** `76f2bbfc502fa04177a3690ada2118e4295e9188` (`main`, 16 commits, all authored `Z User <z@container>` on 2026-12-20)
**Files covered:** All **59 tracked files** — every source file, Typst/DOCX/HTML generator, package manifest and lockfile, research JSON, tracked PDF, PNG, and Markdown document.
**Review date:** 2026-12-20
**Verification standard:** Nothing below is asserted from reading prose alone. Every finding is backed by code inspection with exact file/line references and, where measurable, an experiment I ran on a clean clone.

> **Repository & safety statement**
> - I never pushed to, opened PRs on, or modified the remote GitHub repository. Locally generated tracked files were checked with `git status` and restored where needed; the tracked working tree finished clean (`git status --short` empty).
> - I never expose raw secret values. The one `.env` that ever existed in git history (initial commit `731d587`, removed in `f57cfa1`) was inspected in redacted form only: it contained a single `DATABASE_URL` value of length 36, starting with `file:`, with **no username, password, or `@` host** — i.e., a local SQLite-style path, not a live cloud credential. However, it **still exists in public git history** (§6.6).
> - Handwriting photos collected later under `eval/private/` must never be committed. I did not add any real personal data to the repo.

## 1. Executive summary

### 1.1 What iOMR actually is today

iOMR is a **Phase 0 measurement-spike repository**, not an application yet. The README is explicit and honest about this (`STOP GATE 1 pending owner review`; `packages/` and `apps/` intentionally absent). The planned product is:

- **Track 1 (teacher desktop app — Tauri/Rust + typst-as-lib):** generate deterministic A4 or US Letter PDF practice sheets plus an AES-GCM-encrypted answer-key bundle (`.omrkey`) and an Unlock QR page.
- **Track 2 (student phone PWA — Transformers.js + ONNX + js-aruco2 + OpenCV.js):** photograph the sheet, read bubbles and shaded digit grids on-device, read short handwritten answers with TrOCR-small-handwritten **without spell correction** (so misspellings score zero, matching IELTS rules), verify borderline readings against the key, and mark locally after unlocking the key.

Five measurement spikes sit under `eval/spikes/`:

| Spike | Directory | Question it tests |
|---|---|---|
| 0.1 Recognizer | `eval/spikes/0.1-recognizer/` | Can TrOCR read handwriting literally, and can teacher-forced contrast scoring catch silent autocorrection? |
| 0.2 Markers | `eval/spikes/0.2-markers/` | Which ArUco dictionary/size/search scale finds all 4 corner fiducials in `js-aruco2`? |
| 0.3 Capture | `eval/spikes/0.3-capture/` | Camera calibration PDF + self-contained HTML page to measure real phone px/mm against ≥8 (bubble) and ≥11.8 (handwriting) px/mm gates |
| 0.4 Layout round-trip | `eval/spikes/0.4-layout/` | LayoutManifest (mm) → absolute-mm Typst → PDF → 300-dpi raster → homography → measured region error vs manifest |
| 0.5 Size & speed | `eval/spikes/0.5-size-speed/` | Consolidates model payload size, WASM bundle components, and a scan-time projection vs the ≤10 s phone budget |

### 1.2 Overall assessment — strong engineering instincts, but STOP GATE 1 should not pass as-is

The project shows **unusually good research discipline** for an early solo repo: decisions logged with versions and licenses (`docs/DECISIONS.md`, `docs/LICENSES.md`), fixed-timestamp determinism explicitly tested (S-12), illumination normalization dropped where measurement showed it hurt (S-10), phantom marker candidates measured (S-11), synthetic-font data explicitly refused as a pass/fail claim for handwriting accuracy (`SPIKE-REPORT.md` bar 1–4 marked *pending real data*), hand-written names/college kept out of OCR (`docs/PRIVACY.md`), and **zero npm audit vulnerabilities** in all three lockfile roots.

However, my independent reproduction uncovered **critical defects that change the Phase 0 go/no-go answers**:

1. **The Spike 0.3 capture test page — the artifact meant to be run on three real phones — does not execute at all.** Both `capture-page-template.html` and the built `capture-test-page.html` contain a stray `});` inside JavaScript that causes a fatal `SyntaxError` for the entire `<script>` block. The validation script (`validate-page.js`) still reports PASS because it re-implements the logic separately in Node instead of executing the page. A browser smoke test was never run.
2. **The Spike 0.1 headline "0% silent autocorrection at margin ≥ 1" is an artifact of a scoring bug.** `scoreBatch` prepends `BOS` to `tokenizer.encode(t)`, which already returns `[BOS, …, EOS]`, creating `[BOS, BOS, …, EOS]`. Re-running with proper teacher-forced scoring leaves exact-match at 0.500 but changes silent autocorrection from **0.0% to 15.3%** at margin 1.0 (and from 1.4% / report's 2.8% to **23.6%** at margin 0.5). Even more importantly, at margin 1.0 **35.5% of all `AUTO_CORRECT` decisions are wrong answers** (11 of 31). On this smoke set, the current zones are not ready to auto-mark anything.
3. **Spike 0.4's layout has glaring candidate-facing defects that its 0.3 mm round-trip bar could never catch.** There are **no A/B/C/D labels above or beside the 40 four-option bubble rows** — a candidate literally cannot tell which bubble is A, B, C, or D. Two extra handwriting boxes are numbered **41 and 42** on a 40-question exam. Labels collide with the name-box border, and text/footers print **4.4 mm from paper edges** — inside many office printers' non-printable margins.
4. **`analyze.py` computes px/mm error by pairing vertical and horizontal spans with the wrong physical lengths** (`br-tr` paired with horizontal width, `br-bl` with height). Fixing that pairing drops non-perspective median px/mm error from **2.64% to 0.015%** — the "2.6% scale error" used to justify capture safety margins is mostly a script bug.
5. **Market timing risk is large and date-specific.** On **5 March 2026**, IELTS officially announced that **paper-based IELTS ends from mid-2026** (exact timelines vary by market), with Listening and Reading moving to computer delivery and only Writing offered on paper in selected markets. iOMR's stated goal (`STANDARDS.md` §5) is practicing conventions that "transfer to the real exam room" on paper L/R sheets. That paper-transfer rationale shrinks rapidly during 2026, so the product should reposition around general paper assessments / teacher-created practice forms (with IELTS-style practice as one template, not the whole premise).
6. **The IAM non-commercial license question applies to the base model you already ship, not just future fine-tunes.** `microsoft/trocr-small-handwritten` is explicitly *"fine-tuned on IAM"* (its ONNX conversion is `Xenova/trocr-small-handwritten`, which iOMR downloads). IAM's terms restrict use to **non-commercial research only**, and `microsoft/unilm` issue #1620 questioning TrOCR commercial licensing remains **open and unanswered by maintainers**. `docs/LICENSES.md` only warns about *custom-trained* model weights — it misses the provenance of the base weights already bundled.

### 1.3 Priority summary table

| Priority | ID | Area | Finding | Key evidence |
|---|---|---|---|---|
| **P0** | C-01 | Capture page broken | Extra `});` causes `SyntaxError` in both capture HTML files; page JS never runs; Node validator passes anyway | `capture-page-template.html:177`, `capture-test-page.html:1455`; `validate-page.js` |
| **P0** | C-02 | Recognizer scoring | Double-BOS tokenization + flawed zone/metric design; fixing scoring raises silent autocorrection to 23.6%/15.3%/8.3% and auto-accept precision is only ~65% | `harness.mjs:69-104, 157-190` |
| **P0** | C-03 | Sheet layout semantics | Zero `A/B/C/D` option labels on 40 questions; extra items numbered 41–42; labels overlap `nameBox` border; US Letter unsupported and overflows | `build_sheet.py:95-101, 180-207` |
| **P0** | C-04 | px/mm estimator | Vertical/horizontal spans paired with wrong mm lengths in `analyze.py` (2.64% → 0.015% median error after fix) | `analyze.py:34-45` |
| **P0** | C-05 | Model download repro | `download-model.py` omits `tokenizer.json` from `FILES`; clean run fails at `AutoTokenizer.from_pretrained`; URLs use mutable `resolve/main` without SHA-256 | `download-model.py:12-20`, `harness.mjs:35` |
| **P0** | C-06 | QR payload budget | Planned ≤1,200 B QR at 25 mm is v29-M (0.177 mm pitch, 1.42 px/module at 8 px/mm); decodes **0/20** at both 8 and 11.8 px/mm after rectification | `STANDARDS.md:33`, `build_sheet.py:27,141-149` |
| **P0** | C-07 | Market premise | IELTS officially ends paper-based tests from mid-2026 (market-dependent); L/R computer-only | Official IELTS announcement 2026-03-05 (§7.1) |
| **P0** | C-08 | Base model license | TrOCR-small-handwritten is fine-tuned on IAM (non-commercial research terms); base weights license unresolved for commercial use | HF model card; IAM terms quoted in `unilm#1620` |
| **P1** | H-01 | Round-trip validity | Spike 0.4 uses OpenCV render + OpenCV detect on digital raster, not js-aruco2 `generateSVG` + detector and not physical print+scan; filled bubbles are synthetic solid discs (tautological ~1.00 fill ratio) | `build_sheet.py:33,131-137,195-197`; `measure_roundtrip.py:19,28` |
| **P1** | H-02 | `generateSVG` size | js-aruco2 `generateSVG` viewBox is `size+4` (10 for MIP_36h12): black square is **80% of width (12.8 mm)** and quiet ring only **1 module (1.6 mm)** at 16 mm SVG width | `js-aruco2/src/aruco.js` `generateSVG` |
| **P1** | H-03 | S-9 dictionary claim | Claimed "OpenCV draws bit 1 black / ids 0–3 decode as `[2, 413]`" not reproduced — bit matrices match id-for-id; real risk is cross-dictionary false IDs and marker-set mismatch | `DECISIONS.md:102-110` vs measured cross-tests |
| **P1** | H-04 | Memory & speed | `scoreBatch` allocates ≥182.7 MB of JS TypedArrays per B=41 batch (41.3 MB dummy KV caches with string dims mapped to `B`, 36.4 MB replicated encoder states, 105 MB logits); workload mismatch (2 handwriting boxes in fixture vs 20 in Bar 9) | `harness.mjs:72-86`; `collect.py:45-61` |
| **P1** | H-05 | Hardcoded paths | `/home/z/my-project` in `collect.py` and `scripts/consent-form.js`; no Python dependency lockfile (`cv2`, `typst`, `qrcode`, `PIL`, `numpy` unpinned); Linux-only font paths and `pdftoppm` | `collect.py:11,28`, `consent-form.js:142` |
| **P1** | H-06 | Consent artifacts | Tracked `consent-form.docx` is stale (`ielts-omr` working title, no attribution); PDF has orphan heading "7. Risks and benefits" at bottom of p1; no D-22 footer block; no model-training consent clause; withdrawal cut off early | `scripts/consent-form.js`, `docs/templates/consent-form.*` |
| **P1** | H-07 | PDF/UA-1 claim | `pdf_tags=True` ≠ PDF/UA-1: PDFs are PDF 1.7 with no `pdfuaid` XMP; explicit `pdf_standards=['ua-1']` fails with missing alt text / missing document title | `STANDARDS.md:40` vs Typst compile tests |
| **P1** | H-08 | Missing specs & drift | D1–D19, `HANDWRITING POLICY`, `STUDENT SCAN PIPELINE`, and `docs/LAYOUT-CONTRACT` missing from repo; S-3 contradicts S-8 on long vs short edge; `.env` in initial commit history; no CI / branch protection | `DECISIONS.md`, `STANDARDS.md:15`, git/GitHub metadata |

## 2. Scope and verification methodology (what I actually ran)

### 2.1 Clean-install and build checks

- Installed dependencies from lockfiles via `npm ci` in all three package roots:
  - `scripts/` (`docx`)
  - `eval/spikes/0.1-recognizer/` (`@huggingface/transformers` 4.3.2, `pngjs` 7.0.0; transitive `onnxruntime-node` **1.30.0**, `onnxruntime-web` **1.31.0-dev.20260914-8d85527a0**)
  - `eval/spikes/0.2-markers/` (`js-aruco2` 2.0.0, `jpeg-js` 0.4.4, `pngjs` 7.0.0)
- Ran `npm audit` on all three lockfile roots: **0 vulnerabilities (info/low/moderate/high/critical all 0)**.
- Confirmed `eval/spikes/0.3-capture/` has **no `package.json`**, and running `validate-page.js` from a clean checkout without `NODE_PATH` pointing to `0.2-markers/node_modules` fails to resolve `jpeg-js` and `js-aruco2` (`build-page.js:8` also hardcodes `../0.2-markers/node_modules/js-aruco2/src`).

### 2.2 Runtime experiments performed

1. **Tokenizer & model metadata (Transformers.js 4.3.2, local cached `Xenova/trocr-small-handwritten`):**
   - `tokenizer.encode("station")` → `[0, 1177, 2]` (`[BOS, token, EOS]`).
   - `tokenizer.encode("station", { add_special_tokens: false })` → `[1177]`.
   - Token IDs: `bos_token_id = 0`, `eos_token_id = 2`, `pad_token_id = 1`.
   - Encoder `last_hidden_state` dims `[1, 578, 384]`; decoder `past_key_values.*.decoder.key` metadata shape `['batch_size', 8, 'past_decoder_sequence_length', 32]`; actual logits dims `[1, 3, 64044]` → **vocabulary V = 64,044**.
2. **Recognizer harness reproduction:**
   - Ran the exact original `scoreBatch` and zone logic from `harness.mjs` across all 176 synthetic crops (plus a clean teacher-forced variant with identical candidate set and margins).
   - Note on environment differences: my run gave greedy exact-match **0.500** and CER **0.118** (report states 0.526 / 0.114 — expected cross-machine ONNX thread/precision variation on borderline synthetic font renders). Original `scoreBatch` gave silent autocorrection **0.014 (1/72)** at M=0.5 (report 0.028) and **0.000** at M=1/2 (matches report). Both confirm the qualitative mechanism, and fixing tokenization is what breaks the "0%" result.
3. **Marker cross-compatibility & dictionary matrices:**
   - Compared OpenCV `cv2.aruco.generateImageMarker` inner bit grids against js-aruco2 `out/js-dicts.json` codes for ids 0–3 in both `ARUCO_MIP_36h12` and `ARUCO_7X7_1000`: **identical 1:1 mapping with white = bit 1** (`white` matches index 0,1,2,3).
   - Ran js-aruco2 detection on 300-dpi rasters (downscaled to short edge 1200 px) of the repo's `sheet1.pdf` (OpenCV-rendered markers) and `calibration-sheet.pdf` (js-rendered markers): js-aruco2 found `[0, 1, 2, 3]` (plus phantom `89`/`129` on `sheet1`, `129` on `calib`) on both. OpenCV found `[0, 1, 2, 3]` on js-rendered markers.
   - Confirmed cross-dictionary mismatch behavior: js-aruco2 `ARUCO_MIP_36h12` detector run on `ARUCO_7X7_1000` markers reported `[563, 649, 854, 452]` — wrong but plausible IDs (S-11 phantom phenomenon).
4. **px/mm estimator check:** Recomputed `analyze.py`'s `pxmm_err` on existing `out/scenes.json` + `out/results-aruco.json` (960 scenes, same `analyze.py` inclusion rule) before and after fixing span pairing, with and without perspective scenes.
5. **QR stress test:** Generated QR codes with Python `qrcode` at `ERROR_CORRECT_M`, `border=4` (exact parameters of `build_sheet.py:143`), placed in a 25 × 25 mm printed square on an A4 canvas, applied 3% perspective tilt warp, Gaussian blur (σ 0.4–0.8 px), noise (σ 5), and JPEG quality 80, then **homography-rectified the QR ROI back to exact target px/mm** and decoded with OpenCV `cv2.QRCodeDetector`.
6. **PDF inspection:**
   - Measured exact text/drawing/image bounding boxes and margins in mm with PyMuPDF, font embedding with `pdffonts`, tags/XMP metadata with pikepdf.
   - Rendered PDFs to PNG and visually inspected all page types (answer sheet v2, collection sheet p1, calibration sheet, consent p1/p2, preview PNG, calibration marker PNGs, DOCX text).
   - Tested `pdf_standards=['ua-1']` compilation with `typst` Python 0.15.2 (same engine as `typst-py 0.15.2` cited by the project).
7. **Static & script execution checks:**
   - Extracted all `<script>` blocks from `capture-page-template.html` and `capture-test-page.html` and ran `node --check` → `SyntaxError` on script block index 1 in both.
   - Ran `python3 eval/spikes/0.5-size-speed/collect.py` as-is → exited 1 (`PermissionError` on `/home/z`).
   - Copied cached `models/` to an isolated temp dir, removed `tokenizer.json` (simulating a fresh run of `download-model.py`), and ran `AutoTokenizer.from_pretrained` with `allowRemoteModels=false` → failed with file-not-found on `tokenizer.json` (processor and ONNX model themselves loaded fine).

## 3. Complete repository map (all 59 tracked files reviewed)

| # | Tracked path(s) | Purpose | Review outcome (summary) |
|---|---|---|---|
| 1 | `.gitignore` | Ignores `node_modules`, `out/`, `eval/private/`, `.env`, `models/`, `download/` | Good coverage of private/model artifacts; `.env` added *after* initial commit already tracked it (history still has it). Line 1 `skills/` is sandbox-specific noise. |
| 2 | `LICENSE` | MIT license, copyright Dr. Waleed Mandour 2026 | Correct MIT text (fixed in commit `76f2bbf` so GitHub detects license). Sub-licenses for js-aruco2 BSD-2 dictionary files still need a `THIRD_PARTY_NOTICES` file (already noted in `LICENSES.md` for Phase 5 — do at Phase 1). |
| 3 | `README.md` | Product vision, Track 1 / Track 2, repo layout, disclaimer | Clear and honest disclaimer. Layout block lists `tools/` which **does not exist** in the tree. A4/US Letter claim not yet matched by any Letter generator. |
| 4–10 | `docs/DATA-COLLECTION.md`, `DECISIONS.md`, `LICENSES.md`, `PRIVACY.md`, `SPIKE-REPORT.md`, `STANDARDS.md`, `STATUS.md` | Governance, standards mapping, measurements, decisions | Detailed and candid in places, but contain unsupported headline claims and stale cross-references (detailed in §5–§7): S-3 vs S-8 contradiction, missing D1–D19 and `LAYOUT-CONTRACT`, duplicate numbering `6.` in `PRIVACY.md`, license/version mismatches (`onnxruntime-web` 1.31.1 claimed vs `1.31.0-dev…` installed). |
| 11–12 | `docs/templates/calibration-sheet.pdf`, `collection-sheet.pdf` | Canonical printable PDFs | Byte-identical to generator outputs (`sha256` match). Fonts embedded/subset (CID TrueType). Margins too tight at bottom (5.41 mm and 4.41 mm). No US Letter version. |
| 13–14 | `docs/templates/consent-form.docx`, `consent-form.pdf` | Consent form source and print version | **DOCX and PDF do not match each other**: DOCX is stale (`ielts-omr (working title)`, lacks creator attribution); PDF has updated subtitle but orphan heading on p1 and lacks D-22 footer pair. |
| 15 | `download/README.md` | Text "Here are all the generated files." | Misleading minimal note: `download/` only contains this README because `.gitignore` excludes generated `download/*.pdf`/`*.docx` and later `/download/`. Either remove `download/` or explain how to generate files into it. |
| 16–18 | `eval/research/dependency-report.json`, `fetch-dependencies.py`, `hf-trocr.json` | Registry metadata snapshot & fetch script | `fetch-dependencies.py` fetches `dist-tags.latest` (good for discovery, not for verifying what lockfiles install — caused `onnxruntime-web 1.31.1` vs dev build mismatch). Uses `curl` subprocess instead of `urllib.request`/`requests`. `@techstark/opencv-js` (later cited in 0.5) is not in its package list. |
| 19–27 | `eval/spikes/0.1-recognizer/`: `build-collection-sheet.py`, `collection-sheet.pdf`, `.typ`, `-words.json`, `download-model.py`, `harness.mjs`, `package-lock.json`, `package.json`, `synth-data.py` | Recognizer smoke test & data kit | Missing `tokenizer.json` download; double-BOS bug in `scoreBatch`; metric/zone logic flaws; duplicate "misspellings" (`council`, `holiday`) in `synth-data.py`; ink gate fooled by box rules; hardcoded font dirs; `"license": "ISC"` and failing stub `npm test`. |
| 28–39 | `eval/spikes/0.2-markers/`: `analyze.py`, `detect.js`, `detect_cv2.py`, `detect_sweep.js`, `diagnose.py`, `exp2.py`, `gen_pages.py`, `package(-lock).json`, `render_js.py`, `selftest.js`, `sweep-gen.py` | Marker sweep & cross-check scripts | `analyze.py` span-pairing bug; `detect.js:30` swallows all detector exceptions silently as zero detections; `gen_pages.py` docstring says OpenCV renderer & long-edge 1200 while code uses `render_js` and short-edge cap (`detector_long_edge` JSON key misnamed); `render_js.py` integer-cell rounding means drawn marker size differs slightly from nominal `size_mm` (return value ignored); `selftest.js` and `sweep-gen.py` clean. |
| 40–52 | `eval/spikes/0.3-capture/`: `PROTOCOL.md`, `build-page.js`, `build_calibration.py`, `calib_marker0..3.png`, `calibration-manifest.json`, `calibration-sheet.pdf`, `calibration-sheet.typ`, `capture-page-template.html`, `capture-test-page.html`, `validate-page.js` | Phone camera calibration kit | **Fatal JS syntax error** breaks shipped HTML page. `validate-page.js` re-implements pipeline (with nearest-neighbor instead of browser bilinear canvas downscale), uses naive `dw/210` expected-position heuristic that assumes page width fills full image width, and hardcodes `"long edge"` in comments/report field. Protocol is otherwise clear and practical. Calibration PNGs are 376×376 px rasters (47 px per module × 8 modules) scaled into 16 mm PDF boxes — printed module pitch is 2.0 mm, but raster edges get resampled slightly during PDF rasterization compared with vector PDF shapes. |
| 53–55 | `eval/spikes/0.4-layout/`: `build_sheet.py`, `measure_roundtrip.py`, `sheet-preview-1.png` | Manifest→Typst→raster→homography round trip | Strong deterministic-geometry concept. Missing A–D labels, 41/42 numbering, label collisions, tight margins, OpenCV-only markers/detection, tautological solid-disc fill simulation, non-multiple QR resize to 500×500 (12 px vs 13 px module widths), cross-language JSON float hash risk. |
| 56 | `eval/spikes/0.5-size-speed/collect.py` | Size/speed consolidation | Crashes outside `/home/z/my-project`; hardcodes `encoderOnlyMs: 347`, bubble `"1-2"` s estimate, and `opencv-js` size 14.73 MB not present in `dependency-report.json`; projects 20 handwriting boxes and 160 bubble regions while fixture v2 has **2** handwriting boxes and **260** bubbles. |
| 57–59 | `scripts/consent-form.js`, `package-lock.json`, `package.json` | DOCX consent generator | Writes only to hardcoded `/home/z/my-project/download/consent-form.docx` (ignored by git), never updates `docs/templates/consent-form.docx` automatically. `label()` headings lack `keepNext` (causes orphan heading). `"license": "ISC"`, stub `test` script. |

## 4. What is genuinely good — preserve and build on these

These are real strengths, verified in code and tests, and they should anchor the next phase:

1. **Single geometry source of truth, renderer never recomputes (D3):** `build_sheet.py` builds a `LayoutManifest` in mm and `gen_typst()` places elements with absolute `dx`/`dy` values. This is the correct architecture for machine-readable paper forms. Extending it so the *browser scanner* consumes the exact same JSON manifest (verified by hash in QR) is a strong design.
2. **Deterministic PDF bytes with fixed creation timestamp (S-12):** `build_sheet.py:241-252` explicitly compares two fixed-timestamp compiles against a wall-clock compile. Verified: fixed-timestamp PDFs are byte-identical; tracked calibration and collection PDFs match their generator outputs byte-for-byte. Keep `SOURCE_DATE_EPOCH`/fixed `timestamp` as a required build parameter.
3. **Aspect-preserving crop preference measured:** Spike 0.1 compared `padded` vs `squashed` crops (`synth-data.py:68-77`) and correctly recommended aspect-preserving padding (`exactMatch` 0.564 vs 0.436 in local run; report 0.603 vs 0.449 — padded wins consistently).
4. **Encoder-once batched decoder concept (S-13):** Running the image encoder once per crop and scoring key + alternatives in one decoder batch is the right systems intuition. The repo measured a large speedup over per-variant calls (14× reported). The implementation has bugs and memory bloat (see below), but the architectural direction is right.
5. **Evidence-driven rejection of pre-detection illumination normalization (S-10):** Dropping background-division normalization for marker search because it caused 2/4 marker loss, while keeping it scoped to bubble fill measurement, shows healthy empirical discipline.
6. **Phantom-candidate mitigation & conservative marker policy (S-11, D-21):** Requiring the four expected IDs near expected corners and choosing the candidate *closest* to each expected corner (instead of blindly taking first hit) is a good defensive pattern. I reproduced phantom detections (`129`, `97`, `89`), confirming this is a real `js-aruco2` behavior that the product must handle. Similarly, D-21's rule for shaded digit grids (0 or ≥2 shaded digits in a position → identifier goes to review, never guessed) is sound and protects student matching integrity.
7. **Privacy posture & honest scope boundaries:** Keeping OCR and grading on-device, never machine-reading candidate name/college (`PRIVACY.md` item 5), labelling band scores as estimates from editable tables, stating the app is "formative practice — not tamper-proof and not an official score", and keeping `eval/private/` out of git are all excellent commitments. Low-saturation status colors in the capture page also pass contrast checks (`--muted` #5b6b7d = **5.46:1** on white; green PASS #0a7d43 = **5.21:1**; red FAIL #b3261e = **6.54:1** — all above WCAG AA 4.5:1).
8. **Font embedding & text extractability in Typst PDFs:** `pdffonts` confirms all fonts in the Typst PDFs are **embedded, subset, and have Unicode maps** (`CID TrueType Identity-H emb=yes sub=yes uni=yes`) — so copy/paste, text extraction, and cross-machine printing of glyphs work.
9. **Zero known npm vulnerabilities today:** All three `package-lock.json` trees pass `npm audit` with zero advisories.

## 5. P0 — Critical findings that block Gate 1 or invalidate headline conclusions

### C-01. The Spike 0.3 capture page is dead on arrival — JavaScript SyntaxError in both HTML files

**Files and exact lines:**
- `eval/spikes/0.3-capture/capture-page-template.html:175–177`
- `eval/spikes/0.3-capture/capture-test-page.html` (generated file has the stray line at **line 1455**)

**Root cause:**
Inside the `if (found.length === 4)` block, a leftover `});` from an earlier loop closure survived a refactor (probably a `.forEach(...)` replacement noted in `STATUS.md:24`):

```js
if (found.length === 4) {
  const centres = MANIFEST.cornerIds.map(id => byId.get(id).center);
  });                                  // <-- line 177: stray closure!
  // least-squares scale from known marker-centre distances (mm)
  ...
```

**What I measured:**
Extracting `<script>` blocks and running `node --check`:
- `capture-page-template.html`: script 0 (`/*__ARUCO_INLINE__*/` placeholder) passes; **script 1 fails** with `SyntaxError: Unexpected token ')'` at line 100 of the extracted block (file line 177).
- `capture-test-page.html` (the 57.8 KB self-contained page meant for the owner's iPhone/Android runs): **script 1 fails** identically.

Because JavaScript parses a `<script>` element as one program before executing any statement in it, **the entire `APP` IIFE never runs**: the environment line stays blank, "Check rear camera" does nothing, and selecting a photo from `<input type="file">` does nothing. The capture page is completely non-functional on all phones.

**Why `validate-page.js` gave false confidence:**
- `validate-page.js` never opens or evaluates the HTML page. It duplicates the detection logic in Node (lines 49–96) using a **nearest-neighbor** downscale loop (lines 52–60), whereas the browser page uses `<canvas>` `drawImage` (`sctx.drawImage(full, 0, 0, W, H, 0, 0, dw, dh)`, browser bilinear/area filtering). So even the pixel pipeline tested is not bit-identical to the browser's, despite the report claiming *"The pipeline ... is exactly what the page ... run"* (`SPIKE-REPORT.md:180`).
- `STATUS.md` / `SPIKE-REPORT.md` describe `validate-page.js` as end-to-end validation of the capture page. It validates a parallel reimplementation.

**Additional issues inside the page code (masked by the SyntaxError):**
1. **Expected-corner distance heuristic assumes the page fills the photo width** (`capture-page-template.html:156,162-163`, and identically in `validate-page.js:66,71-72`):
   `pxmmExp = dw / MANIFEST.pageMm[0]` treats `210 mm` as equal to the **entire image pixel width `dw`**, and maps expected mm coordinates without accounting for perspective or rotation. On a real desk photo where the A4 sheet occupies 60–80% of the frame width (Protocol Shot C explicitly uses ~60% of frame), expected corner positions are displaced by tens of percent of page width. With one candidate per expected ID, `d` is unused (every ID keeps its only candidate), so this silently looks fine — **but its entire purpose is choosing between real markers and phantom duplicates of the same ID**, and it biases that choice toward positions that don't exist on the sheet. On a 90°/270° rotated photo, expected portrait positions are completely wrong.
2. **Report mislabels search resolution** (`capture-page-template.html:170`, also `capture-page-template.html` `PROTOCOL` report): `detectionLongEdge: 1200` hardcodes `1200` even though `scale = Math.min(1, 1200 / Math.min(W, H))` (line 144) caps the **short** edge at 1200 px (making the long edge ~1697 px on portrait A4). Also `det` is constructed fresh for every photo (`new AR.Detector(...)` inside the change handler, line 151) — cache it once.
3. **EXIF orientation fallback:** `createImageBitmap(file, { imageOrientation: "from-image" })` (line 137) falls back to `createImageBitmap(file)` without orientation option on older Safari engines. On older iOS versions that can decode with or without EXIF rotation inconsistently.

**Concrete fix:**
- Delete line 177 in `capture-page-template.html`, run `node build-page.js` to regenerate `capture-test-page.html`, and add an automated test that executes the **actual built HTML** in Playwright/Chromium with a synthetic photo fed through `setInputFiles()`:
  ```js
  // tests/capture-page.spec.mjs (Playwright)
  test('capture page loads with zero page errors and measures a photo', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + path.resolve('eval/spikes/0.3-capture/capture-test-page.html'));
    await page.setInputFiles('#photoInput', 'tests/fixtures/sim-photo.jpg');
    await page.waitForFunction(() => JSON.parse(document.getElementById('reportOut').textContent).photo?.markersFound === 4);
    expect(errors).toEqual([]);
  });
  ```
  Also extract inline scripts in `build-page.js` and syntax-check them with `new vm.Script(code)` during build — fails in 50 ms without launching a browser.
- Replace absolute-position candidate selection with **geometry-based set matching**:
  1. Cluster/keep top candidate quads per ID only after a rough homography fit (e.g., RANSAC over combinations of detected candidates of IDs 0–3, minimizing reprojection residual of all four markers simultaneously, and requiring a minimum corner-angle / convex-quad sanity check). `js-aruco2` or OpenCV.js `findHomography` with RANSAC (the product already plans OpenCV.js for homography per D6) handles desk margins, perspective tilt, and arbitrary 90°/180°/270° photo rotation automatically.
  2. Use marker IDs to recover sheet orientation for free: once homography maps `[0,1,2,3]` to the four sheet corners, you know how the sheet is oriented in the image even if the phone rotated.
- Fix report field to `searchShortEdge: 1200`, `searchWidth: dw`, `searchHeight: dh` (and bump `PROTOCOL.md` expectation accordingly).

### C-02. TrOCR verification: double-BOS bug hides high silent-autocorrection rates; metrics and zones are mis-specified

**File:** `eval/spikes/0.1-recognizer/harness.mjs` (and `synth-data.py` for test data).

#### 5.2.1 Root cause: double BOS and wrong teacher-forcing alignment

`harness.mjs:69`:
```js
const rows = texts.map((t) => [BOS, ...tokenizer.encode(t)]);
```
Measured on the exact cached `Xenova/trocr-small-handwritten` tokenizer (Transformers.js 4.3.2):
- `tokenizer.encode("station")` → `[0, 1177, 2]` (`[BOS, 1177, EOS]`)
- So `rows` becomes **`[0, 0, 1177, 2]` = `[BOS, BOS, tok, EOS]`**.

Then lines 72–73 pad with **`EOS` (2)** (`fill(BigInt(EOS))`) instead of `pad_token_id = 1` (`tokenizer.pad_token_id` is **1**), and lines 95–101 score positions `i = 1 … row.length-1`:
- Target at `i = 1` is `row[1] = BOS (0)` — you force the model to assign probability to predicting a **beginning-of-sentence token in the middle of generation**, which is not part of natural target distribution.
- Log-probabilities use `Math.log(Math.exp(rowData[row[i]]) / lse)` where `lse = sum(Math.exp(logits[v]))` — lacks max-logit subtraction for numerical stability (didn't change results here, but can overflow for large logit gaps on other weights).

**Correct teacher forcing for candidate string `s`:**
Let `ids = tokenizer.encode(s, { add_special_tokens: false })` (no BOS, no EOS — for `"station"`, `[1177]`).
- Decoder input tokens: `[bos_token_id (0), ...ids.slice(0, -1)]` (or `[0, ...ids]` — see exact shift below)
- Target labels: `[...ids, eos_token_id (2)]`
- If input = `[0, ...ids]` (length `L_in = ids.length + 1`), then logits index `j` predicts the token at input position `j+1`. If input length is `ids.length + 1` and target length is `ids.length + 1` (`ids` + `EOS`), then `logits[0]` predicts `ids[0]`, `logits[1]` predicts `ids[1]`, …, `logits[ids.length]` predicts `EOS`. That is the simplest consistent pairing: **input `[BOS, ...ids]`, target `[...ids, EOS]`, same length**, pad input with `pad_token_id` (1) and only sum target positions `j < target.length`.
- Average per-token log-probability (`sum / n`, as already intended for length normalization) is right to compare strings of different lengths — otherwise raw summed log-probs bias against longer candidates like `"afternoon"` vs `"noon"`.

#### 5.2.2 Measured impact — fixing the bug destroys the "0% silent autocorrection" headline

Full 176-crop synthetic set (156 non-blank crops: **84** with `written === key` and **72** with `written !== key` after excluding two broken "misspellings" — see §5.2.4). I held the model, crops, contrast strings, and margins identical and changed only teacher-forced scoring/padding/logsumexp:

| Setting | Repo / clean orig mode | **Proper teacher forcing (`fixed`)** | Change |
|---|---|---|---|
| Greedy exact match / CER | 0.500 / 0.118 (report: 0.526 / 0.114) | 0.500 / 0.118 | Unchanged (greedy path independent) |
| **Silent autocorrection** (misspelled written, zone `AUTO_CORRECT`) @ M=0.5 | **1.4%** (1/72; report 2.8%) | **23.6%** (17/72) | **~17× worse than report's 1.4–2.8%** |
| Silent autocorrection @ M=1.0 | **0.0%** (0/72; report 0%) | **15.3%** (11/72) | **Report's headline "0% at margin ≥ 1" does not hold** |
| Silent autocorrection @ M=2.0 | **0.0%** (0/72; report 0%) | **8.3%** (6/72) | Not 0% |
| Auto-accept of correct answers @ M=0.5 / 1.0 / 2.0 | 4.8% / 0% / 0% (report 0%) | **34.5% / 23.8% / 13.1%** (29/20/11 of 84) | Fixing scoring *uncovers* real auto-accept signal |
| Review rate @ M=0.5 / 1.0 / 2.0 | 88.5% / 94.2% / 95.5% | **65.4% / 75.6% / 86.5%** | Review is lower, but… |
| **Share of all `AUTO_CORRECT` decisions that are wrong** (false-discovery rate of auto-accept) @ M=0.5 / 1.0 / 2.0 | 20.0% (1/5) / n/a / n/a | **37.0% / 35.5% / 35.3%** (17/46, 11/31, 6/17) | **Over one-third of auto-accepted answers are wrong at every margin** |

*(Earlier variant keeping EOS inside input also fixed the extra BOS and gave 20.8% / 15.3% / 6.9% silent autocorrection — the conclusion is invariant across reasonable fixed-teacher-forcing variants.)*

**Interpretation:** On this synthetic smoke set (and the report is right that real handwriting is still needed for final thresholds), margin `M` is only trading *coverage* for *slightly fewer* errors, not producing a high-precision auto-accept rule. The original code's double-BOS penalty artificially suppressed the `accScore > bestCon.s + M` branch, creating a mirage of safety (0% auto-accept of correct answers). **Gate 1 bar 1 ("mechanism verified") should be re-opened** and re-tested with corrected scoring and a candidate-set design that includes what was actually read.

#### 5.2.3 `AUTO_INCORRECT` rule and metric definitions are logically flawed

In `harness.mjs:157–161` and `178–182`:
```js
const dLitKey = editDistance(rec.literal, row.key);   // OCR greedy literal vs KEY
!literalMatches && accScore < bestCon.s - M && dLitKey >= 2 ? "AUTO_INCORRECT" : "REVIEW"
```
Problems:
1. **`AUTO_INCORRECT` can never fire for an accurately read one-letter misspelling.** If a student writes `"statoin"` for key `"station"` and OCR reads `"statoin"` correctly (`literalMatches = false`, `dLitKey = 1`), `dLitKey >= 2` is **false**, so the zone is always `REVIEW` — never `AUTO_INCORRECT` — no matter how strongly the contrast string beats the key. Only strings the OCR already mangled by ≥2 characters can be auto-marked wrong. This is backwards for IELTS where the dominant failure is **1-letter misspellings that TrOCR autocorrects** (the exact problem Spike 0.1 was created to study).
2. **Why does `dLitKey` (OCR literal vs key) gate an image-score comparison at all?** `accScore` is the teacher-forced likelihood of `row.key` given the image, and `bestCon.s` is the max teacher-forced likelihood of a string variant. Whether the key should auto-fail should depend on likelihood ratios / calibrated confidence (`accScore` vs probability of the actual literal hypothesis), not on an edit-distance heuristic between greedy output and key.
3. **`falseAcceptRate` (line 187) is not a false-accept rate and is not independent of bar 1:**
   ```js
   silentAutocorrectRate: wrongAutoAccepted / misspelled.length
   falseAcceptRate:       wrongAutoAccepted / g.length
   ```
   Both metrics share the **exact same numerator**. The only difference is the denominator — `falseAcceptRate` is `silentAutocorrectRate × (misspelled / allGraded)`. Simply changing how many correct vs wrong words you put in the test dataset lowers `falseAcceptRate` without changing model behavior at all. Standard definitions:
   - **False Accept Rate (FAR) of wrong answers** = `P(AUTO_CORRECT | written !== key)` — which *is* bar 1's silent autocorrection rate, so having both as separate pass bars (bars 1 and 4) is currently double-counting one quantity.
   - If bars 1 and 4 are meant to be distinct, define:
     - Bar 1 (misspelling rescue rate): `P(AUTO_CORRECT | written !== key)` — target ≤ 3%.
     - Bar 4 (**auto-accept false-discovery / precision error**): `P(written !== key | AUTO_CORRECT)` = `wrongAutoAccepted / totalAutoAccepted` — target ≤ 0.5% (equivalently auto-accept precision ≥ 99.5%). Under that standard definition, `fixed` mode at M=1.0 has **35.5%** error among auto-accepted — nowhere near 0.5%.
4. **No metric tracks false auto-rejection of correct answers** (`P(AUTO_INCORRECT | written === key)`), even though wrongly auto-marking a correct student's work as wrong is one of the most damaging classroom errors.
5. **Contrast set blind spots (`contrastSet`, lines 45–60):**
   - Generates only transpositions, deletions, doublings, and `ie/ei, a/e, o/u` swaps from **`row.key`**, capped at **40** in insertion order. Substitution typos (`b/d`, `m/n`, `r/v`, `c/e` — except isolated swaps), insertions, and phonetic substitutions are largely missing, and later variants are silently truncated by `.slice(0, cap)`.
   - Regex `/^[a-z]+$/` **rejects all digits, hyphens, spaces, and apostrophes**. For a hyphenated IELTS answer like `"check-in"`, almost every single-letter edit still contains `-` and is rejected — so `contrastSet("check-in")` ends up with only strings where the hyphen itself was deleted (e.g. `"checkin"`, transpositions not touching hyphen are dropped!). Numeric answers (`"42"`, `"2026"`) produce **zero** contrast strings (`contrast = []`, `bestCon.s = -Infinity` — then `accScore > -Infinity + M` is trivially true if `literalMatches`, and if OCR misreads `"42"` as `"4"` with `dLitKey=1`, zones behave degenerately).
   - **`rec.literal` (the greedy OCR reading itself) is not in the scored candidate list!** You compare `P(key | image)` against synthetic mutations of `key`, without scoring `P(rec.literal | image)` (or the top-N beam hypotheses) to see what competing string the model actually prefers given the pixels.

**Better decision architecture (research- and code-grounded):**
1. **Candidate set for teacher-forced scoring** = `{ row.key, ...ukUsVariants(row.key) }` ∪ `{ rec.literal, ...beamHypothesesFromNBest }` ∪ `{ constrained single-edit neighbors within edit distance 1 }` (cap size by *logit margin under a cheap pre-score* or top-K after short beams, not blind insertion order), and explicitly include raw-byte/token candidates when numbers/units are allowed by the question instruction.
2. Fix teacher forcing with explicit `attention_mask` / slicing (`input_ids` as `[BOS, ...ids]`, targets `[...ids, EOS]`, pad id `1`, logsumexp with max-shift). Read BOS/EOS/PAD from `tokenizer` (`bos_token_id`, etc.), never hardcode `0`/`2`/`1` (`harness.mjs:28` hardcodes `const BOS = 0, EOS = 2`).
3. **Decide zones from calibrated posterior over hypotheses**, not raw `accScore > bestCon + M` alone: normalize scores over the candidate set (`softmax` of length-normalized log-likelihoods or calibrated temperature) and require the posterior probability of `key` (or accepted equivalent variant) to exceed a high bar (e.g. ≥ 0.995 on held-out validation) for `AUTO_CORRECT`; require posterior of wrong alternatives high and confidently *written-as-wrong* evidence for `AUTO_INCORRECT`; otherwise `REVIEW`.
4. **Do not auto-mark wrong (`AUTO_INCORRECT`) unless explicitly intended** — for a practice tool, default policy should be **two zones** (`AUTO_CONFIRMED` vs `REVIEW`) until real-data studies prove `AUTO_INCORRECT` is safe. In a classroom setting, uncertain always means human review.
5. Add a proper **risk–coverage curve** (auto-accept precision vs % auto-accepted across all margins/temperatures) to the report — a single 3-point margin sweep hides precision behavior.

#### 5.2.4 Synthetic data & blank gate bugs (`synth-data.py` and `harness.mjs:131`)

- **Two "misspellings" are identical to the correct word:**
  - `synth-data.py:35`: `("council", "council".replace("c", "c"))` — `.replace("c", "c")` is a no-op! Intended misspelling was probably `"concil"` or `"councel"`.
  - `synth-data.py:38`: `("holiday", "holiday")` — identical strings.
  - These 2 pairs × conditions × 2 variants produce rows with `condition: "misspelt"` yet `written === key`, silently removed from the `misspelled` denominator (`written !== key`) and added to `correct`. That is why 52 nominal `"misspelt"` rows per condition pair yield only **48** wrong-written `"misspelt"` crops (plus 24 from `"messy"` = **72** total). Assert `written != key` for every row labeled `condition == "misspelt"`.
- **The 1% ink blank gate (`harness.mjs:131`: `row.ink < 0.01`) fails on real printed boxes and penalizes padded faint writing:**
  - `ink` in `synth-data.py:80-81` is fraction of pixels `< 128` over the **entire 320×320 square**, which includes white padding bands added for aspect preservation.
  - The real short-text boxes in `build_sheet.py:205-206` draw a **rectangular border** (0.4pt) and an internal **baseline line** (`luma(120)` ≈ gray 120) inside every box. I computed the dark-pixel fraction of an *empty* ruled box matching those dimensions at phone capture resolutions:
    - At 11.8 px/mm, an empty ruled box crop has **1.98% pixels < 128** (tight to box edge) to **3.01%** (2 mm margin included), and **2.57–3.46% pixels < 180** — **well above the 1% threshold**.
  - Result: empty printed boxes with borders/baselines will pass the blank gate and be fed to TrOCR, which commonly hallucinates words on horizontal rules; conversely, a very faint pencil stroke on a small word inside a large padded square might dip near 1%. Blank detection should measure **excess ink above the locally estimated printed-template background** (compare against a pristine render of the box from the layout manifest, or measure ink inside an inner ROI excluding border and baseline ±1 mm band, using adaptive threshold relative to local paper white).
- **Synthetic training/eval mismatch:** `synth-data.py` draws isolated black text on white 320×320 squares with no box border or baseline line, while real crops from `build_sheet.py` have both a border and a horizontal baseline running through/under handwriting. Always include border/line background (or mask them out cleanly) when testing the recognizer — border lines frequently confuse TrOCR into emitting punctuation or extra characters.

### C-03. Sheet layout fails on candidate usability: missing A/B/C/D labels, items 41–42 on a 40-item exam, collisions, and margin hazards

**File:** `eval/spikes/0.4-layout/build_sheet.py` (and generated PDF `out/sheet1.pdf` / preview PNG `sheet-preview-1.png`).

I measured text bounding boxes with PyMuPDF and viewed rendered pages at 120 DPI. These defects passed Spike 0.4's "all region errors ≤ 0.3 mm, **PASS**" because the round-trip test only compares circle positions and border positions against the manifest — it never checks whether a human can use the form.

1. **No `A`, `B`, `C`, `D` option labels anywhere in the question grid.**
   - `build_sheet.py:191-201` draws column headers only for `"1-20"` and `"21-40"`, then prints `{b["q"]}.` for `option == "A"` rows. It **never prints `A`, `B`, `C`, or `D`** over/below the four bubbles.
   - Looking at the rendered image (`sheet-preview-1.png` and `sheet1.pdf`), every question row is `1.  ○ ○ ○ ○` with four indistinguishable circles. A candidate cannot know which bubble corresponds to which option without guessing. (Ironically, `SPIKE-REPORT.md:195` mentions *"column headers"* in the spacing lesson — they don't exist in `gen_typst`.)
   - **Fix:** Draw `A`, `B`, `C`, `D` column headers centered above each option column (`x = b["cx"]` with `text(align: center)` inside a fixed-width box so alignment is exact), and add an explicit layout-contract rule that every question option group has labeled columns. Also print letter labels or bracket rings (`[A]`) if needed for photocopy legibility.

2. **42 questions on an IELTS-style 40-question sheet.**
   - Questions 1–40 are bubbles (`for q in range(1, 41)`, lines 64–75), then two handwriting boxes are numbered `41.` and `42.` via `{41 + t["index"]}.` (line 207).
   - IELTS Listening and Reading each have **40 questions** (timed 30 and 60 minutes respectively; official test format per IELTS). Numbering short-answer items 41 and 42 breaks IELTS authenticity. More fundamentally, `STANDARDS.md:66` admits bubbles for L/R are a deliberate departure from official written-line sheets — so be explicit whether the fixture is a generic OMR test or an IELTS-format practice sheet, and number items `1..40` consistently according to the section plan (e.g., MCQ questions 1–10 + short-text questions 11–30 + …, rather than always appending handwriting at the end).
   - Also, header instructions (`build_sheet.py:172-173`) never explain which questions are MCQ vs handwritten short answer or word limits ("Write NO MORE THAN TWO WORDS AND/OR A NUMBER" is a core IELTS convention that drives word-count constraints on OCR).

3. **Label collisions with `nameBox` border (measured in mm):**
   - `nameBox` rect (`build_sheet.py:108`): x = 20.0–90.0 mm, y = 45.5–**54.5** mm.
   - Typst `#place(dx: 20mm, dy: 54.5mm, text(...))` (line 180) places the **top** of the text block at `dy = 54.5 mm` (Typst `place` positions top-left, not baseline). Measured PDF bbox for `"Student ID (7 digits):"`: **`[20.00, 54.28, 42.51, 56.75]` mm** — top of glyphs at **54.28 mm**, which is **0.22 mm above `nameBox` bottom edge (54.5 mm)**. Visually in the rendered PNG the text sits directly on the rectangle's bottom border line.
   - `"Section:"` label (`build_sheet.py:181`) has bbox `[80.00, 54.28, 88.92, 56.75]` — also overlapping `nameBox` bottom border (y=54.28 < 54.5), and horizontally inside `nameBox`'s span (`80–88.92` within `20–90`), so the "Section:" label sits visually under the Student name box rather than clearly anchored above its own write boxes (`digitWriteBoxes` y = 58.0 mm, leaving 1.25 mm gap below label bottom 56.75 mm).
   - **Fix:** Put `nameBox` and `collegeBox` higher or shorten height (e.g., y=45–53 mm), place ID/Section labels in a dedicated non-overlapping row (e.g., y=54.5–57 mm bbox), and assert `bbox_intersection(label, box_rect).area == 0` in CI.

4. **Margins below printer-safe limits (measured):**
   - Answer sheet (`sheet1.pdf`):
     - Instruction line 2 (`Write your name and college in BLOCK CAPITALS…`, line 173): bbox `[20.00, 37.25, 205.57, 40.07]` mm → **right margin = 210 − 205.57 = 4.43 mm**. *(Precision note: the text is not cut off by the PDF page edge — it ends at x=205.57 mm — but 4.43 mm is inside the typical 5–6 mm non-printable area of consumer laser printers and inkjets.)*
     - Footer line 2 (`Not affiliated with…`, line 211): bbox ends at y = **292.59 mm** → **bottom margin = 4.41 mm**. The footer text is legally/branding-mandated by D-22 on every sheet — if it clips off on a teacher's printer, D-22 fails in real use.
     - Bottom text boxes (`y = 275..283 mm`, lines 96–100) end at 283 mm while bottom fiducials extend down to y = 285 mm (`297 - 12 = 285` outer edge; fiducials at x=12–28 mm, boxes at x=34–168 mm so horizontally separated — good — but visually squeezed into the fiducial band).
   - Calibration sheet (`calibration-sheet.pdf`):
     - Footer ends at y = 291.59 mm → **bottom margin 5.41 mm** (borderline for printers with 5–6 mm hardware margins).
     - Right-hand ruler ticks (`build_calibration.py:81`) extend from `dx = 196 mm` to `196 + 4 = 200 mm` → **right margin 10.00 mm** (acceptable, but labels for right ruler ticks don't exist while caption says `"30-120 mm (right)"` — see item 7 below).
   - Collection sheet (`collection-sheet.pdf`):
     - Footer ends at y = 292.59 mm → **bottom margin 4.41 mm**.
     - Minimum right margin = **12.60 mm** (instruction text reaches x ≈ 197.4 mm). Other content (boxes end at x = 170 mm) is fine.

5. **US Letter is advertised but unsupported by generators — and this geometry breaks badly on Letter:**
   - README (Track 1) and `STANDARDS.md:20` promise US Letter option (ANSI/ASME Y14.1: **215.9 × 279.4 mm**).
   - All generators hardcode `210mm × 297mm` and `PAGE_W_MM=210, PAGE_H_MM=297` (`build_sheet.py:23,105,160`, `build-collection-sheet.py:31`, `build_calibration.py:22,59`). Every tracked template PDF is A4 (`docs/templates/` has zero Letter files). `measure_roundtrip.py:18` also hardcodes `210, 297`.
   - Simply changing the page size to Letter (17.6 mm shorter) while keeping these absolute mm positions (verified by evaluating the script's formulas with `PAGE_H_MM = 279.4`):
     - Bottom fiducials span **y = 251.4 to 267.4 mm**.
     - Last question row (`QUESTIONS_Y0 = 137`, row 19 → `137 + 19×6.5 = 260.5 mm` bubble center, bubble bottom **262.6 mm**) **lands inside the bottom fiducial Y-band (251.4–267.4 mm)**.
     - Short-text boxes at **y = 265–273 mm** and **275–283 mm** collide with the bottom markers and the second box **extends past the 279.4 mm page bottom** by 3.6 mm.
   - **Fix:** Compute layout vertically from page height (`computeLayout(pageFormat)` with bottom-anchor constraints for fiducials/footer), and run the overlap/page-bounds validator on **both** A4 and Letter from the same `computeLayout` function. Better: keep layout in JS (`packages/omr-schema`) shared by desktop & PWA so Rust/Python/Typst never re-implement positions.

6. **Spacing lesson implemented by magic numbers instead of contract rules:**
   - Digit row labels (`0–9`) are placed at `origin_x - 6.0` (`x = 14 mm` for Student ID, `x = 74 mm` for Section) with `text(size: 6pt)` (`build_sheet.py:190`). Because Typst `place` aligns text block top (not vertical center) to `dy = y - 1.2 mm`, 6pt glyphs (~2.1 mm cap height) are visually off-center relative to bubble centers — visible in the rendered sheet as row digits sitting slightly high relative to circles (or slightly low depending on ascender metrics).
   - In Typst, wrap labels in a fixed-size box and center content: `place(dx: ..., dy: ..., box(width: 4mm, height: 4.2mm, align(center + horizon, text(...))))` so label center == bubble center exactly.

7. **Calibration sheet ruler & collection sheet label bugs (minor but real):**
   - `build_calibration.py:72-82`: top ruler ticks run from x = 20 to 190 mm (labels 20, 70, 120, 170 every 50 mm starting 20 — caption says `"labels every 50 mm (top)"` which is fine), right ticks loop `k in range(10)` with `y = 20 + k*10` then `dy = y + 30` (so y = 50, 60, …, 140 mm) — caption says `"30-120 mm (right)"`, which **does not match** the drawn 50–140 mm positions! Fix loop coordinates or caption to match (`y = 50..140` vs text `30-120`).
   - `build-collection-sheet.py:46` prints `(deliberate misspelling)` next to misspelled words on the **writer's** copy sheet in `luma(150)`. Measured in the PDF span data: `luma(150)` renders as RGB `(150, 150, 150)` (`#969696`) — **contrast ratio 2.96:1 on white at 7pt font** (fails WCAG AA's 4.5:1 small-text ratio). By contrast, `luma(90)` renders as RGB `(90, 90, 90)` (`#5a5a5a`, **6.90:1** contrast — good, so the labels on `build_sheet.py:175,180,211` are fine).
   - More importantly than contrast, printing `(deliberate misspelling)` on the participant's sheet **primes writers about which items are misspelled**. Writers will naturally slow down and write those words more carefully than normal exam handwriting — biasing the exact misspelling condition Spike 0.1 is meant to study. Remove `(deliberate misspelling)` from the participant-facing sheet entirely (keep the note in `collection-words.json` for the organiser only).
   - Keep all text that a participant must read at `luma(0)` or `luma(90)` or darker, never `luma(150)`. Keep `luma(90)` labels clear of all bubble measurement windows by CI geometry assertions rather than eye-balling.

### C-04. `analyze.py` pairs vertical pixel spans with horizontal mm widths — the "2.6% px/mm error" is a script artifact

**File:** `eval/spikes/0.2-markers/analyze.py:30–46`.

```python
w_mm, h_mm = 210.0 - 2 * (12.0 + s["size_mm"] / 2.0), 297.0 - 2 * (12.0 + s["size_mm"] / 2.0)
d_expected = np.array([w_mm, w_mm, h_mm, h_mm, 1.0])   # dead code (overwritten below)
d_px = np.array([np.linalg.norm(tr - tl), np.linalg.norm(bl - tl) * 0 + np.linalg.norm(br - tr),
                 np.linalg.norm(bl - tl), np.linalg.norm(br - bl), np.linalg.norm(tr - bl)])
# top, top2, left, bottom, diagonal — recompute properly:
d_px = np.array([np.linalg.norm(tr - tl), np.linalg.norm(br - tr),
                 np.linalg.norm(bl - tl), np.linalg.norm(br - bl),
                 np.linalg.norm(tr - bl)])
d_exp = np.array([w_mm, w_mm, h_mm, h_mm, np.hypot(w_mm, h_mm)])
```

**The bug:**
`d_px` order is `[top, right_vertical, left_vertical, bottom_horizontal, diagonal]`:
- Index 1 is `‖br − tr‖` = **right vertical edge** (length ≈ `h_mm` ≈ 261 mm), but `d_exp[1]` is **`w_mm`** (≈ 178 mm)!
- Index 3 is `‖br − bl‖` = **bottom horizontal edge** (length ≈ `w_mm` ≈ 178 mm), but `d_exp[3]` is **`h_mm`** (≈ 261 mm)!

Two of the five measurements are paired with the wrong physical length (an 83 mm swap), pulling the least-squares scale `est` off by ~2.6%. Lines 37–39 contain a half-finished calculation that is immediately overwritten by lines 41–43, and the comment says `"top, top2, left, bottom"` — someone pasted a fix that changed `d_px` ordering without changing `d_exp` (or vice versa).

**Measured before vs after (on the repo's 960-scene run, `out/scenes.json` + `out/results-aruco.json`):**

| Scene set / formula | Median px/mm error % | p95 % | Max % |
|---|---|---|---|
| `analyze.py` as-is (its own inclusion filter, all scenes with 4 found) | **2.639%** (matches report's "2.6%") | 3.81% (report quotes 3.95% from earlier run) | 8.17% (report 7.3%) |
| Fixed pairing on non-perspective scenes only | **0.015%** | **0.048%** | **0.074%** |
| Fixed pairing on perspective scenes included (one global scalar) | 0.018% | 2.53% | 6.01% |

Correct `d_exp` for `d_px = [‖tr−tl‖, ‖br−tr‖, ‖bl−tl‖, ‖br−bl‖, ‖tr−bl‖]` is `[w_mm, h_mm, h_mm, w_mm, hypot(w_mm, h_mm)]` (or reorder `d_px` to `[top, bottom, left, right, diag]`). Also remove dead lines 35–39.

**Methodological issue beyond the swap:**
- `analyze.py` includes `perspective` and `hard` scenes in `pxmm_err` even though a perspective-warped page has **non-uniform local scale** — a single global isotropic px/mm cannot be exact under perspective. Report px/mm accuracy only on rectified images (or measure local homography Jacobian at each bubble/grid region).
- `SPIKE-REPORT.md:145-146` cites this 2.6% figure as *"feeds the ≥ 8 px/mm gate with a safety margin"*, and 0.3 capture measured 5.1% error. Once the estimator is fixed, measure how much of the remaining px/mm error is detector corner-mean bias (marker centers computed as mean of 4 corners at 1200 px search scale) vs true scale — you can likely tighten capture guidance and reduce false FAILs on borderline phones.
- Also in `detect.js:28-32`: `catch (e) { markers = []; }` silently swallows **all** exceptions from `det.detectImage` and records them as zero detected markers. Log exception counts and error messages separately in results JSON — a systemic library crash should fail CI loudly, never be averaged into a "detection miss" rate. `detect_sweep.js:19` doesn't even wrap `detectImage` in try/catch (inconsistent failure handling between 0.2's two detectors).

### C-05. Model downloader omits `tokenizer.json` and uses mutable `resolve/main` URLs without integrity hashes

**File:** `eval/spikes/0.1-recognizer/download-model.py`.

**Bugs found:**
1. **Missing `tokenizer.json` in `FILES` (lines 12–20):**
   `FILES` downloads `config.json`, `preprocessor_config.json`, `tokenizer_config.json`, `special_tokens_map.json`, `sentencepiece.bpe.model`, and the two ONNX files — **it never downloads `tokenizer.json`**.
   `harness.mjs:35` calls `AutoTokenizer.from_pretrained(MODEL)`. Transformers.js 4.3.2 needs `tokenizer.json` (fast tokenizer). I verified in an isolated temp directory containing only the files `download-model.py` downloads (no `tokenizer.json`), with `env.allowLocalModels = true` and `env.allowRemoteModels = false`:
   ```
   tokenizer FAILED without tokenizer.json:
   `local_files_only=true` or `env.allowRemoteModels=false` and file was not found locally at ".../tokenizer.json"
   ```
   So **following `download-model.py` on a clean machine and running `node harness.mjs` crashes immediately** at line 35 before processing any crop. (The model weights and processor configs load fine; only the tokenizer fails.)
2. **Mutable branch reference `resolve/main` (line 22) with no SHA-256 verification:**
   Every download URL is `https://huggingface.co/Xenova/trocr-small-handwritten/resolve/main/{rel}`. `main` moves. Re-running the downloader in six months can silently pull different weights or tokenizer merges, invalidating deterministic benchmark comparisons. `eval/research/hf-trocr.json` already records the exact commit `sha` and `siblings` — pin by commit SHA in the URL (`.../resolve/{COMMIT_SHA}/{rel}`), and record/verify SHA-256 hashes of every downloaded artifact.
3. Dead line 21: `out = os.path.join(DEST, rel.replace("/", "_").replace("onnx_", "onnx/"))` is immediately overwritten by line 22 `out = os.path.join(DEST, rel)` — remove.
4. `harness.mjs:24-25` sets `env.localModelPath` and `env.allowRemoteModels = false` in **Node** — correct for Node because Transformers.js defaults `allowLocalModels = true` outside browsers. **But do not copy this verbatim into a browser Worker in Phase 4**: in `@huggingface/transformers` 4.3.2 source (`src/env.js:259`), `allowLocalModels` defaults to **`!(IS_BROWSER_ENV || IS_WEBWORKER_ENV || IS_DENO_WEB_RUNTIME)` = `false`** in browsers/workers. With `allowLocalModels` left false and `allowRemoteModels = false`, a browser port copying `harness.mjs` will refuse both local and remote model files and fail to load. Set `env.allowLocalModels = true` explicitly in the browser worker and `env.backends.onnx.wasm.wasmPaths` to self-hosted local paths so ONNX Runtime WASM does not default to fetching from jsDelivr CDN.

**Fix for `download-model.py`:**
- Add `"tokenizer.json"` and `"generation_config.json"` to `FILES`.
- Pin `REVISION = "…commit sha from hf-trocr.json…"` and download `resolve/{REVISION}/…`.
- Write `models/manifest.json` with `{filename: {sha256, bytes}}` and verify on startup in `harness.mjs` (fail fast with actionable message if a file is missing or hash mismatches).
- Cross-check `tokenizer.json` hash against tokenizer config so vocab mismatches between model and tokenizer are impossible.

### C-06. QR density budget: 1,200 bytes in 25 mm cannot be decoded at phone capture gates

**Where:** `docs/STANDARDS.md:33` and `docs/DECISIONS.md:20,92` set D7: *byte budget ≤ 1,200 B* for the printed sheet QR, ECC level M, quiet zone ≥ 4 modules, 25 mm square (`build_sheet.py:27` `QR_MM = 25.0`).

**Payload vs physical density math (computed with Python `qrcode`, same library as `build_sheet.py`):**

| Payload (byte mode, ECC M) | QR version | Data modules | Modules incl. 4-module quiet zone (each side) | Module pitch at 25 mm square | Pixels per module @ 8 px/mm (bubble gate) | Pixels per module @ 11.8 px/mm (handwriting gate) |
|---|---|---|---|---|---|---|
| 24 B | v2 | 25 × 25 | 33 | 0.758 mm | 6.06 px | 8.94 px |
| 50 B | v4 | 33 × 33 | 41 | 0.610 mm | 4.88 px | 7.20 px |
| 80 B | v5 | 37 × 37 | 45 | 0.556 mm | 4.44 px | 6.55 px |
| 200 B | v10 | 57 × 57 | 65 | 0.385 mm | **3.08 px** | 4.54 px |
| 500 B | v17 | 85 × 85 | 93 | 0.269 mm | **2.15 px** | 3.17 px |
| 1,200 B | v29 | 133 × 133 | 141 | **0.177 mm** | **1.42 px** | **2.09 px** |

Note two facts many people miss about `qrcode` + `manifest["qr"]["rect"]`:
- The 25 × 25 mm `rect` (`build_sheet.py:122,168`) is filled by `qr.png` which **includes the 4-module quiet border inside it** — so the actual QR symbol body is only `25 × 33/41 = 20.1 mm` for the fixture's 57-byte code, and `25 × 133/141 = 23.6 mm` for v29.
- Even at 300-dpi laser print, v29 module pitch is `0.177 mm / 25.4 × 300 = 2.09 px` per module. After ordinary printer toner spread, 300-dpi rasterization interpolation, B/W photocopying, and camera JPEG compression, **1.42 px/module (at the 8 px/mm bubble gate)** and **2.09 px/module (at 11.8 px/mm)** are below reliable sampling Nyquist (you want ≥ 3 px/module after blur, ideally 4+).

**Measured decode rates (OpenCV `cv2.QRCodeDetector` on homography-rectified QR ROIs, 20 randomized trials per cell):**

| Payload | Capture resolution | Clean perspective-warped render | With perspective + blur + noise + JPEG 80 |
|---|---|---|---|
| 24 B (v2) | 8 px/mm | **20/20** | **20/20** |
| 50 B (v4) | 8 px/mm | **20/20** | **20/20** |
| 50 B (v4) | 11.8 px/mm | **20/20** | **20/20** |
| 80 B (v5) | 8 px/mm | **20/20** | **16/20** |
| 200 B (v10) | 8 px/mm | **0/20** | **0/20** |
| 200 B (v10) | 11.8 px/mm | **20/20** | **20/20** |
| 500 B (v17) | 11.8 px/mm | **0/20** | **4/20** |
| 1,200 B (v29) | **8 px/mm** | **0/20** | **0/20** |
| 1,200 B (v29) | **11.8 px/mm** | **0/20** | **0/20** |

*(Note: OpenCV `QRCodeDetector` is a proxy for the pinned product decoder `zxing-wasm 3.1.9`; decode with `zxing-wasm` in CI as the authoritative gate. The point stands physically: 2 px/module after blur is near the resolution limit regardless of decoder.)*

**Why `SPIKE-REPORT.md` Bar 8's "QR decodes … PASS" did not test D7:**
Fixture v2's QR payload (`build_sheet.py:228-232`) is only ~57 bytes (`{"h":..., "t":"spike-fixture", "v":2}`) → a spacious **version 4** code. Passing decode on v4 says nothing about whether the D7 budget (1,200 B → v29) works. Bar 8's claim conflates the tiny fixture payload with the design budget.

**Product-grade QR design recommendation:**
1. **Shrink the printed public sheet QR payload to ≤ 48–64 bytes binary** (measured v2 24 B gets 20/20 and v4 50 B gets 20/20 at 8 px/mm even under stress). Encode in **byte mode**, not hex/base64 strings:
   - `schemaVersion` (1 B)
   - `templateId` (2 B, uint16)
   - `dictionaryCode` (1 B — pins marker family/version so scanner never guesses dictionary)
   - `layoutHash` truncated to **16 bytes** (128-bit SHA-256 prefix, collision/forgery-safe for template identification)
   - Optional `manifestUrl`/`keyId` compact integer (4 B)
   Total ≈ 24–32 B → QR version 2–3, module pitch ~0.7 mm → ~5.6 px/module at 8 px/mm. Keep full manifest JSON off the QR (hash proves match to layout the app already has).
2. **Unlock QR for `.omrkey`:** an AES-256 key is **32 raw bytes** — pass a `Uint8Array` in byte mode (do not hex-encode to 64 characters unless needed for manual typing; if human entry is needed, offer a separate short numeric passcode derived via HKDF/Argon2id or short digest check). Keep total Unlock QR payload ≤ 50 B (key 32 B + bundle ID 8 B + nonce/version fields) so the Unlock QR also decodes effortlessly at 8 px/mm. Test both QRs with `zxing-wasm` on warped/photocopied photos in CI.
3. **Fix `qr_png()` resampling distortion (`build_sheet.py:141-149`):**
   `qrcode.make` renders `box_size=10` (integer 10 px per module: 410×410 px for v4's 41 modules), then line 148 resizes to `500 × 500` with `cv2.INTER_NEAREST`. `500 / 41 = 12.195` px/module is non-integer — I verified in `out/qr.png` that horizontal transitions land at columns `60, 73, 85, 134, …` (steps alternating **13 px, 12 px**). Every module has slightly different printed width (some 12 px, some 13 px).
   - **Better fix:** render QR directly as **vector SVG or Typst `rect` modules** from the QR matrix at exact integer multiples of module pitch in mm (`moduleMm = 25 / totalModules`), zero raster resampling. Same for ArUco markers — pure vector PDF geometry is crisper at every DPI than embedded 378px PNGs.
   - Also clarify in the schema whether `manifest["qr"]["rect"]` denotes symbol-only bounds or bounds including quiet zone (currently it includes quiet zone, while `STANDARDS.md` says quiet zone ≥ 4 modules — easy for a future developer to double-count or under-size).

### C-07. Strategic timing risk: IELTS is ending paper-based Listening & Reading from mid-2026

**Primary source:** IELTS official news, *"Updates to IELTS test delivery"* (published 5 March 2026), `https://ielts.org/news-and-insights/updates-to-ielts-test-delivery`:
> *"Therefore, after careful review, from mid-2026, we will no longer offer IELTS as a paper-based test. All IELTS tests will be delivered on computer. Exact timelines will vary by market."*

Companion official pages:
- `https://ielts.org/organisations/ielts-for-organisations/test-types/ways-to-take-ielts/updates-to-ielts-writing-test-delivery-mode` — *Writing on Paper* is a hybrid option in selected countries where Listening (30 min) and Reading (60 min) are **on computer**, and only Writing tasks are handwritten on paper (not available for UKVI SELT).
- British Council test-day guidance (`https://takeielts.britishcouncil.org/what-is-ielts/test-day-advice` and `…/computer-writing-on-paper`): black ink pen required/provided (pencil not allowed in Writing on Paper).

**What this means for iOMR's positioning (calibrated to what your docs actually claim):**
Your repo correctly states the app is an **IELTS-style practice** tool, not an official test-sheet transfer product, and it explicitly notes (`STANDARDS.md:66`) that using bubbles for L/R is a deliberate departure from the official written-line answer sheets. Still, two pillars of the stated motivation weaken rapidly from mid-2026:

1. `STANDARDS.md:3-4` and §5 say iOMR produces paper sheets *"in the conventions candidates meet on real IELTS-style paper tests, so that practice transfers to the real exam room"* and maps official L/R paper-answer-sheet conventions. From mid-2026 (market by market — many large markets such as Malaysia, Pakistan, Vietnam, Bangladesh already went computer-only in 2024–Feb 2026), candidates will not sit paper L/R exams at all. Practicing paper bubble transfer conventions for L/R transfers less directly to typing into a computer L/R interface.
2. Even for handwriting practice, official *Writing on Paper* (where offered) involves **writing full Task 1 / Task 2 essays**, not 1-word vocabulary answers in 8 mm boxes with bubbles. iOMR's short-word boxes train vocabulary spelling under IELTS rules (useful for Listening on computer? On computer IELTS Listening you type short words, so spelling still counts — typing practice is closer to real delivery, but handwriting vocabulary practice remains a personal preference).

**Recommended strategic pivot (do not abandon the strong OMR/geometry work):**
- **Broaden Track 1's identity from "IELTS practice tool" to "offline paper assessment & practice generator"** with pluggable exam profiles:
  - General teacher quizzes, mock exams, exit tickets, university entrance practice, and non-IELTS paper-based exams (there is a global market of classroom OMR practice far larger than official IELTS L/R answer sheets). The repo's generic A–D bubble + shaded digit grid engine is already 95% of a general classroom OMR tool.
  - Keep an "IELTS-style spelling & short-answer practice" template for learners who value handwriting/spelling drills (clearly marketed as a **vocabulary/spelling trainer**, not as simulating exam-room L/R paper delivery), plus a future **typed-answer practice mode** in the desktop/PWA app for computer-delivered exam familiarity.
- Add a **country/market date config** if you target specific regions for paper IELTS practice (check local British Council / IDP booking availability rather than assuming global cutover on one date).
- Align printed instructions with the pen convention you choose: `STANDARDS.md:24` says pen-first (black ballpoint), while `build_sheet.py:172` prints *"use a dark pen or pencil"* and `STANDARDS.md:68` prints *"dark pen or pencil"*. Standardize on one wording and cite the official convention you follow.

### C-08. IAM non-commercial license risk already applies to the base TrOCR weights you bundle

**Where:** `docs/LICENSES.md:34-43`, `eval/spikes/0.1-recognizer/download-model.py` (`Xenova/trocr-small-handwritten`).

**Verified facts:**
1. `Xenova/trocr-small-handwritten` model card (`cardData` saved in tracked `eval/research/hf-trocr.json`) states `base_model: microsoft/trocr-small-handwritten` — it is an ONNX conversion of Microsoft's weights, not an independently trained model.
2. Microsoft's `microsoft/trocr-small-handwritten` model card (`https://huggingface.co/microsoft/trocr-small-handwritten`) title is literally **"TrOCR (small-sized model, fine-tuned on IAM)"** — fine-tuned on the IAM Handwriting Database.
3. IAM terms of use (quoted in `microsoft/unilm` issue #1620, `https://github.com/microsoft/unilm/issues/1620`, opened Sept 2024, **still open** with only a "+1" comment and **no official Microsoft legal response** as of my check on 2026-12-20) state: *"This database may be used for non-commercial research purpose only."* *(Note: the IAM host domains `fki.tic.unibe.ch` / `fki.tic.heia-fr.ch` were unreachable from my sandbox's DNS/TLS at check time; the exact quote is corroborated by the public issue and Microsoft's model card link to IAM. Re-verify directly with FKI before commercial launch.)*
4. `docs/LICENSES.md:38-43` lists `Xenova/trocr-small-handwritten` as `MIT` and only warns about checking training dataset licenses **"before redistributing a custom-trained model"** — overlooking that **the pre-trained base weights being downloaded and distributed to end-user phones for offline PWA caching were themselves fine-tuned on IAM**. A model repository tagged `license: mit` on Hugging Face is the uploader's label; it does not override upstream dataset terms that restrict commercial exploitation of derivative weights.

**Why severity depends on your deployment model (be realistic, not alarmist):**
- For an **open-source, non-commercial study / teacher classroom tool given away freely**, non-commercial research terms are much less likely to be a practical problem (though "non-commercial research purpose" vs general classroom practice use is a legal nuance — classroom marking is commercial-free *teaching*, not necessarily research).
- For a **paid SaaS, paid desktop app, licensed school platform, or paid redistribution of an app bundling these weights**, commercial use of IAM-fine-tuned weights is an unresolved legal risk. Also note your `DATA-COLLECTION.md` collects 15 writers' samples — fine for evaluation, but custom fine-tuning on new data would face the consent scope gap in H-06 (not IAM if trained only on first-party consented data).

**Concrete actions:**
1. Before monetizing, get qualified open-source/ML licensing legal advice on IAM-trained TrOCR weights (base and fine-tuned) in your target jurisdictions.
2. Record provenance in `docs/LICENSES.md`: `microsoft/trocr-small-handwritten` → fine-tuned on IAM → converted by Xenova to ONNX. Link issue #1620 and state the unresolved question explicitly instead of implying MIT alone settles weight provenance.
3. **Commercial-clean alternatives to evaluate in a parallel spike** (same verification harness you already built — it can benchmark any ONNX seq2seq OCR model by changing model ID):
   - **TrOCR base / printed models not fine-tuned on IAM**? Check each model card — handwritten TrOCR variants are IAM-fine-tuned, while `microsoft/trocr-small-base` / `trocr-small-printed` (SROIE receipts fine-tune? SROIE dataset license also needs checking — **audit every fine-tune dataset**, never assume) or other handwriting OCR models trained on permissively licensed or vendor-owned datasets.
   - Commercially licensable handwriting OCR datasets / APIs (for offline PWA you need on-device weights: e.g. self-host weights from models explicitly licensed for commercial use and trained on commercial-cleared data — check **CROHME** for math (non-commercial research too, so avoid for commercial weights), **EMNIST** (public domain / NIST + extensions — check specific variant terms), **NIST SD19 / MNIST** for digits, or **first-party handwriting collected under explicit model-training consent**).
   - Remember for **short IELTS answers** (words like `station`, `museum`, digits, hyphenated compounds): you could train a small custom CNN/CRNN or fine-tune a clean base on **your own consented handwriting corpus + synthetic data from commercial-free fonts** — 15 writers is far too small for fine-tuning a large transformer from scratch, so expand writer diversity substantially (50–100+ writers for evaluation; hundreds+ if fine-tuning, with dialect/cursive coverage) and never train on test writers (strict writer-disjoint train/validation/test split by `writerId` so the model cannot memorize an individual's handwriting).

## 6. P1 — High-impact correctness, reproducibility, legal, security, and standards gaps

### H-01. Spike 0.4's round-trip is self-referential in ways that inflate confidence

**Files:** `eval/spikes/0.4-layout/build_sheet.py` and `measure_roundtrip.py`.

1. **"PDF-to-scan" bar (Bar 8) involved no physical scan or camera.**
   - Pipeline (`build_sheet.py:242-257`, `measure_roundtrip.py:22-24`): Typst PDF → `pdftoppm -r 300` digital raster → OpenCV detection on that exact clean raster.
   - There is zero print-and-photograph process, zero perspective warp, zero lens distortion, zero lighting non-uniformity, zero ink bleed. `SPIKE-REPORT.md` calls Bar 8 *"PDF-to-scan region centre error ≤ 0.3 mm"* — rename it honestly to **"PDF-to-raster layout fidelity"** and add a separate warped-camera-simulation tier before claiming physical print accuracy.
2. **OpenCV renders and OpenCV detects — not the product's js-aruco2 stack.**
   - `build_sheet.py:33,131-137` uses `cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_ARUCO_MIP_36h12)` and `cv2.aruco.generateImageMarker(..., 378)` saved as **raster PNGs**.
   - `measure_roundtrip.py:19,28-32` detects with `cv2.aruco.ArucoDetector` and computes marker center as `c[0].mean(axis=0)`.
   - Yet `DECISIONS.md:62` (S-2) states **"Product sheet rendering stays js-aruco2 `generateSVG` (D6)"** and the product detector is `js-aruco2`. Even though I verified cross-decoding works on clean rasters (§5/C-04 area and H-03 below), the product's actual SVG rasterization path (in Rust/Typst via `typst-as-lib` — how SVG images are converted and rendered by Typst's SVG engine differs from embedding a 378 px PNG!) is never exercised. Raster PNG marker placement in PDF uses `image(..., width: 16mm, height: 16mm)` which resamples 378 px → PDF raster at 300 dpi (189 px square): non-integer ratio `378 / (16*11.811) = 2.0` — actually ~1.99 px per source px, causing anti-aliased soft marker edges compared to crisp vector edges.
   - **Fix:** Render fiducials as vector shapes in Typst (draw black square + white data cells from `js-dicts.json` directly as Typst `rect`s, or embed SVG produced from the same bit matrix with explicit mm geometry — see H-02), and run round-trip measurement using **js-aruco2** (matching the PWA) alongside OpenCV as a reference.

3. **Filled bubbles are synthetic solid black inner discs — so "separation ≈ 1.00" is tautological.**
   - `build_sheet.py:195-197`: filled bubbles are drawn with `rf = b["r"] * 0.85` as `circle(radius: rf, fill: black, stroke: none)`, whereas empty bubbles are rings (`r = 2.1 mm`, stroke 0.25pt).
   - `measure_roundtrip.py:86-95` measures dark fraction inside a **0.7 r** inner disc (`r*0.7 = 1.47 mm`), which sits entirely inside the synthetic solid disc of radius `0.85 r = 1.785 mm`. Unsurprisingly, `filled_dark_frac ≈ 1.0` and `empty_dark_frac ≈ 0.0` (separation = 1.00) — by geometric construction, not because OMR recognition solved shading variability.
   - Similarly, `bubble_centre` (`measure_roundtrip.py:57-68`) computes the **centroid of all dark pixels** inside ±1.6r and finds it within 0.078 mm of the projected center — of course a symmetric circle centered at `(cx, cy)` has centroid `(cx, cy)`. This validates **homography mapping accuracy**, not **bubble-fill measurement accuracy** (Bar 5 is correctly labeled "feasibility proven" in the summary table, which is fair, but the body text shouldn't imply OMR mark-reading accuracy).
   - **Fix for realistic bubble testing:** draw full outer-ring circles (`r = 2.1 mm`) filled realistically with **imperfect human-like marks** (scribble hatch lines with random stroke width 0.3–0.5 mm and direction, random coverage 60–100% of inner circle, light pencil at 60–85% darkness, stray checkmarks/ticks crossing the ring, half-shaded bubbles, plus neighbour bleed). Report dark-fraction ROC curves (threshold sweep, false-positive rate of empty/marked-crossed bubbles vs false-negative rate of lightly shaded bubbles) and test **grader rules** (0 or ≥2 marks → uncertain/review for identifier grids).

4. **`qr_png()` resizes 410 px to 500 px with `INTER_NEAREST` (non-integer module widths):**
   Covered in C-06 — `qr_raw.png` is 410×410 (`41 modules × 10 px`), `out/qr.png` is 500×500 with alternating 12/13 px modules. Render vector QR instead.

5. **Cross-language `layoutHash` fragility (`build_sheet.py:126-127,231`):**
   - `json.dumps(manifest, sort_keys=True, separators=(",", ":"))` in Python emits floats like `32.0` as `"32.0"`. JavaScript `JSON.stringify(32.0)` emits `"32"`, and Rust `serde_json` behavior on `f64` vs `i64` differs (`32.0` vs `32`). If the desktop (Rust/Tauri) builds or signs a manifest and the PWA (TypeScript) hashes it (or vice versa), identical logical manifests can produce **different SHA-256 hashes**. `json.dumps` also defaults to `ensure_ascii=True` (`\uXXXX` escapes) whereas JS `JSON.stringify` emits raw UTF-8 — non-ASCII strings in custom templates would break hash equality.
   - Also `layoutHash[:16]` in the QR keeps only **16 hex characters = 64 bits** of the 256-bit SHA-256. That's fine for accidental drift detection, but document the truncation explicitly and prefer ≥ 128 bits (32 hex chars or 16 raw binary bytes) for template identification.
   - **Fix:** Use **RFC 8785 (JSON Canonicalization Scheme, JCS)** via a maintained implementation (`canonicalize` in npm, or serde-jcs in Rust — audit before pinning), and store all geometry in the canonical hash payload as **integers in micrometers or fixed-point mm×1000** (`cxUm: 32000` rather than `cx: 32.0`) so floating-point formatting can never diverge. Publish cross-language test vectors (same JSON → same SHA-256 in Python, Node, and Rust).

### H-02. Product `generateSVG` path has an 80% black-square / tiny quiet-zone geometry trap

**Where:** `DECISIONS.md:62` (S-2 / D6: product renders sheets via js-aruco2 `generateSVG`).

I read `AR.Dictionary.prototype.generateSVG` in `node_modules/js-aruco2/src/aruco.js`:
```js
var size = this.markSize - 2;                    // data cells: 6 for MIP_36h12
var svg = '... viewBox="0 0 ' + (size+4) + ' ' + (size+4) + '">';  // viewBox 10x10
svg += '<rect x="0" y="0" width="' + (size+4) + '" height="' + (size+4) + '" fill="white"/>';
svg += '<rect x="1" y="1" width="' + (size+2) + '" height="' + (size+2) + '" fill="black"/>';
```
For `ARUCO_MIP_36h12` (`markSize = 8`, `size = 6`):
- SVG `viewBox` is **10 × 10 units**.
- Black marker square spans x=1..9 → **8 units wide = 80% of SVG width**.
- White quiet ring is **1 unit on each side = 10% of SVG width on each side**.

Consequences if a developer drops `generateSVG` into Typst with `width: 16mm` (matching `MARKER_MM = 16` in the manifest):
- The **black square prints at 12.8 mm**, not 16 mm (36% less area, modules shrink from 2.0 mm nominal to 1.6 mm). The manifest still claims `side: 16.0`.
- The built-in white quiet zone is only **1.6 mm** per side — far below `STANDARDS.md:27` requirement **"≥ 4 mm white around fiducials"**. You must rely on external page margin white space around the SVG image box (and Typst places SVG as an image with `viewBox` edge-to-edge, so touching text at the SVG box edge violates quiet zone unless you account for the SVG's own 1.6 mm ring).
- For `ARUCO_7X7_1000` (`markSize = 9`, `size = 7`, viewBox 11): black square is `9/11 = 81.8%` of SVG width (`16 × 9/11 = 13.09 mm`).

**Clean fix (skip `generateSVG` wrapper, render matrix directly):**
Export the bit matrices from `AR.Dictionary` (the project already does this to `out/js-dicts.json`) and render markers in Typst as native vector `rect`s with an explicit contract:
- `blackSquareMm = 16.0` → `cellMm = 16.0 / markSize` (2.0 mm for 8×8, 1.78 mm for 9×9)
- Draw black outer square at `(cx - side/2, cy - side/2)` size `side × side`, white data cells `cellMm` where code bit == `'1'`, and **no quiet zone inside the SVG/image box** (quiet zone is pure page white space, guaranteed by layout validator to be **≥ 4 mm** clear of all ink on all sides).
- Assert on the compiled PDF: measure outer black square bounding box in mm (`16.0 ± 0.1 mm`), and decode with both js-aruco2 and OpenCV.

### H-03. S-9's specific OpenCV-vs-js-aruco2 "bit convention / id mapping" claims are not reproduced — but a real dictionary-mixup hazard exists

**Where:** `docs/DECISIONS.md:102–110` (S-9) and `docs/SPIKE-REPORT.md:94–98`.

**Claims in docs:**
- `DECISIONS.md:104-107` (S-9): *"OpenCV's `DICT_7X7_1000` ids 0-3 decode as js-aruco2 ids `[2, 413]` (different dictionary ordering), and OpenCV draws bit 1 black while js-aruco2 draws bit 1 white."* Repeated in `SPIKE-REPORT.md:94-96` (*"OpenCV's `DICT_7X7_1000` markers decode in js-aruco2 as ids `[2, 413]` (different ordering), and OpenCV draws bit 1 black vs js white"*).

**What I measured on clean inputs (js-aruco2 2.0.0, OpenCV 4.x `cv2.aruco`):**
- Extracted `cv2.aruco.generateImageMarker` inner 6×6 (MIP) and 7×7 (7X7) matrices for ids 0–3 and compared to `out/js-dicts.json` codes:
  - **Bit matrices match 1:1** (`white` code of OpenCV id `i` is js-aruco2 `codes[i]` for `i = 0,1,2,3`, for both `ARUCO_MIP_36h12` and `ARUCO_7X7_1000`).
  - OpenCV `generateImageMarker` draws **bit 1 as white** (same as js-aruco2 `generateSVG`), not black.
- Ran js-aruco2 `Detector({ dictionaryName: 'ARUCO_7X7_1000' })` on an OpenCV-rendered clean strip of ids 0–3 → decoded as **`[0, 1, 2, 3]`** (not `[2, 413]`).
- Cross-detection on actual 300-dpi PDF rasters: js-aruco2 `ARUCO_MIP_36h12` found `[0, 1, 2, 3]` on both Spike 0.4's OpenCV-rendered `sheet1.pdf` and Spike 0.3's js-rendered `calibration-sheet.pdf`.

**Why the original experiment probably got `[2, 413]`:** mixing different dictionary sizes or feeding a small/rasterized strip into the wrong `dictionaryName` or letting OpenCV's `DICT_7X7_1000` (49 bits) be read by a different marker bit grid or dictionary (e.g., `ARUCO` default 25-bit dictionary with partial Hamming match, or comparing `DICT_7X7_1000` index ordering against js's `ARUCO` dictionary — note js-aruco2 also ships a dictionary literally named `ARUCO` with 1023 codes and a 7×7 printed footprint, which is *not* the same code set as `ARUCO_7X7_1000`!). **Important naming trap:** OpenCV `DICT_7X7_1000` ↔ js `ARUCO_7X7_1000` matched for ids 0–3 in my test, whereas js's dictionary named `'ARUCO'` (25 bits, 7×7 printed) is a completely different dictionary from `'ARUCO_7X7_1000'` (49 bits, 9×9 printed) despite the "7×7" label in js's `ARUCO` name (`SPIKE-REPORT.md:87` explains ARUCO = 7×7 printed with 5×5 data). Someone cross-checking `cv2.DICT_7X7_1000` against js `'ARUCO'` or wrong default dictionary could see mismatched IDs.

**The real, verified hazard — cross-dictionary false IDs and phantoms:**
I rendered clean isolated markers of each family (ids 0–3) and ran both detectors on them:

| Markers on page (ids 0–3) | Detector dictionary used | IDs returned by js-aruco2 |
|---|---|---|
| `ARUCO_MIP_36h12` (250 codes, 8×8) | `ARUCO_MIP_36h12` (matched) | `[0, 1, 2, 3]` (+ phantoms `129, 97, 97`) |
| `ARUCO_MIP_36h12` (expected) | `ARUCO_7X7_1000` (wrong family) | **`[630, 63, 452, 854]`** (all 4 wrong IDs) |
| `ARUCO_7X7_1000` (1000 codes, 9×9) | `ARUCO_7X7_1000` (matched) | `[0, 1, 2, 3]` |
| `ARUCO_7X7_1000` (expected) | `ARUCO_MIP_36h12` (wrong family) | **`[213, 53, 99, 192]`** (all `<250`, valid MIP code IDs, all wrong) + repeated phantoms `97`/`129` |

Note that js-aruco2's `Detector` constructor accepts `maxHammingDistance` config override (`aruco.js` sets `this.dictionary.tau = config.maxHammingDistance ?? defaultTau`): turning `tau` up increases phantom and cross-family false IDs.

**Why your existing rule saves you here (and how to harden it):**
Requiring the four expected corner IDs (`[0,1,2,3]` in the current manifest) and matching them to the four expected corners via homography **rejects all four wrong-family decodes above** (`[630,63,452,854]` and `[213,53,99,192]` do not match expected corner IDs at expected positions). Keep that rule — and strengthen it by:
1. Binding the **dictionary name + marker geometry** into the manifest and QR (`dictionaryCode`) and verifying `manifest.dictionary === detectorDictionary` before detection, rather than hardcoding dictionary names in script strings (`detect.js` and `measure_roundtrip.py` hardcode dictionary names separately).
2. Enabling OpenCV `cornerSubPix` or refining marker quad corners at full resolution after search-scale detection (as `SPIKE-REPORT.md:144` already plans — it is planned in prose but **not yet implemented in any checked-in script**; all scripts use corner means at search scale).

### H-04. Memory footprint, private API reliance, and scan-time budget realism

**Where:** `eval/spikes/0.1-recognizer/harness.mjs` and `eval/spikes/0.5-size-speed/collect.py`.

#### H-04.1 `scoreBatch` allocates ≥182.7 MB of JS TypedArrays per 41-candidate batch

Measured directly against installed `Xenova/trocr-small-handwritten` ONNX q8 graph metadata:
- `logits` vocabulary `V = 64,044` (much larger than the 32k–50k people often assume for BPE OCR). At batch `B = 41` (1 key + 40 contrasts) and padded length `L = 10`, float32 `logits` output = `41 × 10 × 64,044 × 4 bytes` = **105.0 MB**.
- `encData = new Float32Array(B * N * C)` (`harness.mjs:74–75`) manually copies the same encoder `last_hidden_state` (`N = 578`, `C = 384`) **41 times** = `41 × 578 × 384 × 4` = **36.4 MB** per call.
- Dummy KV-cache tensors (`harness.mjs:81–87`):
  ```js
  const shape = meta.shape.map((d) =>
    typeof d === "string" ? (d.includes("num_heads") ? B * numHeads : B) : d);
  ```
  Every string dimension — including `'past_decoder_sequence_length'` **and `'encoder_sequence_length_out'`** — is mapped to **`B` (41)**! So the code allocates 24 dummy past-cache tensors of shape `[41, 8, 41, 32]` = **41.3 MB** of zero-filled `Float32Array`s on every call.
  - It only works at all because `use_cache_branch` is passed as `false`, so the ONNX `If` branch ignores past inputs. Even with `use_cache_branch = false`, ONNX Runtime may still validate/transfer inputs depending on backend — and allocating **41.3 MB of garbage zeros per batch** is pure waste.
  - Note also `model.config?.normalized_config?.num_heads ?? 12` (line 42): `normalized_config` in this model uses **`num_decoder_heads: 8`** (not `num_heads`), so `numHeads` evaluates to fallback **12**. It didn't crash only because the head dimension `8` in `meta.shape` is a *number*, so `d.includes("num_heads")` is false and the wrong `numHeads` value is never used. Fragile dead logic — remove or fix properly.
- Total known JS-side TypedArray allocation per verification batch: `41.3 + 36.4 + 105.0` = **≥182.7 MB** (excluding ORT native WASM heap tensors, graph intermediate activations, and GC overhead).
- On a budget Android phone with a 2–4 GB RAM budget and WASM linear-memory constraints, repeating ~180 MB+ allocations across 20 boxes sequentially risks heavy GC pauses, WASM memory growth failures, or browser tab eviction.

**Concrete optimizations:**
1. Since `use_cache_branch` is `false`, check the ONNX graph inputs — `past_key_values.*` are only consumed by the cache branch. If ORT requires placeholder tensors of the *symbolic* shape, pass zero-length sequence shapes (`past_decoder_sequence_length = 0`, `encoder_sequence_length_out = 0` for self-attn past and `[B, 8, 0, 32]` — or run once with `meta` dimensions from a non-cache model export) instead of mapping all strings to `B`. Even better: export a **dedicated non-cache `decoder` ONNX graph** (Optimum `use_cache=False` export) that has **no `past_key_values` inputs at all** — cleaner, smaller graph, no dummy tensors, no `use_cache_branch` flag needed. Alternatively use `use_cache_branch: true` properly to cache cross-attention keys/values once per image and decode steps with tiny KV caches (see below).
2. **Reduce candidate count and logits memory.** Instead of scoring 40 synthetic string edits (41 candidates → 105 MB logits), use N-best beam search (`model.generate(..., { num_beams: 5, num_return_sequences: 5, max_new_tokens: 12 })`) to get ~5 plausible hypotheses from the image itself, plus `key` (+ UK/US variants) = **~6–8 candidates instead of 41**. That cuts logits memory by ~5–6× (to ~15–20 MB) and directly scores strings the decoder actually considers visually plausible. Chunk scoring at `B ≤ 8` if `L` is large.
3. Stop copying encoder hidden states 41× in JS — allocate `encData` once per model/canvas dimensions or use `use_cache_branch: true` with precomputed cross-attention KV (`cross_kv`) reuse, or let Transformers.js's built-in `model` / `Session` wrapper handle feed construction instead of calling **private internal API `model.sessions[...].handler.run`** (`harness.mjs:65,88`). `.handler` and `sessions` naming are internal implementation details of Transformers.js (verified non-public surface) — upgrading from 4.3.2 can break them silently. Wrap behind a small module with a contract test.

#### H-04.2 Scan-time Bar 9 projection has stale workload assumptions and naive math

**Where:** `collect.py:45–62`, `SPIKE-REPORT.md:231-249`.
- **Fixture vs benchmark mismatch:**
  - `collect.py` projects timing for **20 handwriting boxes** and **160 bubble regions** (`"160 bubble regions"` hardcoded in string at line 61).
  - Spike 0.4 **fixture v2** has only **2** handwriting boxes (`range(2)` in `build_sheet.py:95`) and **260 bubbles** (`SPIKE-REPORT.md:198` itself says 260 = 160 question + 70 ID + 30 Section).
  - The benchmark cost model and the validated layout fixture are describing different sheets.
- **Bubble reading cost is overestimated by "warping 160 bubble regions separately"** (`collect.py:61` note: *"160 bubble regions warped and measured"*):
  - Do **one** page-level warp (or **zero** warps — compute `Hmat` and project sample points directly) and sample the 0.7r inner-disc pixels of all 260 bubbles. Sampling 260 discs of radius ~2 px at 8 px/mm inner radius (`0.7×2.1mm×8 ≈ 12 px` radius → ~450 pixels/disc → 117,000 pixel lookups total) takes **single-digit milliseconds in JS TypedArrays** — no OpenCV.js warp needed per bubble, and not even a full-page warp if you just map sample coordinates through the homography and bilinearly interpolate. Budget bubble reading as a measured <50–200 ms task, not a 1–2 s hand-wave.
- **Handwriting timing adds worst-case full cost on every box** (`greedy + scoreBatch` × 20 boxes sequentially = 40.9 s in author's sandbox; note on my local rerun medians greedy and scoreBatch were much faster — `out/0.1-results.json` local run showed ~87 ms / 259 ms on this machine's ORT CPU — showing how sensitive timing is to CPU and thread config). Sensible pipeline:
  1. Read all shaded grids (Student ID 70 bubbles, Section 30, question bubbles) deterministically via bubble dark-fraction — never OCR digits.
  2. Run greedy OCR on handwriting boxes (batch encoder across 2–4 crops per ONNX call if memory allows, or pipelined in one worker).
  3. **Adaptive verification:** only run contrast/beam teacher-forced scoring when greedy confidence is low or greedy literal differs from key after allowed UK/US normalization (for keys known locally: if `literal` is already in `acceptedVariants`, high greedy log-prob may still be verified cheaply with candidate count ~4 instead of 41).
- **WebGPU caveats (`SPIKE-REPORT.md:242` mitigation (a)):**
  - Report says *"WebGPU execution (the jsep WASM variant is already shipped by transformers.js)"*. `jsep` WASM is the JS/ORT bridge used by the WebGPU execution provider — shipping the file does **not** mean TrOCR runs fast or runs fully on GPU.
  - Quantized q8 weights and dynamic-shape seq2seq cross-attention on `onnxruntime-web` WebGPU often trigger partial operator fallback to WASM CPU, causing per-token host↔device tensor copies that can make generation *slower* than pure WASM SIMD. Also multi-threaded WASM vs WebGPU memory adds up.
  - Treat WebGPU as an **experimental, measured toggle** in Phase 3 on real mid-range and budget phones (including older iPhones lacking WebGPU and budget Androids with poor WebGL/WebGPU drivers), never as the assumed fix in the Gate 1 plan. Mitigation (b) in report says *"far literals are AUTO_INCORRECT anyway — policy-consistent"* — as shown in C-02, far literals (`dLitKey >= 2` with low key score) are `AUTO_INCORRECT` only under a mis-designed rule, and 1-letter errors are `REVIEW`; fix the policy logic first before optimizing around it.

#### H-04.3 Browser offline model caching plan (`PRIVACY.md` item 3)

`PRIVACY.md` says TrOCR model is downloaded once and cached afterwards with progress UI (D9). For the Phase 4 PWA:
- Set `env.allowLocalModels = true`, `env.localModelPath = '/models/'` (self-hosted origin — do not depend on HF uptime or CORS, and keep `connect-src 'self'` in CSP), `env.allowRemoteModels = false` after first-party fetch, and `env.backends.onnx.wasm.wasmPaths = '/ort/'` self-hosted (not jsDelivr CDN default).
- In `onnxruntime-web`, `env.useWasmCache` (or Cache Storage of fetched WASM by ORT) can create blob-URL dynamic `import()` which strict CSP (`script-src 'self' 'wasm-unsafe-eval'` without `blob:`) blocks. Test your exact CSP in Playwright against the built worker — decide explicitly whether `wasm-unsafe-eval` and/or `blob:` is allowed (`PRIVACY.md:7` currently only mentions `'wasm-unsafe-eval'`, which Chromium requires for WASM compilation under strict CSP — good that it's already anticipated).
- Cache the model in Cache Storage or IndexedDB with an explicit **versioned cache name + purge of old model versions** on app update (otherwise users accumulate multiple 68–70 MB model copies and "Clear all local data" leaves orphan caches). `PRIVACY.md` item 4 promises a "Clear all local data" button — make sure that button clears **Cache Storage + IndexedDB + localStorage + OPFS** together, and verify in a test.
- Respect user bandwidth: show exact download size (63.6 MB ONNX + tokenizer files ≈ 68–69 MB compressed/raw depending on transfer encoding), allow Wi-Fi-only opt-in, and make **bubble-only practice scans work without downloading TrOCR at all** — huge UX win for users whose sheets are 100% MCQ.

### H-05. Portability, dependency pinning, and package metadata hygiene

1. **Hardcoded sandbox absolute paths break any clone outside `/home/z/my-project`:**
   - `eval/spikes/0.5-size-speed/collect.py:11,28` sets `HERE0 = "/home/z/my-project/eval/spikes"` and opens `"/home/z/my-project/eval/research/dependency-report.json"`. I ran it on this machine: it exits 1 with `PermissionError: [Errno 13] Permission denied: '/home/z'` trying to `os.makedirs` under `/home/z`. Fix to `HERE = Path(__file__).resolve().parents[1]` (i.e., `eval/spikes/` via `Path(__file__).resolve().parent.parent`).
   - `scripts/consent-form.js:142` writes `fs.writeFileSync("/home/z/my-project/download/consent-form.docx", buf)` — absolute sandbox path AND inside gitignored `download/`, while canonical tracked file lives in `docs/templates/consent-form.docx`. Write to a CLI argument or default `path.join(__dirname, "..", "docs", "templates", "consent-form.docx")` (or a gitignored `build/` directory with an explicit `make templates` copy step), never a user-home absolute path.
2. **Python dependencies have zero lockfile or manifest anywhere in the repo.**
   - Scripts import `cv2` (`opencv-python`), `numpy`, `typst` (`typst-py`), `PIL` (`pillow`, in `synth-data.py`), and `qrcode` (`build_sheet.py`) — and shell out to `pdftoppm` (`build_sheet.py:254`, `validate-page.js:18`, both require Poppler tools installed system-wide) and `curl` (`download-model.py`, `fetch-dependencies.py`).
   - None of these Python package versions is recorded in a `requirements.txt`, `pyproject.toml`, or `uv.lock` (docs mention `opencv-python 4.13.0` and `typst-py 0.15.2` in `DECISIONS.md:48`/`LICENSES.md`, which is documentation, not an installable manifest). Create `eval/requirements.txt` (or workspace `pyproject.toml` + `uv.lock` / `pip-tools` compiled lock) with exact pinned versions + hashes.
3. **Linux-specific font paths & system font dependence break cross-platform determinism:**
   - Hardcoded `font_paths=["/usr/share/fonts/truetype/liberation"]` (`build-collection-sheet.py:60`, `build_calibration.py:97`, `build_sheet.py:240`) and font list `/usr/share/fonts/truetype/dejavu/...` (`synth-data.py:25-28`).
   - S-12 proved PDF bytes are deterministic **with fixed timestamp on the same machine/fonts**. Different font binaries across OSes produce different glyph outlines, different font subsets, and different text widths (e.g., instruction line at x=205.57 mm is near the right edge — on a machine falling back to a different font it could overflow!). Track 1 targets Windows/macOS/Linux desktop (`README.md`), none of which ship Liberation by default on Windows/macOS.
   - Vendor the chosen OFL fonts (Source Serif 4 + Source Sans 3, already chosen in S-6, or Liberation for Phase 0 — OFL permits redistribution with license text) into `assets/fonts/` with their OFL license files, pass only that folder to `font_paths`, and ship the same embedded fonts via `typst-as-lib` `embed-fonts` in Tauri. Then cross-machine PDF bytes and layout are truly reproducible. Replace external `pdftoppm` dependency in Python scripts with PyMuPDF (`pymupdf`) rendering (pinned Python package, no system Poppler install needed) or document Poppler install per OS.
4. **Package manifests conflict with repo MIT policy and have failing default tests:**
   - All three `package.json` (`scripts/package.json`, `0.1-recognizer/package.json`, `0.2-markers/package.json`) declare `"license": "ISC"` while repo is MIT (`LICENSE`, `STANDARDS.md` D1) — set `"license": "MIT"` and `"private": true` (prevent accidental `npm publish` of `0.1-recognizer`).
   - All three define `"test": "echo \"Error: no test specified\" && exit 1"` — so running `npm test` anywhere fails by design. Replace with real smoke tests (node syntax checks, unit tests for grader/scorer once ported, round-trip test).
   - `eval/spikes/0.3-capture/` has **no `package.json`** and imports `js-aruco2` + `jpeg-js` relying on `../0.2-markers/node_modules` — move to a root npm/pnpm workspace (`pnpm-workspace.yaml` in Phase 1, or plain npm workspaces right now in `eval/`) so `npm ci` at root installs all spike tools deterministically.
   - `package.json` dependency ranges use `^4.3.2`, `^2.0.0`, `^0.4.4` despite `DECISIONS.md:22` saying *"Phase 1 pins exact versions"*. Pin exact versions in `package.json` too (drop `^`) — lockfiles protect `npm ci`, not fresh lock generation or `npm update`.
5. **Dependency version reporting mismatch (`onnxruntime-web`):**
   - `DECISIONS.md:36`, `LICENSES.md` (product table), and `SPIKE-REPORT.md:237` state `onnxruntime-web` **1.31.1**.
   - What `npm ci` actually installs inside `0.1-recognizer` (verified in `package-lock.json` and `node_modules`): `onnxruntime-web` **`1.31.0-dev.20260914-8d85527a0`** (a pre-release nightly pinned exactly by `@huggingface/transformers` 4.3.2's `package.json` dependency `"onnxruntime-web": "1.31.0-dev.20260914-8d85527a0"`), alongside `onnxruntime-node` **1.30.0** (also pinned by transformers 4.3.2).
   - The WASM sizes measured in `collect.py` (base `14.26 MB`, jsep `28.35 MB`, asyncify `26.86 MB`, jspi `16.81 MB` — reported rounded as 14.3 / 28.4 MB) came from that **dev build**, not 1.31.1.
   - Root cause: `eval/research/fetch-dependencies.py:29` queries registry `dist-tags.latest` rather than inspecting the installed dependency graph. Fix: report versions via `npm ls --all --json` (or `pnpm licenses list` / SBOM via CycloneDX `cdxgen`) from actual lockfiles, and distinguish "product version we intend to pin" from "transitive version pulled by transformers.js".
   - `collect.py:82-83` hardcodes `"@techstark/opencv-js"` size `14.73` and version `5.0.0-release.1` — this package is **not** in `dependency-report.json` (not in `NPM_PKGS` of `fetch-dependencies.py`) and not in any lockfile. Fetch and verify it (including native OpenCV.js build options and license) rather than hardcoding a number in Python.
   - Positive: `npm audit` reports **0 vulnerabilities** across all three existing lockfiles. Add `npm audit` / Dependabot / `cargo audit` (for Tauri crates) in CI once CI exists.

### H-06. Consent form and privacy lifecycle gaps

**Files:** `scripts/consent-form.js`, `docs/templates/consent-form.docx`, `docs/templates/consent-form.pdf`, `docs/DATA-COLLECTION.md`, `docs/PRIVACY.md`, `eval/spikes/0.3-capture/PROTOCOL.md`.

1. **Tracked consent artifacts are out of sync with each other and with D-22 attribution rules:**
   - `docs/templates/consent-form.docx` (verified via text extraction) subtitle reads: *"Project: ielts-omr (working title) - an open-source answer-sheet scanning study. Not affiliated…"* — old working title and **no `"Created by Dr. Waleed Mandour, 2026."`** anywhere in its paragraphs.
   - `docs/templates/consent-form.pdf` subtitle says *"Project: iOMR - … Created by Dr. Waleed Mandour, 2026. Not affiliated…"* (matches `scripts/consent-form.js:104`), so the PDF was regenerated after renaming while the DOCX was left stale. Yet `STATUS.md:19-21` claims attribution was added to the consent form per D-22, and D-22 (`DECISIONS.md:158-163`) mandates a specific **footer pair** (`"Created by…"` on the line before `"Not affiliated…"`) on **every generated sheet**. `consent-form.js` only embeds attribution inline in the top subtitle — it has no footer pair on either page.
   - `consent-form.js` writes to `/home/z/my-project/download/consent-form.docx` (gitignored `download/`), never to `docs/templates/consent-form.docx`, and PDF conversion happened manually via LibreOffice outside the repo. Add a single reproducible build script that outputs both canonical files into `docs/templates/` (and PDF/A or PDF/UA check), and add a CI check that regenerates and compares text/hash.
2. **Orphan heading on page 1 (visually verified):**
   - Page 1's last line is heading **`7. Risks and benefits`** with its body paragraph pushed to page 2 (verified in PDF text and rendered PNG).
   - Cause: `label()` (`consent-form.js:22-27`) sets spacing `before: 160` with no `keepNext: true`. Add `keepNext: true` to heading paragraphs in `docx`, tighten spacing slightly (`after: 80` instead of `120`, `before: 120`), so the form fits cleanly on **one page** including the signature table — page 2 currently ends with **112.52 mm of blank space** (bottom margin measured 112.52 mm), meaning a modest tightening pulls section 8 + signatures onto page 1. A one-page signed consent form avoids signature/page mix-ups and saves paper.
3. **Consent scope covers evaluation only — not model training or commercial weight redistribution:**
   - Section 3 of `consent-form.js` states samples are used to *"measure how accurately the project's on-device handwriting reading works"* and published as aggregate statistics. Section 5's optional tick-box allows *"handwriting images being included in a publicly shared dataset"*.
   - Neither checkbox explicitly authorizes **training or fine-tuning a machine-learning model** on the samples or **redistributing derived model weights**. `docs/DATA-COLLECTION.md:51-53` correctly flags *"If a custom recognition model is ever trained on the collected samples and redistributed, check the consent scope first"* — good awareness — but the form itself must contain the explicit model-training consent clause if training is ever on the roadmap (public image sharing license ≠ permission to train commercial models on someone's handwriting).
   - Also `DATA-COLLECTION.md:54` says *"Public datasets used for the HANDWRITING POLICY fallback must have their licences recorded"* — link this to C-08's IAM warning: record dataset license **before downloading or training**, not as an afterthought.
4. **Retention and withdrawal are under-specified and withdrawable only up to an early cutoff:**
   - Section 4 says photos/crops are stored on the organiser's device with **no retention period or destruction date** — consent GDPR Art. 5(1)(e) storage-limitation principle expects a defined retention period (e.g., raw crops deleted 90 days after aggregate report publication unless re-consented for dataset retention).
   - Section 6 (`consent-form.js:125`) allows withdrawal *"at any point before aggregate results are compiled"* — once aggregate results are compiled, withdrawal is refused **even though identifiable handwriting images still exist on the organiser's disk**. Writers should be able to withdraw their **raw stored samples** at any time before their scheduled deletion date (explain that already-published anonymous aggregate percentages cannot be altered, which is honest and standard). Give a concrete withdrawal channel (organiser contact field is blank `______` on the form — include email address) and specify how signed paper consent sheets (which contain full legal names and signatures!) are stored separately from `eval/private/Wxx/` folders, who can access them, and when they are securely shredded/deleted.
   - Minors: `consent-form.js:134` requires parent/guardian signature for under-18s (good — signature row exists at line 72), and §7 mentions checking institutional ethics (good). Also add a small block for **assent of the minor** for teen participants, and note that schools in GDPR jurisdictions need a clear lawful basis and school data-processing agreement rather than relying on ad-hoc public repo consent alone (this is general best practice, not formal legal advice).
5. **EXIF GPS metadata risk on shared photos:**
   - `PRIVACY.md` promises photos never leave the device during app use (true — capture page only creates a JSON report without image data, verified in `capture-page-template.html:183` `report.photo = res` with only dimensions/margins/IDs).
   - However, `PROTOCOL.md:38-39` asks the owner to optionally *"share one sample photo per phone"* and keep it in `eval/private/`, and `consent-form.js` §4/§5 involve photos and public sharing. Phone JPEGs and `ImageCapture.takePhoto()` blobs (`capture-page-template.html:114`) often embed **EXIF GPS latitude/longitude** (home address of a school or a family home!), device serial numbers, and timestamps. Drawing to `<canvas>` strips EXIF (good in the photo-check path), but raw JPEGs copied to share folders retain EXIF.
   - **Fix:** add a `scripts/strip-exif.py` (or `sharp` pipeline `.rotate().withMetadata({ exif: {} })` — simplest is re-encode via canvas/Sharp without copying EXIF) that strips all EXIF/IPTC/XMP metadata before any sample photo enters a share folder, plus a CI/pre-share check asserting zero EXIF GPS tags. Also crop out the writer code label or keep writer codes non-identifying (already pseudonymous `W01`, but re-identification risk if code→name mapping file sits next to exports — `DATA-COLLECTION.md` correctly says keep mapping offline with organiser; reinforce "never in the same cloud drive folder").
6. **Minor doc bugs in `PRIVACY.md` and `STANDARDS.md`:**
   - `docs/PRIVACY.md` has **two items numbered `6.`** (lines 17 and 19: item `6` identifiers and second `6` "Answer keys are encrypted at rest in transit") — renumber and also fix the awkward grammar *"encrypted at rest in transit"* → *"encrypted at rest and in transit"*.
   - `STANDARDS.md:64` references `(new D13)` for digit grids, while `DECISIONS.md` calls the same decision **D-21** (and uses hyphenated `D-20`..`D-23` format) — unify numbering (D-1..D-23 everywhere).
   - `STANDARDS.md:22` claims bubble inner measuring disc is **70% radius** and `build_sheet.py` matches (`0.7 * r` in `measure_roundtrip.py:88`) — good consistency. `STANDARDS.md:23` says bubble pitch `≥ 7 mm horizontal, ≥ 6.5 mm vertical` and code uses exactly `7.0` / `6.5` — at the minimum boundary, adjacent outer rings are `7.0 - 4.2 = 2.8 mm` apart horizontally and `6.5 - 4.2 = 2.3 mm` vertically (clean). Keep pitch above minimum if layout budget allows (e.g. 7.5 mm X pitch improves stray-mark tolerance on phone photos).

### H-07. PDF/UA-1 accessibility claim is not met — `pdf_tags=True` is only tagged PDF 1.7

**Where:** `docs/STANDARDS.md:40`, `STATUS.md` and D-23 (`DECISIONS.md:170-174`).

**What `STANDARDS.md` claims:**
> *"PDF/UA-1, ISO 14289-1 (Tagged PDF structure tree) — Typst `pdf_tags` output kept ON (D3); sheet text, bubbles and boxes exposed in the structure tree"*

**What I measured on the actual PDFs and with `typst` 0.15.2:**
- Default Typst compiles (all three Typst families: `sheet1.pdf`, `calibration-sheet.pdf`, `collection-sheet.pdf`) are **PDF 1.7** with `/StructTreeRoot` and `/MarkInfo << /Marked true >>`, **but their XMP metadata contains no `pdfuaid` identifier** — so by definition they are **not PDF/UA-1 conforming** (PDF/UA-1 mandates the `pdfuaid:part=1` XMP metadata, `DisplayDocTitle` viewer preference, document title, natural language specification, and strict tag/alt/annotation rules).
- Passing explicit `pdf_standards=["ua-1"]` to `typst.compile(...)` **fails to compile all three**:
  - `sheet.typ` and `calibration-sheet.typ`: **`PDF/UA-1 error: missing alt text`** — placed images (fiducial PNGs and QR PNG) lack `alt` text (or proper artifact/decorative marking in Typst `figure` / `image` semantics). For an OMR sheet, fiducial markers and QR codes are machine-target artifacts for the eye/scanner — purely decorative images should be marked as decorative/artifact (`alt: none` or Typst's PDF tag artifact support — check Typst 0.15 API `alt: none` on `image` marks it as artifact) rather than read aloud as meaningless "image" by a screen reader. A QR code that encodes template info can carry meaningful alt text like `"Sheet template code, version 2"`.
  - `collection-sheet.typ`: **`PDF/UA-1 error: missing document title`** — missing `#set document(title: "Handwriting sample sheet")` (plus set `author` metadata and `lang: "en"` in `#set text(lang: "en")` — good practice and required by PDF/UA for natural language).
- Also, putting **all 260 empty bubble circles and 100 identifier circles** in the PDF tag tree (`STANDARDS.md:40` touts "bubbles and boxes exposed in the structure tree") would bombard a screen-reader user with 360 meaningless graphic elements on a printed practice sheet. Decorative form graphics should be tagged as artifacts; interactive digital filling, if you ever want it, should be real PDF form fields (AcroForm radio buttons/text fields) — but for paper-first sheets, prioritize clean artifact tagging of vector decorations and meaningful text reading order.
- `docs/templates/consent-form.pdf` (LibreOffice export from DOCX) is also PDF 1.7 with `StructTreeRoot`, embedded fonts — not PDF/UA either (LibreOffice exports PDF/UA only when "Universal Accessibility" / PDF/UA export option is explicitly enabled).
- Positive: fonts **are embedded and subset** (verified with `pdffonts`: `emb=yes, sub=yes, uni=yes`), so glyphs render anywhere.

**Fix:**
1. In Typst templates, add `#set document(title: ..., author: "…")`, `#set text(lang: "en")`, mark decorative marker/bubble `image` or shapes with `alt: none` (artifact), compile with `pdf_standards=["ua-1"]` (in Rust `typst-as-lib` pass the equivalent PDF standard option — verify exact API of typst 0.15.1 crate, noting S-1 says 0.15.1 crate vs `typst-py` 0.15.2 here — align crate and bindings minor/patch versions).
2. Verify output in CI with **veraPDF** (open-source ISO 14289 validator, `https://verapdf.org/` / Docker image `verapdf/verapdf`) and manually spot-check with PAC / NVDA/VoiceOver on a page or two. Never equate `MarkInfo /Marked true` with PDF/UA conformance.
3. Upgrade app accessibility target from **WCAG 2.1 AA** to **WCAG 2.2 AA** (`https://www.w3.org/TR/WCAG22/`). Why WCAG 2.2 matters specifically for iOMR's phone review UI (scan overlay, pan/zoom into bubble crops, reviewing 20–40 answers):
   - **2.5.8 Target Size (Minimum) (AA):** tap targets for "confirm / edit answer" buttons at least **24×24 CSS px** (aim 44×44 for mobile ergonomics) — relevant when reviewing tight bubble grids on small screens.
   - **2.5.7 Dragging Movements (AA):** panning/zooming a handwriting crop or moving to next review item cannot require drag-only gestures — provide buttons/zoom controls or tap-to-step navigation.
   - **2.4.11 Focus Not Obscured (Minimum) (AA):** sticky bottom "Next / Confirm" bar must not cover the keyboard-focused review input.
   - **3.2.6 Consistent Help (A)**, **3.3.7 Redundant Entry (A)**, **3.3.8 Accessible Authentication (Minimum) (AA)**: if a teacher logs into an account or unlocks bundles, don't force CAPTCHAs/puzzles without an accessible non-cognitive alternative; keep help placement consistent across screens.
   - Also ensure camera preview `<video>` and `<canvas>` overlays have accessible text equivalents (capture page already puts PASS/FAIL in text plus green/red words — good pattern, keep words like `"Bubble gate: PASS (10.2 px/mm)"` rather than color alone, and maintain ≥4.5:1 contrast as the current palette already does).

### H-08. Missing normative specs, internal contradictions, git/repo hygiene, and answer-key authenticity

#### H-08.1 Referenced specs that do not exist in the repository

`grep` across all tracked Markdown/code finds repeated reliance on an external "master prompt" that is **not in the repo**:
- Decisions **D1, D3, D6, D7, D8, D9, D10, D13** cited in `DECISIONS.md`, `STANDARDS.md`, `LICENSES.md`, `SPIKE-REPORT.md` — `DECISIONS.md` only defines S-1..S-14 and D-20..D-23. Nobody cloning the repo can read D1–D19's original wording.
- **HANDWRITING POLICY** (`harness.mjs:3`, `SPIKE-REPORT.md:35`, `LICENSES.md:43`, `DATA-COLLECTION.md:57`) — normative policy described only in comments; critical rules like UK/US variant expansion scope, trailing period handling, capitalization, word limits, and zone thresholds are not consolidated in one committed policy document. Even `SPIKE-REPORT.md:271` lists *"Trailing-period normalisation of the literal reading"* as an open owner question — showing the policy isn't fully specified in code.
- **STUDENT SCAN PIPELINE step 2** referenced in `DECISIONS.md:66` — not present in repo.
- **`docs/LAYOUT-CONTRACT`** referenced in `docs/STANDARDS.md:15` (*"docs/LAYOUT-CONTRACT scope"*) — file **does not exist**.
- Action: check in `docs/SPEC.md` (or expand `DECISIONS.md` with the full D-1..D-23 list), `docs/HANDWRITING-POLICY.md`, and `docs/LAYOUT-CONTRACT.md` (geometric clearances, label placements, quiet zones, bubble inner disc radius, manifest JSON schema with Zod and version field). Keep prompt provenance notes in `DECISIONS.md` if useful, but the normative spec must live in version control.

#### H-08.2 Internal contradictions and stale comments left behind by refactors

- **S-3 contradicts S-8 inside `DECISIONS.md`:**
  - `DECISIONS.md:64-67` (S-3) still says product pipeline *"detects markers on a downscaled copy (**long edge 1200 px**)"*.
  - `DECISIONS.md:96-101` (S-8) says **short edge** must be capped at 1200 px because long-edge cap shrank A4 to 849 px wide and starved markers. S-3 was never updated when S-8 superseded it. Fix S-3 text to say "(superseded by S-8: short edge 1200 px)".
- **0.2 script comments and JSON keys still say long-edge / OpenCV renderer:**
  - `gen_pages.py:5-6` docstring says *"writes a detection-scale JPEG (long edge 1200 px)"* and line 8 says *"Renderer: OpenCV generateImageMarker"* — actual code calls `render_marker` from `render_js.py` (js dictionary export) and `downscale()` uses short edge `min(h, w)` (line 92).
  - `gen_pages.py:37` constant is named `DET_LONG_EDGE = 1200` (comment `# detector input long edge (product pipeline)`), line 136 writes `"detector_long_edge": DET_LONG_EDGE` into `scenes.json`, and `capture-page-template.html:170` writes `detectionLongEdge: 1200`. Rename to `search_short_edge` (or bump `scenes.json` schema version) so downstream code doesn't misinterpret dimensions.
  - `validate-page.js:4` header comment says `"downscale long edge 1200"` while line 49 code uses `Math.min(img.width, img.height)` (short edge).
- `README.md` repo layout block lists `tools/   shared spike utilities` — no `tools/` directory exists in git (`git ls-files` confirms).
- `download/README.md` says *"Here are all the generated files"* inside a folder containing **only that README** (all generated PDFs/DOCXs in `download/` are gitignored, and `.gitignore` line 27 ignores `/download/` itself while commit `8b77e6d` untracked delivery copies). Either remove `download/` from tracking or write a generator README explaining `npm` / Python commands to build templates into `docs/templates/`.
- `docs/STANDARDS.md:92` claims *"Conventional Commits (already in use)"* — git history of 16 commits includes `731d587` `"Initial commit"` and **`c834c2f` message `"a1c9d7d7-b37c-4e74-b735-51e98039f487"`** (a raw UUID). All commits use author `Z User <z@container>` — fine for a bot sandbox, but if this is Dr. Mandour's public repository, configure a real human author identity (name/email linked to GitHub account) so commit history is attributable and verifiable, and add commitlint or pre-commit hook for Conventional Commits. Since all 16 commits are from the same day and repository is brand new (created 2026-12-20), a one-time history tidy-up (squashing intermediate bot commits and fixing author) **before external contributors fork** is low-cost — only do it deliberately as owner and force-push intentionally, never as an automated background action.

#### H-08.3 GitHub repository governance & `.env` in public history

- GitHub API checks on `waleedmandour/iOMR` (2026-12-20):
  - Public repo, created `2026-12-20T11:30:52Z`, `main` branch `protected: false`, `total_count` of GitHub Actions runs = **0** (no `.github/workflows/` in tree), `topics: []`, `open_issues_count: 0`.
- Recommend enabling:
  - A minimal **GitHub Actions CI workflow** (§8 gives a concrete matrix) running on every PR and push to `main`: build PDFs from clean checkout (fails today on `tokenizer.json` / fonts unless fixed — that's the point, CI catches it), syntax-check JS/HTML scripts, run Playwright capture-page smoke test, run Python round-trip on both A4 and Letter, run `npm audit`, run unit tests.
  - Branch protection on `main` requiring PR review (even self-review checklist) and status checks passing, plus **secret scanning + push protection** in GitHub settings (free for public repos).
  - Add repository topics (`optical-mark-recognition`, `omr`, `typst`, `offline-first`, `privacy`, `transformers-js`, `education`) and a clear description.
- **`.env` history:**
  - `PRIVACY.md` item 2 says *"No secrets or API keys exist in the codebase"* — true for HEAD, but commit `731d587` ("Initial commit") contained a tracked `.env` with `DATABASE_URL` (length 36, `file:` scheme, local SQLite path with no credentials). It was removed in `f57cfa1` when `.env` was added to `.gitignore`. The `.env` value itself is not a live cloud secret, so **do not panic — no credential rotation is needed for a local SQLite path**.
  - However, the episode demonstrates `.gitignore` does not remove already-committed files, and **any future secret committed once remains public in commit history forever**. Install **gitleaks** (or trufflehog) in CI/pre-commit to block `.env`, private keys, and tokens from ever entering commits, and run gitleaks once over full git history to confirm nothing else was committed. (If a real credential were ever committed, rotate it first — rewriting history alone does not revoke secrets.)

#### H-08.4 Answer-key crypto: AES-GCM gives confidentiality, not authenticity after Unlock QR release

**Where:** `README.md`, `docs/PRIVACY.md` item 6 (second), `docs/STANDARDS.md:51`, D8 reference.

Design today:
- `.omrkey` is AES-GCM-256 encrypted with a random 256-bit key; the Unlock QR carries that symmetric key and is revealed after the test.
- `PRIVACY.md` honestly states *"Student-side marking is formative practice — not tamper-proof and not an official score."* Good — keep that statement prominent.

Concrete engineering points to get right anyway:
1. **What happens when the Unlock QR leaks:** anyone holding the symmetric AES key can decrypt `.omrkey` **and also encrypt a modified `.omrkey` that passes AES-GCM tag verification** (GCM authenticates under the same key that encrypts). So after Unlock QR release, a student could forge an "unlocked" bundle or alter answer keys for classmates. If your threat model is casual practice, document this explicitly (*"Unlock QR holders can decrypt and re-encrypt key bundles"*); if you want teacher-authentic keys that students cannot forge even after unlocking, add an **asymmetric detached signature (Ed25519)** over the canonical bundle payload signed with the teacher's desktop private key:
   - Desktop (Tauri/Rust or WebCrypto) keeps Ed25519 private key in OS keychain (e.g. `keyring` crate on desktop; never inside the PDF/QR).
   - PWA embeds or imports the teacher's **public key** (verified once by teacher QR/SHA-256 fingerprint on teacher's screen) and verifies `Ed25519` signature over the answer-key payload before trusting it. Symmetric AES-GCM can still protect pre-test confidentiality (key wrapped per sheet via HKDF so one leaked sheet key doesn't decrypt all sheets' keys).
   - Browser support for Ed25519 in WebCrypto (`SubtleCrypto` sign/verify/importKey) per MDN browser-compat-data (`https://github.com/mdn/browser-compat-data/blob/main/api/SubtleCrypto.json`): **Chrome 137+, Firefox 129+, Safari 17+** (`chrome_android` mirrors Chrome 137, `safari_ios` mirrors Safari 17, `webview_android` mirrors Android WebView). Older budget Android devices with older System WebView will lack native Ed25519 — fallback options: pure-JS audited verifier (e.g. `@noble/ed25519`, keep dependencies minimal and audited) or **ECDSA P-256** which WebCrypto has supported everywhere for a decade (larger signatures: ~70–72 DER bytes vs 64 bytes Ed25519 — both tiny compared to a 40-question key). Prefer Ed25519 with P-256 fallback or `@noble/ed25519` verify-only fallback after testing on your 3 target phones.
2. **AES-GCM nonce discipline (NIST SP 800-38D / RFC 5116 already cited — enforce in code):**
   - Generate a fresh 256-bit key per `.omrkey` bundle (good — limits GCM invocations per key to tiny numbers) and a cryptographically random **96-bit IV** per encryption (`crypto.getRandomValues(new Uint8Array(12))`). Store IV (12 B) + tag (16 B) + ciphertext with an explicit binary container format `{magic, version, iv, ciphertextAndTag}` — never prepend IV inside ambiguous JSON without length framing, and specify `additionalData` (AAD) binding the bundle metadata (`version`, `layoutHash`/`templateId`) so someone cannot transplant a valid encrypted key bundle onto a different template manifest.
3. **Unlock QR handling on the PWA:** if a student scans the Unlock QR with their phone camera or shares it, ensure any deep-link encoding puts the key in the URL **fragment (`#k=...`)**, not the query string (`?k=...`), so the key is never sent in HTTP `Referer` headers to CDNs or logged in server access logs (even a static PWA CDN sees query strings). Clear key from memory (`Uint8Array` zeroing best-effort) when user taps "Clear all local data".

## 7. Research-backed architectural upgrades to take iOMR to the next level

These go beyond fixing bugs — they address how to make the eventual scanning product accurate, robust, and genuinely pleasant to use in real classrooms.

### 7.1 Bubble reading engine: deterministic, illumination-normalized, uncertainty-aware

Spike 0.4 proves manifest-to-PDF placement; it does not yet implement a real OMR grader. For Phase 1's pure grader in `packages/omr-schema` + Phase 3's image sampling:

1. **Sample directly in image coordinates via the homography — avoid 260 mini-warp calls.**
   For each bubble, project a fixed set of inner-disc sample offsets (a precomputed disc mask of unit-circle offsets scaled by `0.65 r` — ~300–600 sample points per bubble at phone resolution) through `H` (sheet-mm → photo-px) and bilinearly interpolate pixel intensity from the grayscale photo. This:
   - costs ~1–3 ms per 260 bubbles in optimized JS TypedArrays (versus 1–2 s estimated for warping regions),
   - avoids resampling blur on tiny pen marks,
   - handles non-perspective and perspective warps identically.
2. **Local illumination & glare normalization per bubble:**
   Keep illumination normalization **inside** bubble measurement (matching S-10). Estimate local paper white from an annular ring between `1.15 r` and `1.55 r` around each bubble (excluding angular sectors facing neighboring bubbles — precompute angular masks from known neighbor directions in the manifest so neighbor marks never contaminate the background estimate). Compute normalized fill score:
   `fill = clamp((paperWhite − innerMean) / (paperWhite − paperBlackRef), 0, 1)` (or fraction of inner pixels below adaptive threshold `paperWhite − k·contrastSpan`). Flag **specular glare** if local `paperWhite` is unusually high (e.g. > 245/255 or local paper variance collapses while neighbors vary) — glare turns dark ink reflective white and silently causes false "empty" bubbles. On glare, tell the user to tilt the phone slightly and retake rather than guessing.
3. **Margin-based bubble confidence (same philosophy as D-21 ID grids):**
   - Within each question's options, compare `fill_top` and `fill_second`.
   - `fill_top >= minMarkFill` and `fill_top − fill_second >= markSeparation` → confident single mark (e.g. starting thresholds `0.50` and `0.20`, calibrated on real pen data via ROC — never hardcode untuned numbers into a pass claim).
   - Zero marks above threshold, ≥2 marks above threshold, or insufficient separation → **`review`**, never guess. Apply the same policy structure to Student ID / Section digit grids (where D-21 already mandates 0 or ≥2 marks → uncertain/review) — reuse one pure decision function across question bubbles and digit grids.
4. **Cross-mark & correction conventions:** `STANDARDS.md:25` notes bubbles have no correction convention (*"re-scan the sheet"*) — in a classroom with 40-year-old style pen mistakes, students **will** cross out a wrong bubble and fill another. Test crossed-out bubble rejection in your ROC study (a crossed-out bubble with horizontal strokes can have high inner dark fraction!). Optionally detect a cross-out stroke geometry (long diagonal line segments extending past bubble radius into the margin) as an explicit "crossed out → review" signal rather than treating it as a normal fill.

### 7.2 Realistic synthetic camera model (fixing the perspective and background artifacts in 0.2)

`gen_pages.py` and `sweep-gen.py` draw synthetic pages on a **pure white canvas with zero desk margin**, then apply `warpPerspective` with 7% random corner displacements inside the fixed page rectangle — which is why perspective failures were mostly markers cropped out of frame (`SPIKE-REPORT.md:124-129` honestly calls this a fixture-model artifact).

Build a physically grounded camera simulator for the Phase 1 regression suite (it will run fast in CI):
1. Render page at high resolution (e.g., 16 px/mm) with subtle paper texture (low-amplitude Gaussian/Perlin noise around gray 235–250) instead of flat `255` white.
2. Project the planar page through **camera intrinsics + rotation matrix** (`K`, `R`, `t` derived from realistic tilt 0°–30°, yaw/roll ±15°, focal length corresponding to a 26 mm-equivalent phone main lens) onto a **larger viewport with a non-white desk background** (wooden desk gray-brown ~90–140 intensity, dark desk ~40–60, or neighboring sheets with printed marks!). Then all 4 markers stay in frame by construction, and markers sit against realistic non-uniform surroundings — a much harder and more faithful test of `js-aruco2` contour search than markers surrounded by endless white.
3. Add **barrel/radial lens distortion** (`k1` ∈ [−0.15, 0.1] typical of phone main camera at close focus), focus blur (Gaussian σ 0.4–1.6 px) plus occasional mild motion blur (directional kernel 3–9 px) and realistic lighting gradients/shadows cast by the phone hand or holder (a soft-edged dark gradient covering 10–20% of page). Keep marker-detection truth derived from projecting the exact mm corner centers via the true camera projection matrix `P = K [R | t]` (no unwrapped-truth approximation needed).

This makes Phase 0.2's regression fixture a real stress test of `js-aruco2` on camera geometry without needing physical phones for every CI run.

### 7.3 Camera capture UX improvements (Spike 0.3 page → Phase 3 PWA camera flow)

The capture page (`capture-page-template.html`) already checks `getCapabilities()` and `ImageCapture.takePhoto()`. For the real PWA scanning experience:

- **Live alignment guide with marker anchors (not a static box):** show 4 target brackets on the live video feed and turn them green only when all 4 markers are detected and their quad area fills ≥ 60% of frame and quad aspect ratio is within expected range (catches paper held at extreme tilt before photo capture).
- **Focus & zoom lock:** query `track.getCapabilities()` for `focusMode` / `focusDistance` and `zoom` (widely supported on Android Chrome). Request `focusMode: 'continuous'` and avoid digital ultra-wide lenses (the page's hint *"use main (1×) lens"* at line 197 is good — enforce it by using `facingMode: { exact: 'environment' }` or selecting a non-ultra-wide `deviceId` from `enumerateDevices()` when ultrawide is picked by default, or warn if effective mm per pixel on wide lens is low). Use `ImageCapture.takePhoto()` (or `track.takePhoto` equivalent) for full-resolution still capture rather than grabbing a downscaled `<video>` frame (video preview frames on phones are frequently 1280×720 even when the camera sensor is 12 MP — 1280 px across A4 width gives ~6.1 px/mm, **below your 8 px/mm bubble gate**!). That is a critical detail: `capture-test-page.html` uses file input / `takePhoto` for the check, and its `getUserMedia` preview is only displayed, not captured — preserve that in the PWA: **always capture still photos at native resolution**, never grade from live `<video>` frames.
- **Automatic orientation normalization via marker IDs:** once the four expected IDs are located, compute homography into canonical portrait mm coordinates — the IDs disambiguate 90°/180°/270° rotation and mirroring automatically (if image is mirrored — rare, front camera selfie mirror — check orientation determinant of homography `det > 0` and reject mirrored pages or warn user to use rear camera).
- **Quality pre-flight before model inference:** check (1) 4/4 markers found with RANSAC inlier residual < 0.3 mm, (2) px/mm gates passed, (3) paper white balance sane (median paper intensity 180–250, contrast span enough), (4) glare fraction below threshold. Fail fast with specific human-friendly retake instructions ("Shadow over bottom-left corner — move lamp or rotate sheet") instead of running 10 s of OCR on a bad photo.

### 7.4 Template-guided background removal for handwriting crops

Printed baselines (`build_sheet.py:206`) and box borders will confuse a TrOCR model fine-tuned on line-cropped IAM handwriting (which has white space around lines and no boxes printed through it). Combine classical alignment with OCR:

1. Render (or read from a pristine reference scan of the blank template, cached at manifest time) the **clean template image** in canonical mm coordinates.
2. After warping the student sheet to canonical mm space via homography, align with subpixel precision (phase correlation `cv2.phaseCorrelate` / FFT phase shift on JS implementation or OpenCV.js matchTemplate small offset search ±2 mm to absorb tiny print stretch).
3. Compute **ink-only mask** = dark pixels in the scanned ROI that are **not** dark pixels of the clean printed template (with template lines dilated by 1–2 px to absorb print stretch), then either:
   - erase printed baseline/border pixels on the ROI (replace with local paper background gray) and feed clean background-padded handwriting to TrOCR, or
   - measure ink fraction of *excess ink above printed template* for the blank gate (solving C-02's ruled-box 1% false-blank failure robustly!).
4. Pad using the **local paper background median intensity** (e.g., RGB ~240 from paper) rather than stark white `255` if testing shows better model confidence — evaluate padded-vs-paper-gray on the 15-writer real dataset.

### 7.5 Review-first product UX: make the tool valuable even at 0% silent auto-accept

The spikes are (rightly) obsessed with silent autocorrection — because for grading *spelling*, a silently corrected misspelling changes a wrong score into a right score. That means you should design the product assuming **manual confirmation is a feature, not a failure**:

- **Speed of human verification beats slow automation:** For ~20 handwritten items, if OCR puts all 20 readings on one screen in a tight grid (crop image on left, editable text field pre-filled with literal reading on right), a teacher or student can visually verify all 20 in **20–45 seconds** with zero risk of silent grade corruption. Compare that to the ~40.9 s CPU OCR budget just to *maybe* auto-accept items that still have high false-discovery. Review-first UX is both **faster and safer**.
- **Smart review ordering:** sort items needing review to the top by confidence/margin, pre-expand only uncertain crops, support keyboard shortcuts (`Enter` confirm & next, arrow keys for small choices, `Tab` through fields) on desktop teacher app and swipe/tap actions with large targets on mobile.
- **Show literal vs normalized side-by-side with highlighted character differences:** use an LCS/edit-distance alignment to highlight differing characters between `literal` and `key` (e.g. `statoin` vs `station` highlight swapped `oi`). Always display **what the model literally read** — never display `key` substituted silently into the answer field (that itself would be UI-level silent autocorrection!). Keep an explicit audit trail: each graded item records `ocrLiteral`, `confirmedValue`, `decisionSource: "ocr-auto" | "user-confirmed" | "user-edited"`, and `keyMatched`.
- **Batch workflow & sheet matching for teachers:**
  - QR carries `templateId + layoutHash + pageIndex + pageCount` (compact integers — still tiny QR version). Scanner validates that the PDF layout hash matches the manifest hash — mismatched template from last year's practice test is caught immediately with a friendly error ("This sheet is template X, expected Y").
  - Student ID 7-digit grid read via bubble grader (with uncertainty → review) auto-pairs scans to class list locally; detect **duplicate Student ID** within a batch session and flag to teacher (did two students copy an ID, or was one page photographed twice?).
  - Reject non-4-marker / blurry images immediately into a "needs retake" bin while letting the batch continue.
- **Offline export & CSV formula-injection protection:**
  - `STANDARDS.md:48` commits to CSV per RFC 4180 and JSON per RFC 8259. When exporting CSV opened in Excel or LibreOffice Calc, **any cell starting with `=` or `+` or `-` or `@` (including tab/CR prefixes)** can be interpreted as a formula (`=HYPERLINK(...)`, `=cmd|...`). OCR output or edited student strings like `"=3*4"` or student names starting with `"="` become a **CSV injection vector** on the teacher's laptop. In `omr-schema` export function, sanitize/escape formula-leading strings (prefix with `'` or wrap with tab+apostrophe per established CSV hardening guidance, and add unit tests for `=`, `+`, `-`, `@`, leading whitespace/control chars). Use UTF-8 with BOM for Excel compatibility of non-ASCII characters if teacher target users open CSVs directly in Excel (document BOM choice since strict RFC 4180 tools tolerate BOM variably — offer clean UTF-8 JSON as canonical archive and Excel-friendly CSV for reports).

### 7.6 Licensing, SBOM, and attribution release hygiene

- Generate `THIRD_PARTY_NOTICES` automatically at build time (e.g., `@akansh/3rd-party-licenses` or `license-checker-rseidelsohn` — audit any tool before use, or simple lockfile script) including:
  - `js-aruco2` MIT license text **and** the BSD-2-Clause notice for `src/dictionaries/*.js` (`Copyright 2017 Rafael Muñoz Salinas` — already identified in `LICENSES.md:29`, just automate inclusion in Phase 1 rather than leaving it to Phase 5 so early beta apps don't forget it).
  - OFL 1.1 license text + Reserved Font Name notices for Source Serif 4 / Source Sans 3 (or Liberation fonts — SIL OFL requires the copyright notice and license accompany bundled fonts).
  - MIT/Apache-2.0 notices for `@huggingface/transformers` (Apache-2.0 requires NOTICE if present, and state modification if converting ONNX — for bundled ONNX from `Xenova` keep its repo attribution and commit SHA), `onnxruntime-web` (MIT).
  - Generate CycloneDX SBOM (`cdxgen`) in CI and attach to GitHub Releases so teachers/schools deploying offline bundles can audit what shipped.
- Check `PRIVACY.md` item 7 CSP wording (`wasm-unsafe-eval` allowed only where required) against actual browser behavior on Chromium/Safari/Firefox — note WebAssembly compilation in some browsers also needs `'unsafe-eval'` in older CSP implementations or blob workers (`worker-src blob:` if bundler emits module workers via blob — Vite worker `format: 'es'` in dev vs prod build differ! Test production build, not only `vite dev`).

## 8. Reassessment of Phase 0 pass bars and prioritized roadmap

### 8.1 Reassessment of the 9 bars in `docs/SPIKE-REPORT.md`

| Original bar | Repo verdict | My independent verdict | Why / what closes it |
|---|---|---|---|
| 1. Silent autocorrection ≤ 3% | mechanism verified (2.8% at M0.5, 0% at M1/2 on synthetic; pending real data) | **REOPEN — mechanism conclusion invalid until rescored** | Double-BOS bug suppresses `AUTO_CORRECT`. Fixed scoring gives **23.6% / 15.3% / 8.3%** silent autocorrection at M=0.5/1/2 on the same synthetic crops. Must re-tune policy and retest. |
| 2. ≥ 80% of correct answers auto-accepted | pending real data | **STILL PENDING — and do not gate product viability on it** | Fixed scoring actually produced 13–35% auto-accept of correct on synthetic, but with unacceptable precision. Real handwriting will tell. Plan review-assisted UX as default. |
| 3. ≤ 25% of handwriting items in review | pending real data | **STILL PENDING (unproven)** | Depends on real handwriting scores and candidate design (beam N-best + key beats string-mutation-only contrast set). |
| 4. False accept ≤ 0.5% | mechanism verified (0% false accept reported) | **REDEFINE METRIC — current formula is not false-accept rate** | Line 187 reuses silent autocorrect numerator over all crops. If defined properly as `P(wrong \| AUTO_CORRECT)` (false-discovery of auto-accept), fixed scoring gives **35.5% at M=1.0** on synthetic. |
| 5. Bubble accuracy ≥ 99% good / 97% hard | feasibility proven | **FEASIBILITY ONLY — must re-prove on real pen marks** | Filled bubbles in test were solid discs of 0.85r placed at exact manifest centers; separation ~1.00 is tautological. Test real pen shading, glare, blur, and photocopying in PWA grader harness. |
| 6. ≥ 98% photos find all four markers | met on synthetic (100% MIP_36h12 realistic aug) | **MET ON SYNTHETIC; REAL PRINT+PHOTO PENDING; estimator needs fix** | Cross-detector tests on PDFs were clean (IDs 0–3 found by js-aruco2). Perspective fixture crops markers out of frame — fix camera model with desk background before citing harsh matrix. Real print+photo round still mandatory. |
| 7. ≥ 8 / ≥ 11.8 px/mm on 3 phones | tools ready, owner action | **BLOCKED — instrument page broken by SyntaxError** | Both HTML files fail JS parsing; fix C-01, run Playwright end-to-end verification on built HTML, then run 3-phone protocol. |
| 8. PDF-to-scan region centre error ≤ 0.3 mm; QR decodes | PASS | **RENAME & QUALIFY — geometric digital fidelity only; layout semantically broken** | Tested digital `pdftoppm` raster + OpenCV render/detect, not physical scan or js-aruco2 pipeline. Missing A–D labels, label collisions, tight margins, and D7 1,200 B QR fails decode. Re-run after layout fixes with js-aruco2 + simulated camera warp. |
| 9. Scan → result ≤ 10 s (40 Q, ~20 boxes, mid-range phone) | NOT MET on CPU (40.9 s projection) | **STILL NOT MET — fix memory & workload assumptions first** | Projection assumed 20 boxes & 160 bubbles while fixture has 2 & 260; `scoreBatch` allocates ≥182.7 MB JS arrays per batch and uses private API. Measure in real browser Worker on phones; adopt review-first pipeline & N-best verification. |

### 8.2 Phased roadmap (ordered by dependency and leverage)

#### Stage A — Fix the Phase 0 record before Gate 1 approval (1–2 weeks, mostly engineering)

1. **Unbreak Spike 0.3 and automate page tests (day 1):**
   - Remove stray `});` at `capture-page-template.html:177`, rebuild `capture-test-page.html`.
   - Add Playwright test that loads the built HTML, uploads a simulated photo via `#photoInput`, asserts 4/4 markers and expected report fields, and asserts zero `pageerror`. Commit fixtures or generator script to create `tests/fixtures/sim-photo.jpg` deterministically.
   - Add `package.json` to `0.3-capture` (or root workspace) so `validate-page.js` and `build-page.js` resolve dependencies cleanly on any machine.
2. **Fix recognizer scorer and download kit (days 1–3):**
   - Add `tokenizer.json` (+ `generation_config.json`) to `download-model.py`; pin HF commit SHA; write SHA-256 manifest; remove dead line 21.
   - Fix `scoreBatch` (teacher forcing `[BOS, ...ids]` vs `[...ids, EOS]`, pad token id `1`, max-shifted logsumexp, explicit non-cache decoder export or correct zero-length cache placeholders, remove `numHeads` fallback 12 and manual encoder `Float32Array` replication where avoidable, wrap `.handler.run` behind an adapter).
   - Fix `synth-data.py` broken pairs (`council`, `holiday`) with `assert written != key` for misspelt labels; exclude `eval/private` writes; write unit tests for `contrastSet` on hyphenated/numeric keys and zone truth tables.
   - Re-run full 176-crop smoke set and publish updated honest metrics + risk–coverage table in `SPIKE-REPORT.md` (mark synthetic numbers as smoke-only as before).
3. **Fix marker math and cross-detector consistency (days 2–4):**
   - Fix `analyze.py` `d_exp` pairing (`[w_mm, h_mm, h_mm, w_mm, diag]`), remove dead lines 35–39, compute px/mm on non-perspective/rectified scenes only, log detector exceptions in `detect.js` rather than silently swallowing.
   - Correct S-9 in `DECISIONS.md` and `SPIKE-REPORT.md` to reflect measured truth (bit matrices and ids 0–3 match for same-named dictionaries; avoid naming confusion between `ARUCO` vs `ARUCO_7X7_1000`; real hazard is cross-family false IDs and phantoms, mitigated by expected-ID + geometric homography check).
4. **Rebuild layout contract & templates cleanly (days 3–7):**
   - Implement a single `computeLayout(pageSize, profile)` function (in TypeScript so PWA and desktop share it from day one — Python spike can consume exported JSON manifest and just render it).
   - Add `A / B / C / D` column headers centered over option columns; number items 1–40 cleanly; fix `Student ID`/`Section` label placement so labels never touch `nameBox`; center row labels via fixed-box `align(center + horizon)`.
   - Compute vertical positions from page height so both **A4 (210×297)** and **US Letter (215.9×279.4)** pass with ≥10 mm text margins and ≥10–12 mm fiducial margins and ≥4 mm fiducial quiet zones.
   - Render **vector** ArUco markers from dictionary matrices at exact 16 mm black square and **vector** QR from matrix with small binary payload (≤50 B for sheet manifest QR, ≤50 B for Unlock QR), with `qr.rect` documented clearly. Keep D-22 footer inside ≥8 mm bottom margin (adjust footer size/position or bottom inset if needed — e.g. bottom fiducials inset 12 mm end at y=285, footer at y=287–290 mm gives ≥7 mm bottom margin; test on real office printers to verify nothing clips).
   - Remove `(deliberate misspelling)` gray note from participant collection sheet; fix calibration sheet right-ruler label range text.
   - Write a **layout linter** run in CI (checks every bubble/marker/label/QR/box bounding box for pairwise overlaps, minimum printer margins, fiducial quiet zones, and PDF text bbox checks via PyMuPDF so actual rendered glyph boxes are tested, not just manifest rectangles!). Also do a **mandatory human visual checklist** before tagging a fixture ready (item present, option labels present, numbering sequential, instructions accurate).
5. **Reproducibility & document cleanup (days 4–8):**
   - Replace all `/home/z/my-project` absolute paths (`collect.py`, `consent-form.js`), vendor OFL fonts into repo with license files, add pinned Python lockfile (`requirements.txt` / `pyproject.toml`), remove Linux-only `pdftoppm` dependency or document per-OS install cleanly (PyMuPDF rendering is simplest cross-platform).
   - Fix `scripts/consent-form.js` to generate canonical `docs/templates/consent-form.docx` deterministically, convert PDF with reproducible command (LibreOffice headless pinned/version-documented), set `keepNext: true` on headings and fit form onto 1 page, add D-22 footer pair, regenerate both tracked DOCX and PDF so they match. Update `DATA-COLLECTION.md` consent scope (model training separate opt-in clause if training ever planned, retention limit, withdrawal channel).
   - Change all `package.json` `license` fields to `"MIT"`, add `"private": true`, replace failing stub `test` scripts with real tests, pin exact dependency versions, document actual installed transitive `onnxruntime-web` dev version via `npm ls`.
   - Write missing spec files (`docs/LAYOUT-CONTRACT.md`, `docs/HANDWRITING-POLICY.md`, full D-1..D-23 table in `DECISIONS.md`), fix S-3 vs S-8 contradiction, update stale long-edge comments/JSON keys, remove `tools/` from README layout or add the directory, clean up `download/README.md`, fix `PRIVACY.md` numbering/grammar and WCAG target (WCAG 2.2 AA).
   - Correct `STANDARDS.md` PDF/UA claim to "tagged PDF (PDF/UA-1 target)" until `pdf_standards=['ua-1']` compiles and veraPDF passes; add document title/lang and `alt` handling now so it passes sooner.
6. **Strategic owner decisions before Gate 1 sign-off:**
   - Decide market positioning in light of IELTS computer transition (C-07): recommend positioning as general offline OMR practice tool with IELTS-style spelling template as one profile.
   - Decide IAM/TrOCR license risk tolerance (C-08): document non-commercial study intent now, open evaluation of commercial-clean OCR alternatives, legal review before any paid distribution. Correct `LICENSES.md` to note IAM fine-tune provenance of base weights.
   - Run **gitleaks** over git history (expect only local `file:` `.env` in `731d587` — note in security log, enable GitHub secret scanning + push protection), configure real git author identity for future commits, enable branch protection on `main`, add CI workflow below.

#### Stage B — Close Gate 1 with physical evidence (3–4 weeks, owner-led with 3 phones + writers)

- **3-phone camera protocol (after Stage A fix lands):** run fixed `PROTOCOL.md` plus 3 extra shots per phone (landscape/90° rotated sheet, sheet on dark wooden desk background occupying ~60% of width, slight hand shadow). Confirm ≥8 px/mm bubble gate on framing A and marker find rate on real prints.
- **Physical print + photocopy + bubble ROC round:**
  - Print on at least one B/W laser printer and one inkjet (plus one photocopy generation). Check bottom/edge content doesn't clip on any printer.
  - Have 10–20 people shade bubbles naturally (black ballpoint pen primarily; note light pencils too if you claim pencil support) and create controlled error cases (cross-outs, double marks, faint shading). Photograph on 3 phones and measure bubble grader ROC on projected-disc grader (fill margins vs false marks) — establish actual achievable rates vs Bar 5 (≥99% good / ≥97% hard).
- **Real handwriting evaluation (≥15 writers, writer-disjoint where training ever involved):**
  - Collect with revised non-primed collection sheet and updated consent forms. Use `capture-test-page.html` quality gate (now fixed and browser-verified) before accepting a photo; strip EXIF from any shared sample folder.
  - Measure TrOCR greedy CER/exact, padded vs paper-gray background padding, template-baseline removal benefit, and corrected candidate verification risk–coverage curves per writer and per cursive/print split. Keep `AUTO_CORRECT` disabled unless risk-coverage proves your chosen precision target at useful coverage — otherwise ship **review-first** with pride (it is safer and genuinely useful).
- **Real phone browser Worker benchmark:**
  - Measure OCR speed, peak JS/WASM memory, and battery/thermal behavior in a **Web Worker in a production-built PWA** (strict CSP, self-hosted model & ORT WASM, `allowLocalModels=true`, `useWasmCache` tested against CSP) on one mid-range Android, one budget Android, and one iPhone (Safari). Compare WASM SIMD vs WebGPU measured on device, not assumed.

#### Stage C — Phase 1–4 product build (after Gate 1 passes)

- pnpm monorepo + GitHub Actions CI matrix:
  - `packages/omr-schema` (Zod schemas with schema version, `computeLayout` with integer micrometers, RFC 8785 canonical hash + cross-language test vectors, pure grader with 100% branch coverage + `fast-check` property tests including shuffled manifest bubble order invariance and CSV formula-injection sanitization tests, UK/US variant tables & IELTS-equivalence unit tests with explicit doc spec, AES-GCM + AAD + Ed25519 sign/verify with compatibility fallback, `template codec` version migration tests).
  - Desktop Tauri app (`typst-as-lib` + vendored `embed-fonts` fonts, deterministic PDF builds byte-identical across two runs and verified against committed snapshots after normalizing metadata, OS keychain private key storage).
  - PWA (Vite + React + `vite-plugin-pwa`): code-split heavy OCR so initial JS stays tiny and bubble-only templates never download TrOCR; lazy-load TrOCR only when manifest has handwriting items; Web Worker non-blocking inference (measure main-thread frame responsiveness); strict CSP tested in Playwright against production build; "Clear all local data" clears Cache Storage + IndexedDB + localStorage; WCAG 2.2 AA audit (axe-core in Playwright for automated checks + manual keyboard/screen-reader pass).

### 8.3 CI checks that would have caught every P0 in this report automatically

A concrete `.github/workflows/ci.yml` outline to implement in Stage A (adapt runner versions to stable releases available when you commit):

```yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }        # full history for gitleaks if run
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - uses: actions/setup-python@v5
        with: { python-version: "3.12" }
      - run: pip install -r requirements-lock.txt
      - run: pnpm install --frozen-lockfile
      # 1. Every JS/inline script parses and package tests pass (no stub exit-1 scripts)
      - run: pnpm -r test
      # 2. Static syntax check of inline scripts in all built HTML files
      - run: python scripts/check_inline_js.py   # uses node --check on each <script> body
      # 3. Rebuild templates & prove committed canonical artifacts match generators
      - run: python scripts/build_all_templates.py
      - run: git diff --exit-code docs/templates/
      # 4. Layout contract linter on A4 AND Letter (overlaps, margins, quiet zones)
      - run: python scripts/lint_layout.py --formats A4,Letter
      # 5. Real PDF/UA gate if claimed (veraPDF Docker) + font embedding check
      # - run: docker run --rm -v "$PWD/docs/templates:/pdf" verapdf/verapdf:latest --flavour ua1 /pdf/*.pdf
      # 6. Browser E2E on built capture page + PWA (catches SyntaxError and remote CDN fetches)
      - run: pnpm exec playwright install --with-deps chromium
      - run: pnpm test:e2e
      # 7. Model/tokenizer offline load test (catches missing tokenizer.json)
      - run: pnpm test:model-offline -- --offline
      # 8. Supply chain & secret hygiene
      - run: pnpm audit --prod
      - run: npx gitleaks detect --source . --verbose
```

Also add a Playwright network assertion for the offline PWA requirement: load app, then set `context.setOffline(true)`, load model from cache, and run a scan — assert zero network requests and zero external-origin requests (`huggingface.co`, `cdn.jsdelivr.net`, fonts.googleapis.com, etc.) on every run including first cached load.

## 9. Source references and standards links

**External primary sources consulted online (verified 2026-12-20):**
1. IELTS official announcement, *Updates to IELTS test delivery* (5 March 2026): `https://ielts.org/news-and-insights/updates-to-ielts-test-delivery` — quote: *"after careful review, from mid-2026, we will no longer offer IELTS as a paper-based test. All IELTS tests will be delivered on computer. Exact timelines will vary by market."*
2. IELTS official page, *Updates to IELTS Writing test delivery mode* (Writing on Paper format table: Listening & Reading on computer, Writing on paper, not for UKVI): `https://ielts.org/organisations/ielts-for-organisations/test-types/ways-to-take-ielts/updates-to-ielts-writing-test-delivery-mode`
3. British Council test-day advice (black ink pen provided/required on paper tests): `https://takeielts.britishcouncil.org/what-is-ielts/test-day-advice` and Writing on Paper pen requirement: `https://takeielts.britishcouncil.org/what-is-ielts/how-it-works/test-modes/computer-writing-on-paper`
4. Hugging Face model cards:
   - `https://huggingface.co/microsoft/trocr-small-handwritten` — explicitly titled *"TrOCR (small-sized model, fine-tuned on IAM)"*; example image URL hosted on `fki.tic.heia-fr.ch`.
   - `https://huggingface.co/Xenova/trocr-small-handwritten` — ONNX conversion with `base_model: microsoft/trocr-small-handwritten`, MIT tag, ONNX weights in `onnx/` subfolder.
5. IAM license discussion in upstream repo: `microsoft/unilm` issue #1620, *Possible TrOCR License Conflict*, `https://github.com/microsoft/unilm/issues/1620` — open at check time (1 comment, no maintainer clearance); quotes IAM terms *"This database may be used for non-commercial research purpose only."* (FKI IAM database host URLs referenced by the issue and model card: `https://fki.tic.heia-fr.ch/databases/iam-handwriting-database` and `https://fki.tic.unibe.ch/databases/iam-handwriting-database` — unreachable from this sandbox's network; re-verify directly.)
6. MDN Browser Compat Data, `SubtleCrypto` `ed25519` (`sign`, `verify`, `importKey`, `generateKey` version_added: Chrome 137, Firefox 129, Safari 17, Android mirrored): `https://github.com/mdn/browser-compat-data/blob/main/api/SubtleCrypto.json`
7. W3C WCAG 2.2 Recommendation: `https://www.w3.org/TR/WCAG22/` (criteria 2.4.11, 2.5.7, 2.5.8, 3.2.6, 3.3.7, 3.3.8).
8. ISO/IEC 18004 (QR Code, quiet zone & encoding): ISO page `https://www.iso.org/standard/62021.html` (verified to be ISO/IEC 18004:2015, Edition 3, now marked **Withdrawn** and revised by ISO/IEC 18004:2024 — the 4th edition). Cite **ISO/IEC 18004:2024** in `docs/STANDARDS.md` rather than the withdrawn 2015 edition (4-module quiet zone is unchanged).
9. ISO 14289-1 (PDF/UA-1) & veraPDF validator: `https://verapdf.org/` (and PDF Association PDF/UA resource `https://pdfa.org/resource/pdf-ua/`).
10. NIST SP 800-38D (Galois/Counter Mode AES-GCM): `https://csrc.nist.gov/pubs/sp/800/38/d/final`; RFC 5116 (AEAD interface): `https://www.rfc-editor.org/rfc/rfc5116`.
11. RFC 8785 (JSON Canonicalization Scheme): `https://www.rfc-editor.org/rfc/rfc8785`; RFC 8259 (JSON): `https://www.rfc-editor.org/rfc/rfc8259`; RFC 4180 (CSV): `https://www.rfc-editor.org/rfc/rfc4180`.
12. js-aruco2 repository (version 2.0.0 installed): `https://github.com/damianofalcioni/js-aruco2` — MIT core, BSD-2 dictionary data files (`src/dictionaries/`).
13. OpenCV `aruco` module documentation (detector/dictionary APIs): `https://docs.opencv.org/4.13.0/d5/d1d/group__objdetect__aruco.html` (`4.x` URL redirects to versioned docs). Note on `DECISIONS.md:19` citation of `https://github.com/opencv/opencv/issues/15514`: GitHub API confirms that issue's title is *"build aruco.DetectorParameters in Javascript"* (closed) — it concerns `DetectorParameters` construction in JS builds, which is weaker evidence than `DECISIONS` implies for "aruco missing/broken in stock opencv.js". Using `js-aruco2` for detection (chosen here) is still well justified — cite your own measured `js-aruco2` tests as the primary justification and treat OpenCV.js ArUco support as untested/unverified unless benchmarked in `@techstark/opencv-js` 5.x.

**Local source files cited with exact line numbers (all in repo at commit `76f2bbf`):**
- `eval/spikes/0.1-recognizer/harness.mjs` (lines 24–28, 34–42, 45–60, 63–105, 131–190)
- `eval/spikes/0.1-recognizer/download-model.py` (lines 11–26)
- `eval/spikes/0.1-recognizer/synth-data.py` (lines 24–42, 68–81, 87–110)
- `eval/spikes/0.1-recognizer/build-collection-sheet.py` (lines 18–61)
- `eval/spikes/0.2-markers/analyze.py` (lines 30–48)
- `eval/spikes/0.2-markers/detect.js` (lines 20–33), `detect_sweep.js` (line 19), `gen_pages.py` (lines 1–16, 35–46, 62–72, 86–94, 125–138), `render_js.py`, `render_js` users `diagnose.py` / `exp2.py` / `sweep-gen.py` / `selftest.js`
- `eval/spikes/0.3-capture/build-page.js` (lines 8, 11–23), `build_calibration.py` (lines 22–25, 34–86), `capture-page-template.html` (lines 80–245, specifically 144–170 and 175–177), `capture-test-page.html` (line 1455), `validate-page.js` (lines 1–96), `PROTOCOL.md`
- `eval/spikes/0.4-layout/build_sheet.py` (lines 23–50, 60–150, 157–212, 223–255), `measure_roundtrip.py` (lines 18–162)
- `eval/spikes/0.5-size-speed/collect.py` (lines 7–90)
- `scripts/consent-form.js` (lines 22–35, 41–75, 78–144)
- All files under `docs/`, `README.md`, `.gitignore`, `download/README.md`, `eval/research/*`, and lockfiles.
