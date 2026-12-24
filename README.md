# iOMR

[![CI](https://github.com/waleedmandour/iOMR/actions/workflows/ci.yml/badge.svg)](https://github.com/waleedmandour/iOMR/actions/workflows/ci.yml)

**Status (v0.3):** the v0.3 scope — marks withholding, **Teacher Mode**,
**two-up sheets**, the **formal-Modern-Standard-Arabic rewrite**, the
**one-time send-consent** and the **relay production hardening** — is
implemented and delivered as SEVEN stacked pull requests on protected
branches (#11 `phase0-off-mode-privacy` → #12 `phase1-teacher-mode` →
#13 `phase2-two-up` → #14 `phase3-arabic` → #15 `docs-readme-website` →
#16 `release-v0.3.0-rc.1` → #17 `relay-hardening-consent`), each with
typecheck, unit tests, production builds and real-Chromium e2e green.
The stack is published as the `desktop-v0.3.0-rc.1` **pre-release**
(installers + [user guide PDF](docs/iOMR-User-Guide-v0.3.pdf) on the
release page). **Nothing is merged by the agent**; merging the stack and
cutting the final `desktop-v0.3.0` tag require the owner's approval, and
Phase 3 additionally awaits the Arabic sign-off
([docs/i18n-AR-REVIEW.md](docs/i18n-AR-REVIEW.md)). Details of what was
tested vs what still needs real phones and printed sheets:
[docs/V0.3-REPORT.md](docs/V0.3-REPORT.md) and the owner checklist
[docs/VALIDATION-v0.3.0.md](docs/VALIDATION-v0.3.0.md). Earlier phases —
the Phase 0 measurement spikes, the 2026-12-20 external audit and the
v0.1.0 quality round — are closed, CI is green and `main` is protected
(the `test` check is required for merges).

An open-source, privacy-first **offline paper-assessment and practice
generator**: teachers print machine-readable OMR sheets, students fill
them on paper in HB pencil, and marking runs entirely on-device. Two apps
share one TypeScript core (`packages/omr-schema` + `packages/omr-render`):

---

## The suite at a glance

| | Teacher desktop app | Student phone PWA | Teacher Mode |
| --- | --- | --- | --- |
| Runs on | Windows / macOS / Linux (Tauri 2) | Any modern phone browser, offline-first | One phone + the desktop app |
| Holds the answer key | Yes — encrypted bundle + archived key for re-grading | Only the student's own unlocked key | **Never** on the phone |
| Grades | Where results are archived and exported | Student's own sheet, review-first | On the desktop, from encrypted readings |
| Network | None required | None required (relays only in Teacher Mode) | Optional relay, ciphertext-only |

### Track 1 — teacher desktop app

Pick a sheet template, enter question groups + answer key, and export a
print-ready A4 (or US Letter) PDF, an encrypted answer-key bundle, an
Unlock QR page **and a Scan QR page** — one phone-camera scan that opens
the marking app fully unlocked, so non-technical teachers and students
themselves can scan their answer sheets. Long exams can be split into
named **test sections** (Reading, Listening, Vocabulary…) — each part
prints a header band on the sheet and the design enforces its limits
(≤ 40 MCQ, ≤ 6 parts) with a clear warning when a plan would not fit.
**Two-up sheets** (v0.3): print two complete half-page answer sheets on
one page (≤ 20 questions, marker ids 0–3 top / 4–7 bottom, dashed cut
line) — an uncut page scans as two sheets, a cut half scans on its own;
layout v7 keeps full-page (v6) sheets verifiable.

A **release-grades setting** decides who sees marks: *auto* shows each
student their score the moment they confirm the review screen; *off*
keeps marks teacher-only — the phone shows no verdicts ("matches key"
included) and its exports carry readings only, which the desktop
re-grades with its archived answer key (D-41). Either way **every student
detail is saved to the desktop app**, where a results **dashboard**
(per-assessment statistics, score-distribution chart, question
difficulty, per-student table) lets the teacher review performance and
download Excel-safe CSV files. After generating the test and answer
files the layout expands horizontally to make room for the results view.

### Track 2 — student phone PWA

Photograph the sheet after the test; bubbles and shaded digit grids are
read on-device by the bubble grader, handwritten short answers are read
literally by an on-device recogniser and confirmed in a review-first UI
before marks are recorded. With `releaseGrades: auto` the score screen
appears right after confirming; with the teacher-release setting no
verdict or score appears on the phone and the exports carry readings
only — the teacher's desktop re-grades them with its own archived key.

### Teacher Mode (v0.3) — scan a whole class with one phone

The desktop shows a one-time pairing QR (signed, expires in 2 minutes,
carries the public sheet layout — never the answer key); the phone
claims it, protects itself with a passkey or 6-digit PIN, shows a
**one-time plain-language consent card** before the first send, then
batch-scans a stack of sheets — auto-capture when sharp and steady, beep
+ vibration, running count and duplicate suppression, offline queue that
sends later. Submissions are ENCRYPTED to the teacher's desktop key; a
small relay (serverless functions deployed with the PWA) stores
ciphertext only and deletes it on receipt or after 24 h. The desktop
redelivers every unacknowledged submission until it is decrypted and
stored (nothing is lost when the desktop is closed mid-transfer), then
grades with its archived key, flags uncertain IDs and marks,
lists/revokes paired devices, imports an optional class list (Student
ID, name CSV) and keeps results in a local database with the
written-answer crops. Teacher and student scans for the same Student ID
are both kept, teacher scan primary.

Deployed relays are **enrolled, rate-limited and stateful** (PR #17):
`pair-start` requires the owner-issued **enrolment code** (entered once
in the desktop Teacher Mode settings; a server deployment without one
refuses pairings with 503), request bodies are capped, pair-start /
pair-claim / submit are rate-limited, CORS is restricted to the real
Tauri origins, and on Vercel the relay keeps its state in **Upstash
Redis** (free tier, Mumbai `ap-south-1`; the function is pinned to
`bom1`) with native lifetimes — pairings 2 min, submissions 24 h,
desktop tokens + device records 30 days — failing closed (503) when
storage or credentials are missing. Local development keeps the
in-memory store and needs no env vars. Owner setup steps + curl checks:
[docs/VERCEL-DEPLOY.md](docs/VERCEL-DEPLOY.md); physical validation
checklist: [docs/VALIDATION-v0.3.0.md](docs/VALIDATION-v0.3.0.md);
student notice + consent form draft:
[docs/STUDENT-CONSENT.md](docs/STUDENT-CONSENT.md). See
[docs/PRIVACY.md](docs/PRIVACY.md) §12 and
[docs/DECISIONS.md](docs/DECISIONS.md) (D-42, D-43, D-45, D-46).

### Formal Arabic (v0.3)

The whole UI is bilingual English/Arabic with formal Modern Standard
Arabic: Arabic plural categories via `Intl.PluralRules`, one glossary
term per concept, no internal D-codes or service-worker jargon in either
language, and RTL/LTR mixed-content review (Student IDs, px/mm, file
names stay LTR inside RTL sentences). The full wording-approval table the
owner signs off before merge is in
[docs/i18n-AR-REVIEW.md](docs/i18n-AR-REVIEW.md); the term glossary is
[docs/GLOSSARY.md](docs/GLOSSARY.md).

---

## Why "general paper assessments", with IELTS-style as one template

IELTS officially announced on 5 March 2026 that *"from mid-2026, we will
no longer offer IELTS as a paper-based test"* — Listening and Reading
move to computer delivery (market-by-market), with only a "Writing on
Paper" handwriting option in selected markets
([ielts.org](https://ielts.org/news-and-insights/updates-to-ielts-test-delivery)).
Practising paper bubble-transfer for Listening/Reading therefore shrinks
as a premise. iOMR's engine — A–D bubble grids, shaded digit
identifiers, handwritten short-answer boxes — is a general classroom OMR
tool: quizzes, mock exams, exit tickets, any paper assessment.
**IELTS-style spelling and short-answer practice remains one template**
(spelling still counts when typing into computer-delivered exams), and
future typed-answer practice mode covers computer-delivered familiarity.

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

> **Heads-up (layout v6/v7):** the sheet says "Use an HB pencil only …
> To change an answer, erase it completely" and the grader sends *faint
> or partly erased* pencil marks to review instead of silently counting
> them as blanks. v0.3 adds layout v7 for **two-up sheets**; full-page
> (v6) sheets are unchanged and still verifiable. Because the geometry
> changed for two-up, **reprint any sheets made with an older version**
> — the scanner checks the layout hash and will not mix layouts.

## Verified results (Phase 0 gates, measured — see [SPIKE-REPORT](docs/SPIKE-REPORT.md))

| Gate | Result |
| --- | --- |
| Corner-marker detection (product detector, camera simulator v2: desk backgrounds, rotation, shear, lighting, specular, JPEG) | **90/90 scenes (100 %)** all-4 found; corner error ≤ 0.29 mm |
| Sheet round trip (A4 + US Letter): bubble centres via the production px/mm pipeline | max error **0.07–0.09 mm** across 260 bubbles; QR geometry 625/625 modules byte-exact |
| Deterministic print files | SHA-256 identical across recompiles, both papers (fixed timestamps) |
| Offline speech/recogniser model | loads and runs fully offline; SHA-256-pinned download, tokenizer verified in CI |
| Supply chain | npm + pip installs from lockfiles; `npm audit` reported in CI; gitleaks: **0 findings** over full git history |
| Browser gate | capture page exercised in real Chromium (Playwright): zero pageerrors, 4/4 markers, both px/mm gates green |

## v0.3 verification (per PR — see [V0.3-REPORT](docs/V0.3-REPORT.md))

- `pnpm -r typecheck` clean; **240 workspace unit tests** (schema 107 ·
  render 15 · pwa 84 · desktop 34), including the relay storage-contract
  suite run against BOTH adapters (memory + Upstash over a fake REST
  pipeline) and the finding-reproduction tests from the hardening round,
  each run red first; production builds of both apps; CI green on all
  seven PRs including #17.
- **Four real-Chromium e2e suites, all green:** student flow (+ OCR model
  load + reload-cache), desktop overflow, Teacher Mode end-to-end (pair →
  consent → encrypted scan → desktop grading → CSV → revoke, zero page
  errors), two-up student flow (uncut page → two results).
- Two-up geometry matrix: A4 + Letter × {1, 10, 11, 20} × A–D/A–E,
  cut and uncut, against exact layout-contract values.
- Live probes on the then-deployed relay recorded the deployment gaps
  this stack fixes (function never picked up → SPA rewrite answered 405;
  no CORS headers on `OPTIONS`); both are re-checkable with the curl rows
  in [docs/VALIDATION-v0.3.0.md](docs/VALIDATION-v0.3.0.md) on the next
  deployment.

## Repository layout

```
packages/omr-schema/   shared core: micrometre layout + linter, RFC 8785
                       canonical hash, pure grader, AES-GCM+Ed25519 answer-key
                       bundles, Unlock/Template QR payloads, pairing QR +
                       sealed Teacher Mode submissions, CSV hygiene
packages/omr-render/   vector print renderer (deterministic PDFs), ArUco bit
                       matrices, QR matrices, two-up cut line, pure-JS
                       test rasterizer
apps/desktop/          teacher app — Tauri 2 shell + React UI: assessments,
                       answer keys, sheet PDF (one-up or two-up) + Scan QR +
                       Unlock QR + .omrkey exports, persistent results
                       dashboard (stats, charts, CSV, answer-image crops),
                       Teacher Mode receiving (docs/BUILD-DESKTOP.md)
apps/pwa/              student app — offline-first Vite PWA: scan-link or
                       bundle+unlock onboarding → scan → markers → homography
                       → bubbles/digit grids → TrOCR handwriting →
                       review-first confirm → score screen (auto release) or
                       withheld marks → JSON/CSV; includes Teacher Mode
                       (gate, pairing, batch scan, offline outbox) and the
                       relay API (api/ — ciphertext-only serverless
                       functions: Upstash storage + enrolment gate + rate
                       limits, root api/relay.ts wrapper,
                       docs/VERCEL-DEPLOY.md)
docs/                  decision log, status, licences, standards, layout
                       contract, handwriting policy, spike report, v0.3
                       report + Arabic review, validation checklist,
                       student consent draft, build/deploy guides, privacy
eval/                  measurement spikes (0.1-0.5), research payloads
assets/fonts/          vendored OFL fonts (deterministic PDF bytes)
scripts/               template + consent generators, EXIF gate, CI helpers, e2e
.github/               CI workflow: spike gates + workspace build/tests/app
                       builds + Teacher Mode e2e gate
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

Teacher Mode locally (phone on the same network as this machine):

```bash
pnpm --filter @iomr/pwa dev:relay   # local relay on http://127.0.0.1:8787
# then set the relay URL to http://<this-machine>:8787 in both apps
```

The local relay uses the in-memory store and needs no environment
variables. A **deployed** relay needs the Upstash + enrolment env vars
listed in [docs/VERCEL-DEPLOY.md](docs/VERCEL-DEPLOY.md) — without them
it fails closed (503) rather than silently keeping state in memory.

Tests and checks:

```bash
pnpm -r typecheck                                  # every package
pnpm test                                          # 240 workspace unit tests
pnpm build                                         # production builds, both apps
pnpm --filter @iomr/pwa test:e2e                   # student flow (real Chromium)
pnpm --filter @iomr/pwa test:e2e:ocr               # OCR model load + cache
pnpm --filter @iomr/desktop test:e2e               # desktop overflow
pnpm --filter @iomr/desktop test:e2e:teacher       # Teacher Mode end-to-end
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

- [docs/iOMR-User-Guide-v0.3.pdf](docs/iOMR-User-Guide-v0.3.pdf) — the
  illustrated v0.3 user guide (both apps, Teacher Mode with the enrolment
  code + consent card, relay setup and troubleshooting), also attached to
  the [desktop-v0.3.0-rc.1 release](https://github.com/waleedmandour/iOMR/releases/tag/desktop-v0.3.0-rc.1)
- [docs/iOMR-Teacher-Guide-v0.3.pdf](docs/iOMR-Teacher-Guide-v0.3.pdf) — one-page
  v0.3 guide: two-up sheets, Teacher Mode, marks-release and key protection
- [docs/iOMR-Teacher-Guide.pdf](docs/iOMR-Teacher-Guide.pdf) — two-page quick
  guide for teachers (create, print, scan, mark), also attached to the
  [desktop-v0.1.0 release](https://github.com/waleedmandour/iOMR/releases/tag/desktop-v0.1.0)
- [docs/VALIDATION-v0.3.0.md](docs/VALIDATION-v0.3.0.md) — owner validation
  checklist: 12 automated curl checks + 8 physical test rounds with blank
  result columns and the pass mark
- [docs/STUDENT-CONSENT.md](docs/STUDENT-CONSENT.md) — one-page bilingual
  student notice + consent form (DRAFT for SQU data-protection review)
- [docs/V0.3-REPORT.md](docs/V0.3-REPORT.md) — v0.3 report: what was tested
  vs what still needs real phones and printed sheets
- [docs/i18n-AR-REVIEW.md](docs/i18n-AR-REVIEW.md) — formal-Arabic approval
  table (key / English / old / new / reason) the owner signs before merge
- [docs/GLOSSARY.md](docs/GLOSSARY.md) — the one term per concept used in
  both languages
- [docs/PRIVACY.md](docs/PRIVACY.md) — privacy commitments (§7 marks
  withholding, §12 Teacher Mode)
- [docs/VERCEL-DEPLOY.md](docs/VERCEL-DEPLOY.md) — deploying the PWA + relay
- [docs/DECISIONS.md](docs/DECISIONS.md) — verified dependency versions/licences, decisions
- [docs/STATUS.md](docs/STATUS.md) — done / in progress / blocked / next
- [docs/SPIKE-REPORT.md](docs/SPIKE-REPORT.md) — Phase 0 numbers vs pass bars (audit-corrected)
- [docs/STANDARDS.md](docs/STANDARDS.md) — standards alignment (paper, OMR, QR, PDF/UA, WCAG 2.2, crypto)
- [docs/LAYOUT-CONTRACT.md](docs/LAYOUT-CONTRACT.md) — normative sheet geometry + linter rules
- [docs/HANDWRITING-POLICY.md](docs/HANDWRITING-POLICY.md) — literal reading, zones, review-first
- [docs/DATA-COLLECTION.md](docs/DATA-COLLECTION.md) — handwriting collection protocol + consent + EXIF gate
- [docs/LICENSES.md](docs/LICENSES.md) — licence audit incl. TrOCR/IAM provenance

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
