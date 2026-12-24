# iOMR

[![CI](https://github.com/waleedmandour/iOMR/actions/workflows/ci.yml/badge.svg)](https://github.com/waleedmandour/iOMR/actions/workflows/ci.yml)

**Status: Phase 1 apps are in review — the teacher desktop app and the
student PWA described below now exist in `apps/` on a shared TypeScript
core (`packages/omr-schema` + `packages/omr-render`). Phase 0 (measurement
spikes) and the 2026-12-20 external audit are closed; CI is green and
`main` is a protected branch (the `test` check is required for merges).**

An open-source, privacy-first **offline paper-assessment and practice
generator**: teachers print machine-readable OMR sheets, students fill
them on paper in HB pencil, and marking runs entirely on-device.

- **Track 1 — teacher desktop app** (Windows/macOS/Linux): pick a sheet
  template, enter question groups + answer key, export a print-ready
  A4 (or US Letter) PDF, an encrypted answer-key bundle, an Unlock QR
  page **and a Scan QR page** — one phone-camera scan that opens the
  marking app fully unlocked, so non-technical teachers and students
  themselves can scan their answer sheets. Long exams can be split into
  named **test sections** (Reading, Listening, Vocabulary…) — each part
  prints a header band on the sheet and the design enforces its limits
  (≤ 40 MCQ, ≤ 6 parts) with a clear warning when a plan would not fit.
  **Two-up sheets** (v0.3): print two complete half-page answer sheets on
  one page (≤ 20 questions, marker ids 0-3 top / 4-7 bottom, dashed cut
  line) — an uncut page scans as two sheets, a cut half scans on its own;
  layout v7 keeps full-page (v6) sheets verifiable. A **release-grades setting** decides who sees marks: *auto* shows each
  student their score the moment they confirm the review screen; *off*
  keeps marks teacher-only — the phone shows no verdicts ("matches key"
  included) and its exports carry readings only, which the desktop
  re-grades with its archived answer key. Either way **every student detail
  is saved to the desktop app**, where a results **dashboard** (per-assessment
  statistics, score-distribution chart, question difficulty, per-student
  table) lets the teacher review performance and download Excel-safe CSV
  files. After generating the test and answer files the layout expands
  horizontally to make room for the results view.
- **Track 2 — student phone PWA** (static, offline-first): photograph the
  sheet after the test; bubbles and shaded digit grids are read on-device
  by the bubble grader, handwritten short answers are read literally by an
  on-device recogniser and confirmed in a review-first UI before marks are
  recorded. With `releaseGrades: auto` the score screen appears right
  after confirming; with the teacher-release setting no verdict or score
  appears on the phone and the exports carry readings only — the teacher's
  desktop re-grades them with its own archived key.
- **Teacher Mode (v0.3) — scan a whole class with one phone.** The desktop
  shows a one-time pairing QR (signed, expires in 2 minutes, carries the
  public sheet layout — never the answer key); the phone claims it,
  protects itself with a passkey or 6-digit PIN, then batch-scans a stack
  of sheets — auto-capture when sharp and steady, beep + vibration,
  running count and duplicate suppression, offline queue that sends later.
  Submissions are ENCRYPTED to the teacher's desktop key; a small relay
  (serverless functions deployed with the PWA) stores ciphertext only and
  deletes it on receipt or after 24 h. The desktop decrypts, grades with
  its archived key, flags uncertain IDs and marks, lists/revokes paired
  devices, imports an optional class list (Student ID, name CSV) and keeps
  results in a local database with the written-answer crops. Teacher and
  student scans for the same Student ID are both kept, teacher scan
  primary. See docs/PRIVACY.md §12 and docs/DECISIONS.md (D-42, D-43).

### Why "general paper assessments", with IELTS-style as one template

IELTS officially announced on 5 March 2026 that *"from mid-2026, we will no
longer offer IELTS as a paper-based test"* — Listening and Reading move to
computer delivery (market-by-market), with only a "Writing on Paper"
handwriting option in selected markets
([ielts.org](https://ielts.org/news-and-insights/updates-to-ielts-test-delivery)).
Practising paper bubble-transfer for Listening/Reading therefore shrinks as
a premise. iOMR's engine — A–D bubble grids, shaded digit identifiers,
handwritten short-answer boxes — is a general classroom OMR tool: quizzes,
mock exams, exit tickets, any paper assessment. **IELTS-style spelling and
short-answer practice remains one template** (spelling still counts when
typing into computer-delivered exams), and future typed-answer practice
mode covers computer-delivered familiarity.

Every sheet carries the student header block in the official convention:
name and college **hand-written** (never machine-read), Student ID
(7 digits) and Section (3 digits) **written and shaded digit-by-digit in
0–9 grids** — see [docs/STANDARDS.md](docs/STANDARDS.md) and
[docs/LAYOUT-CONTRACT.md](docs/LAYOUT-CONTRACT.md).

Handwritten answers are read **without spell correction** and every
uncertain reading goes to human review — the tool is review-first by
policy ([docs/HANDWRITING-POLICY.md](docs/HANDWRITING-POLICY.md)). In
student mode no server, no telemetry, no image or text ever leaves the
device; photos shared for debugging must pass an EXIF/GPS strip check
first. **Teacher Mode** (opt-in, above) is the single controlled
exception: encrypted readings travel to the teacher's own desktop via a
ciphertext-only relay, with no answer key and no scores on the phone.

> **Heads-up for the next release (layout v6):** the sheet now says
> "Use an HB pencil only … To change an answer, erase it completely" and
> the grader sends *faint or partly erased* pencil marks to review instead
> of silently counting them as blanks. Because the sheet geometry changed,
> **reprint any sheets made with an older version** — the scanner checks
> the layout hash and will not mix layouts.

## Verified results (Phase 0 gates, measured — see [SPIKE-REPORT](docs/SPIKE-REPORT.md))

| Gate | Result |
| --- | --- |
| Corner-marker detection (product detector, camera simulator v2: desk backgrounds, rotation, shear, lighting, specular, JPEG) | **90/90 scenes (100 %)** all-4 found; corner error ≤ 0.29 mm |
| Sheet round trip (A4 + US Letter): bubble centres via the production px/mm pipeline | max error **0.07–0.09 mm** across 260 bubbles; QR geometry 625/625 modules byte-exact |
| Deterministic print files | SHA-256 identical across recompiles, both papers (fixed timestamps) |
| Offline speech/recogniser model | loads and runs fully offline; SHA-256-pinned download, tokenizer verified in CI |
| Supply chain | npm + pip installs from lockfiles; `npm audit` reported in CI; gitleaks: **0 findings** over full git history |
| Browser gate | capture page exercised in real Chromium (Playwright): zero pageerrors, 4/4 markers, both px/mm gates green |

## Repository layout (Phase 1)

```
packages/omr-schema/   shared core: micrometre layout + linter, RFC 8785
                       canonical hash, pure grader, AES-GCM+Ed25519 answer-key
                       bundles, Unlock/Template QR payloads, CSV hygiene
packages/omr-render/   vector print renderer (deterministic PDFs), ArUco bit
                       matrices, QR matrices, pure-JS test rasterizer
apps/desktop/          teacher app — Tauri 2 shell + React UI: assessments,
                       answer keys, sheet PDF + Scan QR + Unlock QR + .omrkey
                       exports, persistent results dashboard (stats, charts,
                       CSV) (docs/BUILD-DESKTOP.md)
apps/pwa/              student app — offline-first Vite PWA: scan-link or
                       bundle+unlock onboarding → scan → markers → homography
                       → bubbles/digit grids → TrOCR handwriting →
                       review-first confirm → score screen (auto release) or
                       withheld marks → JSON/CSV; includes Teacher Mode
                       (pairing, batch scan, offline outbox) and the relay
                       API (api/ — ciphertext-only serverless functions,
                       docs/VERCEL-DEPLOY.md)
docs/                  decision log, status, licences, standards, layout
                       contract, handwriting policy, spike report, gap
                       analysis, build/deploy guides, privacy
eval/                  measurement spikes (0.1-0.5), research payloads
assets/fonts/          vendored OFL fonts (deterministic PDF bytes)
scripts/               template + consent generators, EXIF gate, CI helpers, e2e
.github/               CI workflow: spike gates + workspace build/tests/app
                       builds (Phase 1 job)
```

## Getting started

Teacher app (desktop):

```bash
pnpm install
pnpm tauri dev        # native window (needs Rust; docs/BUILD-DESKTOP.md)
pnpm dev:desktop      # or browser mode, no Rust needed
```

Student PWA (Vercel):

```bash
pnpm dev:pwa          # local dev server; deploy per docs/VERCEL-DEPLOY.md
```

Print-ready spike templates are still generated deterministically:

```bash
python3 scripts/build_all_templates.py   # writes docs/templates/ + reports freshness
```

To reproduce the full CI gate locally (Python toolchain in
`eval/requirements-lock.txt`, npm lockfiles per spike directory):

```bash
python3 scripts/check_inline_js.py
python3 scripts/lint_layout.py
python3 eval/spikes/0.2-markers/camera_sim.py && \
  node eval/spikes/0.2-markers/detect.js eval/spikes/0.2-markers/out/camera-sim/scenes.json \
       eval/spikes/0.2-markers/out/camera-sim/results.json && \
  python3 eval/spikes/0.2-markers/analyze_camera_sim.py
node scripts/e2e-capture.mjs             # real-Chromium capture-page test
```

Changes to `main` go through CI: the protected branch requires the `test`
check to pass before a merge lands.

## Key documents

- [docs/iOMR-Teacher-Guide.pdf](docs/iOMR-Teacher-Guide.pdf) — two-page quick
  guide for teachers (create, print, scan, mark), also attached to the
  [desktop-v0.1.0 release](https://github.com/waleedmandour/iOMR/releases/tag/desktop-v0.1.0)
- [docs/iOMR-Teacher-Guide-v0.3.pdf](docs/iOMR-Teacher-Guide-v0.3.pdf) — one-page
  v0.3 guide: two-up sheets, Teacher Mode, marks-release and key protection
- [docs/V0.3-REPORT.md](docs/V0.3-REPORT.md) — v0.3 report: what was tested
  vs what still needs real phones and printed sheets
- [docs/DECISIONS.md](docs/DECISIONS.md) — verified dependency versions/licences, decisions
- [docs/STATUS.md](docs/STATUS.md) — done / in progress / blocked / next
- [docs/SPIKE-REPORT.md](docs/SPIKE-REPORT.md) — Phase 0 numbers vs pass bars (audit-corrected)
- [docs/STANDARDS.md](docs/STANDARDS.md) — standards alignment (paper, OMR, QR, PDF/UA, WCAG 2.2, crypto)
- [docs/LAYOUT-CONTRACT.md](docs/LAYOUT-CONTRACT.md) — normative sheet geometry + linter rules
- [docs/HANDWRITING-POLICY.md](docs/HANDWRITING-POLICY.md) — literal reading, zones, review-first
- [docs/DATA-COLLECTION.md](docs/DATA-COLLECTION.md) — handwriting collection protocol + consent + EXIF gate
- [docs/LICENSES.md](docs/LICENSES.md) — licence audit incl. TrOCR/IAM provenance
- [docs/PRIVACY.md](docs/PRIVACY.md) — privacy commitments

## Authorship and AI assistance

**Creator:** Dr. Waleed Mandour — [affiliation to be added], 2026.

This project was created by **Dr. Waleed Mandour** with the grateful
assistance of **ZCode**, an AI coding agent powered by GLM (z.ai). The agent
implemented the specifications, code, tests and documentation under the
creator's direction; all design decisions and the resulting code were reviewed
and approved by the creator, who is responsible for the content of this
repository. Grateful acknowledgement is also due to **Kimi** (Moonshot AI),
whose insights on the tool's workflow and architecture contributed to the
design of the suite; those insights were reviewed, tested and integrated at
the creator's discretion, and the creator remains responsible for all final
decisions.

> **Disclaimer.** This tool is not affiliated with, or endorsed by, IELTS,
> the British Council, IDP or Cambridge. It does not use official IELTS
> branding or reproduce real test content. Band scores shown by the app are
> estimates from editable JSON tables.

## Licence

MIT (see [LICENSES.md](docs/LICENSES.md) for the dependency audit and the
base-model provenance note).

---

*Built with love for teachers and students worldwide*
