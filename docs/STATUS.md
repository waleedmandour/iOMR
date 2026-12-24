# STATUS

Updated: 2026-12-24 (eighth owner session — relay hardening for a real
deployment + consent wording finalised; stacked on PR #16)

## Done (eighth owner session, 2026-12-24 — relay hardening + consent wording)

- **Relay deploys and is reachable (A3/A4):** root `api/relay.ts` wrapper
  (Mode-A deployments never picked the workspace function up — verified
  live: `POST https://iomr.vercel.app/api/relay` answered the SPA's 405
  with `content-disposition: index.html`); `/api/*` excluded from the SPA
  rewrites in both `vercel.json` files; function pinned to `bom1` in
  vercel.json; ONE shared transport (`api/lib/relay-http.js`) for the
  Vercel entries and the dev server — CORS allows only the three real
  Tauri origins + localhost (no wildcard), 2 MB body cap, error masking,
  OPTIONS handled.
- **Production storage adapter (A1):** Upstash Redis (free tier,
  ap-south-1 Mumbai) implementing the same `RelayStore` contract as the
  memory store — contract tests run against BOTH adapters (Upstash over a
  fake REST pipeline; live DB validated by the owner on preview, see
  docs/VALIDATION-v0.3.0.md). Native TTLs: pairings 2 min, submissions
  24 h, desktop tokens + device records 30 days (D-45). Storage selection
  FAILS CLOSED (`relay-entry.js`): unknown value or missing credentials →
  503 on every op; `memory` refused on Vercel (platform env, not Host).
- **No lost submissions (A2):** poll redelivers every unacknowledged
  submission until ack or expiry (the old delivered-marking lost
  anything not stored after the first poll — reproduced by test first);
  ack is scoped to the caller's pairing and only covers decrypted AND
  stored ids; the desktop adds an id to its processed set only AFTER
  storing (extraction: `apps/desktop/src/lib/relay-poll.ts` with unit
  tests), failed decrypts are shown once and skipped, overlapping polls
  are refused, storing is idempotent (gradedAt comes from the scan).
- **Access control (A5):** `pair-start` requires the owner-issued
  enrolment code (constant-time; server deployments without one fail
  closed with 503 `enrolment-unconfigured`); rate limits pair-start 10 /
  pair-claim 20 / submit 120 per 10 min (atomic INCR + EXPIRE NX in
  Upstash, in-process limiter locally); bodies > 2 MB → 413; internal
  errors return `{error:"internal"}` only. Desktop gained the enrolment
  code field + actionable error wording (D-46).
- **Release workflow (A6):** tag/name/version derived from the pushed
  tag; build fails when the tag disagrees with `tauri.conf.json`;
  `-rc`/pre-release tags publish as GitHub pre-releases; manual
  workflow_dispatch runs are refused.
- **Consent wording (owner's exact strings, EN + MSA) + glossary:** the
  send-consent card now states the three steps, the relay host, the
  encryption and the delete-on-receipt/24 h promise in the owner's
  wording; «خادم الترحيل» replaces «الوسيط» and «المسح الضوئي» is used
  for scanning everywhere (incl. the PR #15 website strings); GLOSSARY +
  i18n-AR-REVIEW §7 updated — all new strings are marked PENDING OWNER
  APPROVAL. `docs/STUDENT-CONSENT.md` adds the bilingual student
  notice/consent form (DRAFT for SQU data-protection review);
  PRIVACY.md §12 matches the implementation; VALIDATION-v0.3.0.md is the
  owner's physical checklist with blank result columns.

## Done (seventh owner session, 2026-12-24 — v0.3 release round)

- **README rewritten for v0.3** and the student PWA's public copy refreshed
  (Teacher Mode home card, accurate privacy footer/about, bilingual
  metadata) — PR #15, stacked on the v0.3 stack #11–#14.
- **One-time send-consent messaging (owner request):** the phone shows a
  brief plain-language consent card before anything is transmitted (three
  steps, encryption, deletion on receipt, benefit framing); acceptance is
  remembered per relay host and sending then runs automatically until the
  queue empties; scans made before agreeing stay on the phone only, and
  the flusher refuses to send until consent matches the current relay
  host. The desktop Teacher Mode panel gained a plain-language how-to
  (pair once / send encrypted / deleted on receipt / your relay your
  rules — including the storage-unconfigured refusal, default no-data-
  leaves-your-devices, and old-printed-sheets-stay-readable) and turns the
  relay's 503 `storage-unconfigured` error into actionable wording.
  Covered by the extended Teacher Mode e2e (consent shown → gated →
  accepted → flushed); PRIVACY.md §12 documents the behaviour.

## Done (sixth owner session, 2026-12-22 — v0.1.0 quality round)

Teacher-directed improvements, all implemented and regression-tested:

- **IELTS-style sheet redesign (layout v5)** — compact personal-details
  zone after real IELTS answer-sheet practice: Student ID and Section digit
  grids on the left, name and college write-in boxes stacked on the right,
  the template QR beside them, a 0.5 mm rule separating personal details
  from the test items, tighter question rows (6.0 mm A4 / 5.8 mm Letter,
  5.0 mm digit grid), a centred auto-shrinking title and Part 1 / Part 2
  headings. Written-answer boxes are placed directly below the question
  block (dynamic Y) so the page is used economically; 40 MCQ + 4 written
  answers still fit one page on A4 and Letter. Question columns: 1-10 in
  one column, 11-40 in two balanced columns. Golden fixtures regenerated.
- **Written answers optional** — default spec is now 0 written answers
  (pure MCQ sheet); the desktop UI labels the field "Written answers
  (optional, 0 to 4)" with helper text.
- **PWA portrait redesign** — mobile-first single-column shell: sticky
  top bar with language switch, fixed bottom tab bar with SVG icons,
  larger touch targets, scrollable tables, safe-area padding.
- **Bilingual PWA (EN / AR)** — full Arabic dictionary with right-to-left
  layout (document dir + RTL-aware CSS), persisted language choice,
  switch in the top bar and in Settings. No webfont CDN (offline rule).
- **No em dashes in user-facing text** — printed sheet, PDF titles, both
  apps' UI; clear professional wording throughout.
- **Release v0.1.0** — all app versions set to 0.1.0; release-desktop
  workflow retargeted to the `desktop-v0.1.0` tag with updated notes.

---

## Done (fifth owner session, 2026-12-21 — desktop quality round)

Teacher-reported desktop issues, all fixed and regression-tested:

- **"Unknown font format" on sheet generation** — `loadFonts` resolved the
  vendored TTFs relative to the module URL, which pointed outside the Vite
  root, so the fetch returned `index.html` and fontkit rejected it. Fonts
  now ship in `apps/desktop/public/fonts/` (bundled verbatim, BASE_URL-aware)
  and every response is validated against the sfnt magic with an actionable
  reinstall error instead of the cryptic fontkit message.
- **Title** — the app is now "iOMR: The Smart OMR Assessment Suite for
  Teachers and Students" (window title, HTML title, hero header); the PWA
  was aligned ("iOMR Student — The Smart OMR Assessment Suite").
- **Test sections (D-32)** — the teacher can split an exam into named parts
  (Reading / Listening / Vocabulary…, ≤ 6). Ranges derive from the running
  sum (no overlaps by construction); each part may override A–D / A–E. The
  layout inserts a shaded header band above each part: column top starts
  shift 5 mm below the digit grid, mid-column starts centre a band in the
  ink-free zone between bubble windows (sectioned specs use a −0.5 mm
  question pitch so shifts fit). Section-less layouts are byte-identical
  (golden regression tests pin the canonical manifests). Over-limit plans
  (sum > 40 or bands that cannot fit) surface as professional banners and
  block export. Answer key groups questions under part headers with
  per-part progress chips. Scan-path round trip proven on sectioned sheets.
- **App icon** — new glassmorphism iOMR artwork extracted from the owner's
  design (trimmed, background removed), regenerating the full Tauri icon
  set (ico/icns/pngs incl. Square*Logo/StoreLogo) and the PWA icons.
- **UI redesign** — gradient hero header with the suite brand, step badges,
  status banners (ok/warn/error), redesigned key table with pill options,
  sections editor, focused inputs, hover states; browser-mode parity.
- **Other fixes** — unlock fallback link now uses the teacher-configurable
  Student app URL (default https://iomr.vercel.app) joined correctly
  (`…/#k=…`); mixed-count result imports no longer shift the Score/Max
  columns (rows pad to the widest result); friendlier export/layout errors.

Test totals: 82 (schema 58, render 14, desktop 5, pwa 5) — all green.

## Done (fourth owner session, 2026-12-21 — Phase 1 build)

Owner approved the app build and made the following decisions for this
session: Tauri 2 for the desktop shell, pdf-lib for print PDFs (D-31),
full handwriting OCR with self-hosted model, configurable sheets, branch +
PR delivery, self-hosted model on Vercel. Delivered on a feature branch:

- **packages/omr-schema** — computeLayout over integer micrometres with
  the fixture-v3 linter extended to ALL ink (incl. text blocks); RFC 8785
  canonical hash; 24 B template QR + 36 B Unlock QR payloads; pure grader
  (0.7 r disc, illumination-normalised; blank/1 → AUTO_CONFIRMED,
  ≥ 2 → REVIEW for questions; D-21 rule for digit grids); literal grading
  with UK/US variant expansion (key side only); AES-256-GCM bundles with
  AAD binding + Ed25519 signatures (@noble/curves); RFC 4180 CSV with
  formula-injection sanitisation; homography (exact + least-squares).
  46 tests incl. fast-check property tests.
- **packages/omr-render** — deterministic vector PDFs via pdf-lib (fixed
  timestamps, vendored Liberation fonts, byte-identical across runs);
  ArUco matrices from the js-aruco2 dictionary data (S-9 single source);
  QR matrices (24 B → v2, 36 B → v3); Unlock QR page; pure-JS rasterizer
  + camera warp. 12 tests: render → detect → homography → grade round
  trips under illumination/noise/rotation.
- **apps/pwa** — offline-first student app: scan worker (S-8 search copy,
  S-11 phantom filter + area guard, homography rectification, px/mm
  gates), D-21 digit grids, TrOCR q8 handwriting OCR in a worker with
  self-hosted model + ORT wasm (zero third-party calls), policy §5 blank
  gate, review-first UI (D-26), unlock flow (.omrkey import + Unlock QR
  scan via self-hosted zxing wasm + #k= deep link), IndexedDB archive,
  JSON/CSV export (D-28), clear-all-data, strict CSP, vercel.json.
  5 pipeline tests on synthetic camera scenes.
- **apps/desktop** — teacher app: Tauri 2 shell (dialog + scoped fs,
  CSP) + React UI: assessment editor (1-40 MCQ, A-D/E, 0-4 written),
  answer-key grid, one-click export of sheet PDF + .omrkey + Unlock QR
  page, teacher Ed25519 keypair, results import → class CSV. Browser
  mode works without Rust. 4 export round-trip tests.
- **CI** — new `apps` job: frozen-lockfile install, typecheck, all
  workspace tests, production builds of both apps, artifact smoke.
- **Docs** — PHASE1-GAP-ANALYSIS (the missing-parts list and mapping),
  BUILD-DESKTOP, VERCEL-DEPLOY; README/STATUS/DECISIONS updated.

Known v1 boundaries (tracked): OS-keychain for the teacher private key,
veraPDF PDF/UA gate (pdf-lib is not tagged PDF/UA-1 — see D-31),
Stage B physical rounds unchanged (3-phone capture, print ROC, writers).

---

(2026-12-20 record below)

## Done (third owner session, 2026-12-20 — audit response)

An independent audit of all 59 tracked files confirmed fatal defects in
three headline results plus strategic risks. Response, all landed and
re-measured:

- **Capture page unbroken (C-01):** stray `});` removed; detector cached;
  honest report fields (search SHORT edge); `build-page.js` now runs a
  `vm.Script` syntax check on every inline script — the failure class is
  caught by the build. Validated end-to-end again on the simulated photo.
- **Recognizer scoring fixed (C-02):** proper teacher forcing ([BOS, …ids] →
  […ids, EOS], pad id 1, max-shifted logsumexp); metrics redefined
  (auto-accept false discovery, false-auto-incorrect rate); zone gate
  `dLitKey ≥ 1`; broken synthetic pairs fixed + assertion. Honest numbers:
  silent autocorrection 24.4/14.1/5.1 % at margins 0.5/1/2; ~40 % of
  auto-accepts wrong → **review-first default (D-26)**; bar 1 re-opened.
- **Downloader reproducible (C-05):** pinned HF commit SHA, tokenizer.json +
  generation_config.json included, SHA-256 manifest written and verified at
  harness start. Clean-machine run now works end to end.
- **Marker math fixed (C-04):** `analyze.py` edge pairing corrected;
  same-data before/after on a fresh 960-scene run: 2.639 % → 0.018 %
  (non-perspective median 0.015 %); `detect.js` fails loudly on detector
  crashes; `export_dicts.js` regenerates the js dictionary export from a
  clean checkout.
- **S-9 record corrected (H-03):** own reproduction shows cv2 ↔ js-aruco2
  bit matrices match 1:1 for ids 0-3 in both dictionaries, bit 1 = white in
  both (`s9_check.py`); real hazard = cross-dictionary false ids, mitigated
  by expected-ids + expected-corners + QR `dictionaryCode`.
- **Sheet rebuilt as fixture v3 (C-03/H-01/H-02/C-06):** A-D option labels;
  41-42 explained with the word-limit convention; ID/Section labels clear
  of the name box; ≥ 6 mm printer margins; vector markers + vector QR;
  **24-byte binary QR payload → QR v2** (1.0 mm pitch; the old 1,200 B
  budget was QR v29 and undecodable at gates); A4 **and** US Letter
  parameterised layouts; build-time layout linter (it caught a real
  collision during development). Round trip: 260/260 bubbles ≤ 0.089 mm on
  both papers; QR 625/625 module-exact; realistic-fill simulation replaces
  the tautological solid-disc separation.
- **PDF/UA-1 (H-07):** all three Typst generators compile with
  `pdf_standards=["ua-1"]` (document title/author/lang + descriptive alt;
  measured: `alt: none` does not satisfy UA-1 on typst-py 0.15.2). veraPDF
  in CI at Phase 1.
- **Consent form (H-06):** keepNext headings, retention period, withdrawal
  channel, explicit model-training opt-in clause, D-22 footer pair,
  canonical output to `docs/templates/` (CLI-overridable path); DOCX/PDF
  regenerated together; postcheck clean.
- **Strategy (C-07) and licensing (C-08):** README/STANDARDS repositioned —
  general offline paper-assessment generator, IELTS-style as one template,
  with the official paper-IELTS sunset quote; TrOCR/IAM provenance recorded
  in LICENSES.md with the non-commercial boundary (D-30).
- **Portability & hygiene (H-05/H-08):** `collect.py` path-free + workload
  corrected (260 bubbles/2 boxes vs product 20-box target); package.json →
  MIT + private + real test scripts + exact pins; `eval/requirements-lock.txt`
  (actual installed versions); Liberation fonts vendored in `assets/fonts/`;
  stale long-edge comments/keys renamed; S-3 annotated; README `tools/`
  removed; `download/README.md` explains the delivery folder; PRIVACY
  numbering fixed + EXIF + secrets-history notes; ISO/IEC 18004:2024
  citation; CI workflow added (below).
- **Specs committed (H-08.1):** `docs/LAYOUT-CONTRACT.md` and
  `docs/HANDWRITING-POLICY.md` are now normative files in the repo;
  D1-D19 provenance summarised in DECISIONS.md.

## Done (second owner session, 2026-12-20)

- Standards alignment doc (`docs/STANDARDS.md`), iOMR rename (D-20),
  student header block decided + implemented (D-21), attribution footer
  (D-22), repository published (github.com/waleedmandour/iOMR, MIT).

## Done (first session, 2026-12-20)

- Dependency verification (Rule 1) with raw registry payloads; TrOCR-small
  q8 cached offline (63.61 MB + 4.5 MB tokenizer); spikes 0.1-0.5 built and
  measured (recogniser harness + zones, 960-scene marker sweep, capture
  kit, layout round trip, size/speed consolidation); STOP GATE 1 reached
  pending owner review.

## Done (third session, follow-through — Stage A closure)

- **gitleaks over the full git history**: 22 commits scanned, **no leaks
  found** (report clean; scan repeatable locally and via the CI step).
- **Playwright e2e** (`scripts/e2e-capture.mjs` + `scripts/make_sim_photo.py`):
  the built capture page is loaded in real Chromium, a 300-dpi simulated
  calibration photo goes through `#photoInput`, and the test asserts zero
  pageerrors, 4/4 markers and both px/mm gates green — PASS. It found and
  fixed three more stale `ielts-omr` strings the Node validator could never
  see. Wired into CI (chromium install + run).
- **Camera simulator v2** (`eval/spikes/0.2-markers/camera_sim.py`):
  synthetic desk scenes (wood/fabric/plain), page at 68-88 % of frame,
  in-plane rotation ±8°, perspective shear, lighting gradient, specular
  blobs, defocus, sensor noise, JPEG 35-65, short-edge 1200 search copy;
  truth centres warped with the page homography. Detection runs via the
  same `detect.js` code path; `analyze_camera_sim.py` reports rates and
  corner errors (see SPIKE-REPORT §0.2).
- **EXIF hygiene** (`scripts/strip-exif.py`): GPS-tagged JPEG detected and
  stripped in tests; `--check` mode is the pre-share gate required by
  DATA-COLLECTION.md.
- **GitHub Actions CI GREEN** (run on `daf9ba5`, all 10 steps): syntax
  gate, Playwright e2e, layout lint, template freshness, model download +
  SHA-256 verify + harness smoke, A4+Letter round trips, S-9 cross-check,
  camera simulator v2, npm audit, gitleaks. Getting there surfaced and
  fixed four runner-only defects (invalid `node --prefix`; missing
  poppler → PyMuPDF fallback; sandbox-absolute paths → `__file__`-derived;
  missing synth-data in the smoke step).
- **Reviewer pass fixes**: invalid `node --prefix` in ci.yml; label ink
  moved into the manifest as `labelBoxes` (single source for renderer +
  linter) with a new lint rule that caught a real A4 header/window graze;
  `qh()` hardcode removed; detect.js parameterised for alternate scene
  sets; repo-local commit identity set (GitHub noreply).

## Next (Stage A remainder → Stage B)

1. Owner (GitHub UI, 2 clicks): enable branch protection on `main` —
   require the `test` check to pass; the check name appears after the first
   CI run (setting it before the first run risks a stuck pending state).
   veraPDF validation joins CI at Phase 1 (Java tool, not sandbox-installable).
2. Realistic camera simulator upgrade for the marker corpus (desk
   backgrounds, true projection, lens distortion) before citing harsh-matrix
   rates.
3. **Owner physical rounds (Stage B):** 3-phone capture protocol with the
   FIXED page; print + photocopy bubble ROC with real pens (fills, double
   marks, cross-outs); ≥ 15-writer handwriting collection with the revised
   non-priming collection sheet and consent form; EXIF stripping on any
   shared samples.
4. Phase 1 build: `packages/omr-schema` (computeLayout in TypeScript,
   RFC 8785 canonical hash + integer micrometres + cross-language vectors,
   pure grader with property tests, CSV-injection-safe exports, AES-GCM +
   Ed25519 per D-27), desktop Tauri app, PWA with review-first UX.
