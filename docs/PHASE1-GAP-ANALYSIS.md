# PHASE 1 — GAP ANALYSIS AND WHAT THIS PR ADDS

Owner request (2026-12-21): read the repository, identify the missing parts
needed "to complete well and successfully", then build the teacher desktop
app and the student PWA against the existing Vercel deployment.

## 1. What the repository had (Phase 0 complete, apps absent)

The repo is a **measurement-spike repository**, honestly labelled as such
(README: "`packages/` and `apps/` are intentionally absent until the owner
approves Phase 0 (STOP GATE 1)"; STATUS "Next" item 4 names the Phase 1
build). Everything that makes the product real was missing:

| # | Missing part | Why it blocks completion |
| --- | --- | --- |
| G-01 | `packages/omr-schema` — shared TypeScript core (computeLayout, canonical hash, grader, crypto) | The layout contract exists only as a Python fixture; renderer and scanner cannot share one geometry yet (D3) |
| G-02 | Teacher desktop app (Track 1) | No way to create assessments, print sheets, or issue encrypted answer keys |
| G-03 | Student PWA (Track 2) | The capture page is a spike; no scan → grade → review → record product flow |
| G-04 | Answer-key bundle + Unlock QR (D-8/D-27) | The crypto design (AES-GCM + AAD + Ed25519) existed only as prose in DECISIONS.md |
| G-05 | Review-first marking UI (D-26) | The policy exists; no product surface implements it |
| G-06 | Handwriting recognition in the PWA (TrOCR, D-9/D-10/D-30) | Spike harness only; no self-hosted model path, no worker, no blank gate |
| G-07 | CSV/JSON export hygiene (D-28) | No exporter at all |
| G-08 | Deterministic print renderer | Fixture renders via typst-py; no product renderer |
| G-09 | CI coverage for app code | CI covered spikes only |
| G-10 | Deployment configuration (Vercel for the PWA, packaging docs for desktop) | Owner has a Vercel deployment but the repo contains no deployable app |
| G-11 | PWA offline plumbing (service worker, model caching, strict CSP, "clear all data") | Required by the privacy commitments in docs/PRIVACY.md |

## 2. What this PR adds (mapping G-01…G-11)

### packages/omr-schema (G-01, G-04, G-07)
- `computeLayout(spec)` — the LAYOUT-CONTRACT geometry as TypeScript over
  **integer micrometres** (audit H-01.5: no cross-language float drift), with
  the v3 fixture as the default 40-question preset plus configurable MCQ
  count (1–40), options (A–D/A–E) and written answers (0–4).
- `checkLayout()` — the fixture linter extended to **all** ink, including
  the text blocks the fixture did not check (title, instructions, footers).
- RFC 8785 canonical JSON + SHA-256 `layoutHash`; 24-byte template QR and
  36-byte Unlock QR payloads (D-7 revised, D-27 ≤ 50 B).
- Pure grader: illumination-normalised fill measurement (0.7 r disc), the
  question rule (blank/one mark → AUTO_CONFIRMED, ≥ 2 → REVIEW), the D-21
  digit-grid rule, literal handwriting comparison (UK/US variants expand
  the key side only; numbers byte-exact; trailing-period rule).
- AES-256-GCM bundles with AAD binding {version, templateId, layoutHash} +
  Ed25519 detached signatures (`@noble/curves` — audited, universal;
  WebCrypto Ed25519 is not yet universal in browsers, D-27 fallback note).
- RFC 4180 CSV with formula-injection sanitisation (D-28) + property tests.
- Homography (exact 4-point + least-squares) with a dependency-free linear
  solver — the capture page's "Phase 1 replaces this with a homography
  set-match" limitation is implemented here.
- 46 tests incl. fast-check property tests (bubble-order invariance,
  illumination invariance, canonicalisation order invariance, CSV safety).

### packages/omr-render (G-08)
- Vector print renderer (pdf-lib): manifest → deterministic PDF bytes
  (fixed timestamps S-12, vendored Liberation fonts, byte-identical across
  runs — tested). The owner decision for Phase 1 is pdf-lib (D-31); the
  Typst/Rust path can later consume the identical manifest.
- ArUco bit matrices from the SAME js-aruco2 dictionary data the browser
  detector uses (S-9 single source); QR matrices (24 B → v2, 36 B → 29
  modules); Unlock QR page PDF.
- Pure-JS rasterizer + camera warp — used by the round-trip tests and the
  e2e fixtures: render → detect → homography → grade under illumination
  gradient + noise + 6° rotation recovers every synthetic fill.

### apps/pwa — student PWA (G-03, G-05, G-06, G-10, G-11)
- Vite + React + vite-plugin-pwa, offline-first, strict CSP (meta +
  Vercel headers), `connect-src 'self'` — zero third-party calls ever.
- Scan worker (off main thread): search copy short-edge 1200 (S-8/S-14),
  largest-quad-per-id phantom filter (S-11) + area-consistency guard,
  homography rectification, px/mm gates (≥ 8 bubbles, ≥ 11.8 handwriting),
  illumination-normalised bubble grading, D-21 digit grids.
- Handwriting: rectified crops, policy §5 blank gate (inner ROI excluding
  1 mm bands), TrOCR-small q8 via transformers.js in an OCR worker,
  **self-hosted** model + ORT wasm (no HF CDN at runtime), one-time
  download with progress UI (D-9), review-first literals (no auto-accept,
  D-26/D-10).
- Unlock flow: import `.omrkey` → scan the Unlock QR (zxing-wasm,
  self-hosted wasm) or open the `#k=` deep link (D-27: fragment, never
  query) → decrypt + verify → store on-device.
- Review-first UI: every reading shown before recording; digit grids with
  uncertain banner; handwritten literals editable; zone chips.
- Results: on-device IndexedDB archive, JSON per result, class CSV for the
  teacher (injection-safe), "Clear all local data" (IndexedDB + caches +
  storage).
- `vercel.json` for the owner's existing Vercel project (Vite framework,
  immutable caching for `/models/` and `/ort/`, SPA rewrite, SW allowed).
- 5 Node tests driving the real worker pipeline on synthetic camera scenes.

### apps/desktop — teacher desktop app (G-02, G-04, G-05, G-07)
- Tauri 2 shell (Rust `src-tauri/` with dialog + fs plugins, CSP, scoped
  capabilities) around a React teacher UI that shares the same TS core.
- Assessment editor: title, template ID, paper, MCQ count/options, written
  answers; click-to-fill answer key grid; UK/US variant note.
- Export: print-ready sheet PDF (A4/Letter) + encrypted `.omrkey` bundle +
  Unlock QR page — all three from one action; teacher Ed25519 keypair
  generated and stored locally; unlock deep link offered as fallback.
- Results importer: student result JSONs → class table → Excel-safe CSV.
- Browser mode works without Tauri (downloads); `pnpm tauri dev/build`
  produces the native app (see docs/BUILD-DESKTOP.md).
- 4 tests: export → unlock-QR key → decrypt → payload integrity; layout
  hash binding; incomplete-key rejection.

### CI + docs (G-09, G-10)
- New `apps` CI job: frozen-lockfile install, typecheck all workspaces,
  all unit/property tests, production builds of both apps, artifact smoke
  (app shell, SW, self-hosted model files present).
- `docs/BUILD-DESKTOP.md` (Tauri prerequisites), `docs/VERCEL-DEPLOY.md`
  (root-directory + headers for the existing deployment), this document.
- STATUS/DECISIONS/README updated with the Phase 1 record.

## 3. Deliberately NOT done in this PR (honest scope)

- **Typst-in-Rust PDF path** — the owner chose pdf-lib (D-31); the .typ
  migration remains possible because geometry is a shared manifest.
- **OS keychain storage** of the teacher private key (D-27 end state) — v1
  stores the keypair in webview-local storage; keychain integration is a
  Tauri follow-up.
- **Real-device validation** — Stage B (3-phone capture, print ROC, ≥ 15
  writers) is unchanged and still owner-led; synthetic-scene tests prove
  the pipeline, not physical prints.
- **Auto-accept** stays disabled by policy (D-26) — the UI is review-first
  by design, not by omission.
- **veraPDF PDF/UA gate** — pdf-lib output is not tagged PDF/UA-1; the
  accessibility claim for print PDFs reverts to "tagged PDF target" until
  the Typst path returns (tracked in D-31).
- **Mobile-native shells** (Capacitor/App Store wrappers) — out of scope;
  the PWA installs from the browser.

## 4. Definition of "complete and successful" after this PR

1. Teacher: create → export → print → hand out (desktop app).
2. Student: unlock once (bundle + QR) → scan → review → record → hand back
   JSON to the teacher (PWA, fully offline, on-device).
3. Teacher: import JSONs → class CSV (desktop app).
4. CI proves all of the above on every PR; the privacy posture (no server,
   no telemetry, EXIF-safe sharing) is preserved end to end.
5. Stage B physical rounds remain the gate between "works in simulation"
   and "trusted on real paper" — they need the owner's phones and writers.
