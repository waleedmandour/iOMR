# iOMR

**Status: Phase 0 (measurement spikes) — STOP GATE 1 re-opened after the
2026-12-20 external audit; fixes landed, see docs/SPIKE-REPORT.md and
docs/STATUS.md.**

An open-source, privacy-first **offline paper-assessment and practice
generator**: teachers print machine-readable OMR sheets, students fill them
on paper, and marking runs entirely on-device.

- **Track 1 — teacher desktop app** (Windows/macOS/Linux): pick a sheet
  template, enter question groups + answer key, export a print-ready
  A4 (or US Letter) PDF plus an encrypted answer-key bundle and an Unlock
  QR page.
- **Track 2 — student phone PWA** (static, offline-first): photograph the
  sheet after the test; bubbles and shaded digit grids are read on-device
  by the bubble grader, handwritten short answers are read literally by an
  on-device recogniser and confirmed in a review-first UI before marks are
  recorded.

### Why "general paper assessments", with IELTS-style as one template

IELTS officially announced on 5 March 2026 that *"from mid-2026, we will no
longer offer IELTS as a paper-based test"* — Listening and Reading move to
computer delivery (market-by-market), with only a "Writing on Paper"
handwriting option in selected markets
([ielts.org](https://ielts.org/news-and-insights/updates-to-ielts-test-delivery)).
Practising paper bubble-transfer for Listening/Reading therefore shrinks as
a premise. iOMR's engine — A-D bubble grids, shaded digit identifiers,
handwritten short-answer boxes — is a general classroom OMR tool: quizzes,
mock exams, exit tickets, any paper assessment. **IELTS-style spelling and
short-answer practice remains one template** (spelling still counts when
typing into computer-delivered exams), and future typed-answer practice
mode covers computer-delivered familiarity.

Every sheet carries the student header block in the official convention:
name and college **hand-written** (never machine-read), Student ID
(7 digits) and Section (3 digits) **written and shaded digit-by-digit in
0-9 grids** — see [docs/STANDARDS.md](docs/STANDARDS.md) and
[docs/LAYOUT-CONTRACT.md](docs/LAYOUT-CONTRACT.md).

Handwritten answers are read **without spell correction** and every
uncertain reading goes to human review — the tool is review-first by
policy ([docs/HANDWRITING-POLICY.md](docs/HANDWRITING-POLICY.md)). No
server, no telemetry, no image or text ever leaves the device.

> **Disclaimer.** Created by Dr. Waleed Mandour, 2026. This project is not
> affiliated with, or endorsed by, IELTS, the British Council, IDP or
> Cambridge. It does not use official IELTS branding or reproduce real test
> content. Band scores shown by the app are estimates from editable JSON
> tables.

## Repository layout (Phase 0)

```
docs/          decision log, status, licences, standards, layout contract,
               handwriting policy, spike report, data collection
eval/          measurement spikes (0.1 recognizer, 0.2 markers, 0.3 capture,
               0.4 layout round-trip, 0.5 size/speed), research payloads
assets/fonts/  vendored OFL fonts (deterministic PDF bytes)
scripts/       template + consent generators, CI helpers
.github/       CI workflow (syntax checks, template rebuilds, layout lint)
```

`packages/` and `apps/` are intentionally absent until the owner approves
Phase 0 (STOP GATE 1).

## Key documents

- [docs/DECISIONS.md](docs/DECISIONS.md) — verified dependency versions/licences, decisions
- [docs/STATUS.md](docs/STATUS.md) — done / in progress / blocked / next
- [docs/SPIKE-REPORT.md](docs/SPIKE-REPORT.md) — Phase 0 numbers vs pass bars (audit-corrected)
- [docs/STANDARDS.md](docs/STANDARDS.md) — standards alignment (paper, OMR, QR, PDF/UA, WCAG 2.2, crypto)
- [docs/LAYOUT-CONTRACT.md](docs/LAYOUT-CONTRACT.md) — normative sheet geometry + linter rules
- [docs/HANDWRITING-POLICY.md](docs/HANDWRITING-POLICY.md) — literal reading, zones, review-first
- [docs/DATA-COLLECTION.md](docs/DATA-COLLECTION.md) — handwriting collection protocol + consent
- [docs/LICENSES.md](docs/LICENSES.md) — licence audit incl. TrOCR/IAM provenance
- [docs/PRIVACY.md](docs/PRIVACY.md) — privacy commitments

## Licence

MIT (see [LICENSES.md](docs/LICENSES.md) for the dependency audit and the
base-model provenance note).
