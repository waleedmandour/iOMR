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
| pnpm | 10.34.10 | MIT | npmjs.com/package/pnpm |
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
  copy (**superseded by S-8: the search copy caps the SHORT edge at 1200 px** —
  the original "long edge" wording was a refactor leftover, audit H-08.2) and
  refines corners at full resolution (per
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
  rendered from the same dictionary data as the detector. **Corrected
  2026-12-20 (audit H-03): the original claims here did not reproduce.**
  Measured by `eval/spikes/0.2-markers/s9_check.py` and independently by the
  audit: OpenCV's and js-aruco2's bit matrices for ids 0-3 **match 1:1** for
  both `ARUCO_MIP_36h12` and `ARUCO_7X7_1000`, and **both draw bit 1 white**.
  The old "[2, 413] ordering" / "bit 1 black" claims were an experiment
  artifact (most plausibly the js dictionary literally named `ARUCO` — a
  different 25-bit set — being compared against `DICT_7X7_1000`). The REAL
  verified hazard is **cross-dictionary false IDs**: one family's detector on
  the other family's markers returns plausible but wrong ids
  (`[630, 63, 452, 854]`, `[213, 53, 99, 192]`), which the expected-ids +
  expected-corner rule rejects — keep that rule, and bind the dictionary
  identity into the QR payload (`dictionaryCode`). Product sheets render the
  bit matrices as **vector rects** (`out/js-dicts.json` via
  `export_dicts.js`; js-aruco2's `generateSVG` wrapper is NOT used — its
  80 % black square / 1-module built-in ring would break the 16 mm contract,
  audit H-02), so Python test-corpus rendering cannot drift from the browser
  detector.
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

## Owner decisions (2026-12-20, third session — external audit response)

An independent code audit (59 tracked files, all measurements reproduced)
found fatal defects in three headline results and two strategic risks. All
P0 code fixes are landed this session; the bars they affected are re-opened
in SPIKE-REPORT. Decisions taken:

- **D-24 Audit fixes and honest records.** Capture page SyntaxError fixed
  with a build-time `vm.Script` syntax gate (C-01); recognizer scoring
  fixed (double-BOS → proper teacher forcing; honest numbers published,
  C-02); `analyze.py` edge pairing fixed (C-04); downloader pinned to the
  HF commit SHA with SHA-256 manifest + tokenizer.json (C-05); fixture v3
  with A-D labels, ≥6 mm margins, vector markers/QR, A4+Letter layouts and
  a build-time layout linter (C-03, H-01, H-02); QR budget revised from
  ≤1,200 B (QR v29, undecodable at capture gates — measured 0/20) to the
  **24-byte binary template payload** (QR v2, ~1.0 mm pitch); S-9/S-3
  records corrected above; PDF/UA claim corrected to "compiles with
  pdf_standards ua-1" (measured: descriptive `alt` strings required,
  `alt: none` rejected by typst-py 0.15.2).
- **D-25 Strategic repositioning (market reality).** IELTS announced on
  2026-03-05 that from mid-2026 paper-based IELTS ends (market-dependent;
  Listening/Reading computer-delivered; ielts.org/news-and-insights/
  updates-to-ielts-test-delivery). Track 1 is therefore a **general
  offline paper-assessment and practice generator** (classroom quizzes,
  mock exams, any OMR sheet); **IELTS-style spelling/short-answer practice
  is one template among several**, not the whole premise; a market/date
  config accompanies any IELTS-specific template.
- **D-26 Review-first marking (product default).** Two zones only —
  AUTO_CONFIRMED / REVIEW. Silent auto-accept stays disabled until a
  real-writer risk–coverage study shows auto-accept precision ≥ 99.5% at
  useful coverage; AUTO_INCORRECT is not a default zone (docs/
  HANDWRITING-POLICY.md). Measured basis: corrected scoring gives 24.4 /
  14.1 / 5.1 % silent autocorrection at margins 0.5/1/2 and ~40 % wrong
  answers among auto-accepts on synthetic data.
- **D-27 Answer-key authenticity.** AES-GCM per-bundle: fresh 96-bit nonce
  per encryption, AAD binds {version, templateId, layoutHash} so a bundle
  cannot be transplanted onto another template. Because GCM authenticates
  under the same key that decrypts, an **Ed25519 detached signature** over
  the canonical bundle payload (teacher desktop private key in the OS
  keychain; PWA verifies with the public key) guards against post-unlock
  forgery. WebCrypto Ed25519 needs Chrome 137+/Firefox 129+/Safari 17+;
  fallback = ECDSA P-256 (universal) or audited `@noble/ed25519`.
  Unlock QR ≤ 50 B byte-mode; if a deep link ever carries the key it must
  use the URL fragment (`#k=…`), never the query string.
- **D-28 Export hygiene.** CSV exports follow RFC 4180 **plus**
  formula-injection sanitisation (cells starting with `=`/`+`/`-`/`@` after
  control-character stripping are prefixed/apostrophe-escaped; unit tests
  mandatory). UTF-8 with BOM offered for Excel; canonical archive format
  is JSON.
- **D-29 Accessibility targets.** Apps target **WCAG 2.2 AA** (adds
  2.5.8 target size, 2.5.7 dragging, 2.4.11 focus-not-obscured — all
  relevant to the review UI). PDFs compile with `pdf_standards=["ua-1"]`
  + veraPDF in CI at Phase 1 (measured this session: title/author/lang +
  descriptive `alt` compile cleanly on typst-py 0.15.2; `alt: none` does
  not satisfy UA-1 there).
- **D-30 Base-model provenance.** `Xenova/trocr-small-handwritten` (the
  weights actually shipped) is an ONNX conversion of
  `microsoft/trocr-small-handwritten`, whose card titles it "fine-tuned on
  IAM"; IAM terms restrict use to non-commercial research, and the
  upstream licensing question (microsoft/unilm#1620) remains open with no
  maintainer clearance. Consequence: iOMR is recorded as a **non-commercial
  study/classroom tool** for the recogniser path; any paid distribution
  requires qualified legal review of IAM-derived weights first, and a
  parallel evaluation of commercial-clean recogniser alternatives is on
  the roadmap. See docs/LICENSES.md.

Provenance note: decisions D1-D19 originate from the owner's planning
brief (not committed verbatim to this repo). One-line titles: D1 product
name/architecture; D3 manifest single source + Typst absolute-mm rendering;
D6 js-aruco2 detection in the browser; D7 printed QR payload budget
(revised by D-24); D8 encrypted `.omrkey` bundle + Unlock QR; D9 model
download UX (size/progress shown, offline cache); D10 literal handwriting
reading without spell correction; D13 digit-grid identifiers (superseded
by D-21's header block).

## Owner decisions (2026-12-21, fourth session — Phase 1 build)

- **D-31 Print renderer for Phase 1 = pdf-lib (TypeScript).** The original
  plan embedded Typst via typst-as-lib in the Tauri Rust shell (S-1/D3).
  The owner chose the verified-in-CI TypeScript renderer for v1: the
  manifest-driven pdf-lib renderer produces byte-deterministic vector PDFs
  with embedded OFL fonts (S-12 honoured via fixed timestamps). Geometry
  is unchanged (same manifest), so the Typst/Rust path can replace the
  renderer later without touching layout or scanning. Consequence accepted
  for v1: pdf-lib output is not tagged PDF/UA-1 — the UA-1 claim reverts
  to "target" until the Typst path returns (veraPDF gate deferred with it).
  New verified dependency: `pdf-lib` 1.17.1 + `@pdf-lib/fontkit` 1.1.1
  (both MIT) and `qrcode-generator` 1.4.4 (MIT, byte-mode matrix output).
- **D-32 Workspace build (Phase 1).** pnpm monorepo with exact pins; the
  student PWA is deployed as static output to the owner's existing Vercel
  project (framework Vite, root directory apps/pwa); OCR model + ORT wasm
  are self-hosted with the app (zero third-party runtime requests).
  Ed25519 via `@noble/curves` 1.9.7 (audited; WebCrypto Ed25519 is not yet
  universal — D-27 fallback note stands).
- **D-33 Phantom-candidate area guard.** The scan pipeline keeps, per
  expected id, the largest quad, and additionally rejects marker sets
  whose quad areas are inconsistent (a phantom decoded inside a real
  marker or inside QR finder patterns is much smaller / inconsistent with
  the median area). Measured on the synthetic covered-corner scene.

- **D-34 Grade-release policy (`releaseGrades`, owner brief 2026-12).**
  Assessments gain a per-assessment setting inside the encrypted payload
  spec: `"auto"` shows the student their score immediately after they
  confirm the review screen; `"off"` (default) keeps marks teacher-only and
  the scan app shows a withheld notice instead. The field is deliberately
  OPTIONAL (no zod default) and stripped from the manifest before hashing,
  so the layout hash keeps binding geometry only and bundles exported
  before the field existed stay verifiable. All student details are saved
  on the teacher side regardless of the setting.
- **D-35 Self-contained Scan QR (owner brief 2026-12).** The desktop export
  gains a fourth printable file, `<assessment>-scan-qr.pdf`: one URL QR
  (`<pwaUrl>#s=<b64url(unlock 36 B)>.<b64url(scan-bundle binary, schema
  v3)>`) carrying the unlock key AND the encrypted answer-key bundle, so a
  non-technical teacher or any student can onboard the marking app with a
  single phone-camera scan and go straight to scanning their sheet. The
  compact binary keeps the Ed25519 signature and the GCM AAD binding fully
  verifiable (signedBytes excludes createdAt; the reconstructed envelope
  carries `createdAt: ""`) and stays under the printable budget for every
  sheet the app supports (20q: ~1.3 kB, 40q+4 written: ~2.1 kB, QR v40-L
  ceiling 2,953 B). Threat model: the printed page embeds the marking key —
  inherent to student self-scanning, identical in kind to the Unlock QR
  page; teachers hand it out for the test and keep it with the papers. The
  desktop verifies the student app URL is reachable (manual, one-way,
  no-cors) before the teacher prints.
- **D-36 Results dashboard on the desktop (owner brief 2026-12).** Imported
  scan results persist in localStorage (`iomr.results.v1`, dedupe key
  templateId-studentId-gradedAt) and power a per-assessment dashboard:
  count/mean/median/range chips, a 10-band score-distribution SVG chart, a
  question-difficulty strip, a per-student table and Excel-safe CSV
  downloads (per assessment and all). No chart library (zero new deps);
  charts are inline SVG.
- **D-37 Handwriting recogniser stays on the scanning device (owner brief
  2026-12).** With students scanning their own sheets (D-35) the marks must
  exist at scan time, so TrOCR keeps running in the student PWA, on-device
  and offline (D-9/D-30 unchanged). Moving it to the desktop would require
  the photo to reach the desktop first — a server or file shuttle — breaking
  the no-upload commitment and delaying the auto-release score screen. The
  desktop stays lean: it imports finished, review-confirmed result JSONs.
- **D-38 Sheet layout fixes (owner brief 2026-12).** (a) Every digit
  write-box is horizontally centred on its bubble column (the old +500 µm
  offset skewed squares 3 mm right of the bubbles beneath them); (b) the
  sheet instructions now read "Use an HB pencil only" (owner request),
  replacing the black/dark-blue pen convention; goldens regenerated, layout
  contract §4 updated to match.

- **D-39 HB pencil only + erase instruction (Claude brief, owner adopted
  2026-12).** The sheet now reads "Use an HB pencil only. Write your name
  and college in BLOCK CAPITALS. To change an answer, erase it completely."
  (one instruction line, layout v6; supersedes the D-25 black/dark-blue pen
  convention). The extra sentence changes the layout hash, so **sheets
  printed with layout v5 or older must be reprinted** - the scanner compares
  the layout hash and will not mix layouts. Docs updated: STANDARDS §1/§5,
  LAYOUT-CONTRACT §4.
- **D-40 Faint or partly erased marks go to review (provisional; Claude
  brief, owner adopted 2026-12).** The grader was calibrated on pen ink:
  a pixel counts as ink below 0.6 × local paper brightness and a bubble
  counts as marked at fill ≥ 0.4, so a light HB pencil mark (or a leftover
  erasure shadow) could be recorded as a **confident blank**. New provisional
  band FILL_FAINT_THRESHOLD = 0.15 ≤ fill < 0.4: never counted as marked
  (no guessing) but the row is sent to REVIEW, and the student's review
  screen shows a "faint or partly erased" chip. Thresholds are provisional
  until the HB calibration protocol (docs/HB-CALIBRATION-PROTOCOL.md) has
  been run on real pencil sheets with at least three phones.
- **D-41 "Release grades: off" withholds EVERY verdict and score from the
  student (v0.3 brief, owner adopted 2026-12).** Three leaks closed:
  (1) the student review screen no longer shows "matches key / does not
  match key" for written answers — the student confirms the reading, never
  its mark; (2) the per-result JSON and the CSV export carry READINGS ONLY
  for assessments whose marks are withheld (per-question verdicts null,
  score zeroed, `pipeline.marksWithheld: true`) — the teacher's desktop
  re-grades such imports against the archived key (`iomr.teacher.keys.v1`,
  saved at every export) and the dashboard shows "not graded" instead of a
  false 0 when the key is missing, excluding those rows from statistics;
  (3) the desktop export screen now states plainly that the OFFLINE
  FALLBACK CANNOT FULLY PROTECT THE KEY: the printed Scan QR carries the
  answer key inside its link, so the page must be handed out for the test,
  kept with the papers and destroyed after marking. The Phase 1 Teacher
  Mode relay sends sheets WITHOUT any key (phone never holds one).
- **D-42 Teacher Mode relay (v0.3 brief, owner adopted 2026-12).** A new
  phone-to-desktop path: the teacher's phone scans a stack of sheets and
  each appears on the desktop within seconds. The PHONE ENCRYPTS each
  submission to the desktop's X25519 public key (ephemeral ECDH + HKDF →
  AES-256-GCM) and SIGNS it with its device Ed25519 key; the relay (small
  serverless functions deployed with the PWA) stores CIPHERTEXT ONLY and
  deletes each submission when the desktop confirms receipt (ack) or after
  24 h, whichever comes first. The phone NEVER holds an answer key — the
  desktop grades (this AMENDS D-37 only in Teacher Mode: the handwriting
  recogniser still never leaves the scanning device in student mode, and
  Teacher Mode phones do not run OCR at all; they attach crops that the
  teacher reads on the desktop). The relay decision REQUIRES the owner's
  sign-off before production use ("Ask me before": provider choice/cost;
  storing any student data outside Oman — the shipped default stores
  nothing durable and production pair-starts are refused until a durable
  adapter is configured, so nothing can leak by accident).
- **D-43 Secured entry: device pairing, not a web password (v0.3 brief).**
  A password checked inside a web app is not security, so Teacher Mode is
  gated by a device authenticator: the desktop shows a ONE-TIME pairing QR
  (Ed25519-signed by the teacher's existing identity, expires in 2 minutes,
  single-use, carrying only the PUBLIC sheet spec — never the answer key);
  the phone claims it and then protects Teacher Mode with a passkey
  (platform WebAuthn) or a 6-digit PIN (PBKDF2-SHA256 120k, 5 attempts →
  doubling lockout, persisted). Teacher Mode locks after 5 minutes of
  inactivity. The relay accepts submissions only from paired (and
  non-revoked) devices; the desktop lists paired devices and can revoke
  them immediately. Envelope identity is enforced end-to-end: the relay
  rejects envelopes whose devicePub does not match the paired device, and
  the desktop verifies the device signature on decrypt.
- **D-44 Two-up sheets, layout v7 (v0.3 brief, owner adopted 2026-12).**
  "Sheets per page: 1 or 2" — 2 prints TWO COMPLETE half-page sheets on one
  portrait page (A5-landscape halves on A4, half-Letter on US Letter) with
  a dashed cut line, per the brief's arrangement: identity grids on the
  left, questions in two columns of 10 on the right, name and college
  across the top, HB-pencil instruction, template QR (12 mm) and
  attribution line per half. Bubble diameter (4.2 mm) and every pitch are
  unchanged. **Marker ids 0-3 belong to the top half and 4-7 to the bottom
  half**, so an uncut page is read as two independent sheets and a cut
  half is still scannable on its own; `pipeline.ts` no longer hardcodes
  the 20 mm marker centres or the id ≤ 3 ceiling — BOTH come from the
  manifest (`sheets[]`, `markers[].center`), and `detectSheetGroups` fits
  one homography per complete group. Offering two-up is gated to
  mcqCount ≤ 20 (two columns of 10 per half; the UI disables the option
  with the reason); named parts (section bands) and more than 2 written
  answers per half do not fit and are blocked with a teacher-readable
  message. **layoutVersion 7 binds two-up geometry; v6 sheets are
  untouched byte-for-byte** — `sheetsPerPage: 1` and absent produce the
  SAME layout hash, so every previously printed sheet and existing bundle
  remains verifiable (nothing becomes unreadable).

- **D-45 Relay production storage = Upstash Redis, ap-south-1 Mumbai; desktop tokens 30 days (relay hardening, v0.3 brief).**
  The brief chose the provider: a free-tier Upstash Redis database in
  ap-south-1 (Mumbai), with the Vercel function pinned to `bom1` so the
  ciphertext never leaves that path. The adapter
  (`api/lib/relay-store-upstash.js`) implements the same contract as the
  memory store (contract tests run against BOTH) and uses native TTLs:
  pairings 2 minutes, submissions 24 h, **desktop tokens and device
  records 30 days** (a full term; the desktop re-pairs with a fresh QR
  after that). Storage selection is FAIL CLOSED (`relay-entry.js`): an
  unknown `IOMR_RELAY_STORAGE` value or missing credentials returns 503
  for every op, and `memory` is refused on Vercel (platform detected
  from the environment, never the Host header). The single-use pairing
  claim is an atomic GETDEL; poll now REDELIVERS every unacknowledged
  submission until it is acked or expires (no lost submissions), and
  ack deletes only ids belonging to the caller's pairing. The function
  is reachable in both deployment modes via the root `api/relay.ts`
  wrapper (the workspace copy was never deployed under Mode A —
  verified live: `POST /api/relay` returned the SPA's 405). The relay
  was NOT deployed to production with these changes yet; the owner
  configures Upstash + env vars and validates on a preview deployment
  first (docs/VERCEL-DEPLOY.md, docs/VALIDATION-v0.3.0.md).
- **D-46 Relay access control: enrolment code + rate limits + Tauri-only CORS (relay hardening, v0.3 brief).**
  `pair-start` on a public relay requires an owner-issued enrolment code
  (`IOMR_RELAY_ENROLMENT_CODE`, server-side secret; constant-time
  compare). A server deployment (Vercel) WITHOUT a configured code fails
  closed (503 `enrolment-unconfigured`) — an open pairing endpoint can
  no longer ship by accident. Rate limits (fixed windows, atomic in
  Upstash): pair-start 10, pair-claim 20, submit 120 per 10 minutes per
  client/device. Request bodies are capped at 2 MB (413), and internal
  errors never reach callers (`{error:"internal"}`, detail only in
  server logs). CORS allows exactly the three real Tauri 2 webview
  origins — `tauri://localhost` (macOS/Linux WebKit),
  `http(s)://tauri.localhost` (Windows WebView2) — plus
  `http(s)://localhost|127.0.0.1|[::1]` for development; no wildcard.
  The desktop stores the code in localStorage beside its other pairing
  secrets (same trust boundary as the archived X25519 private key); an
  OS-keychain plugin is the documented follow-up if the institution
  requires hardware-backed secret storage.

- **D-47 Reader v2: continuous darkness + per-sheet empty baseline; thresholds PROVISIONAL (rc.2 accuracy work, 2026-12-30).**
  The synthetic pilot (eval/benchmark/, 20 sheets/condition, seed 2026)
  showed v1's 0.6 x paper ink cut-off silently blanks light pencil marks
  (93.3% of marked answers at lightness 0.65, 100% at 0.75) and scores
  erasure traces as answers (33.8% of blank rows at ghost 0.4-0.55).
  Reader v2 (packages/omr-schema/grader-v2.ts) measures darkness
  continuously (meanDark vs local paper + darkPeak for dots/ticks/crosses
  + connected dark region), estimates an empty-bubble baseline per sheet
  from per-row minima, compares rows against it AND against the sheet's
  reference mark darkness, and sends anything between "clear mark" and
  "indistinguishable from empty" to REVIEW. Thresholds
  (V2_EMPTY_MARGIN_DARK/PEAK, V2_STRONG_MIN, V2_REF_*) are PROVISIONAL
  and must be calibrated on real HB pencil marks per
  docs/HB-CALIBRATION-PROTOCOL.md before being treated as stable; the
  synthetic sweep (lightness 0.1-0.85, cover 0.3-0.85, ghost 0.4-0.85,
  grain/tint/glare/curl/JPEG) shows zero silent errors at the acceptance
  targets, with review-rate trade-offs reported in
  eval/benchmark/REPORT-v1-vs-v2.md. The app default stays v1 until the
  owner approves the rc.2 flip (DEFAULT_READER).

## Open items for STOP GATE 1

See `docs/SPIKE-REPORT.md` (measured numbers vs bars, owner actions: three
phone runs of spike 0.3, 15-writer handwriting collection per
`docs/DATA-COLLECTION.md`, print-and-photograph protocol).

