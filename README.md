# iOMR

**Status: Phase 0 (measurement spikes) — STOP GATE 1 pending owner review.**
Nothing visual (product UI) is built yet, by design; see
[docs/SPIKE-REPORT.md](docs/SPIKE-REPORT.md) for the measured numbers.

An open-source, privacy-first platform for IELTS-style paper practice tests:

- **Track 1 — teacher desktop app** (Windows/macOS/Linux): pick a sheet type,
  enter question groups + answer key, export a print-ready A4 (or US Letter)
  PDF plus an encrypted answer-key bundle and an Unlock QR page.
- **Track 2 — student phone PWA** (static, offline-first): photograph the
  sheet after the test; bubbles and handwritten short answers are read
  entirely on-device and marked against the key once unlocked.

Every sheet carries the student header block in the official convention:
name and college **hand-written** (never machine-read), Student ID
(7 digits) and Section (3 digits) **written and shaded digit-by-digit in
0-9 grids** — see [docs/STANDARDS.md](docs/STANDARDS.md) for the full
standards alignment.

Handwritten answers are read **without spell correction** — IELTS marks
misspellings wrong, so the recogniser's literal reading is what gets graded
(uncertain readings go to a confirmation step). No server, no telemetry, no
image or text ever leaves the device.

> **Disclaimer.** Created by Dr. Waleed Mandour, 2026. This project is not
> affiliated with, or endorsed by, IELTS, the British Council, IDP or
> Cambridge. It does not use official IELTS branding or reproduce real test
> content. Band scores shown by the app are estimates from editable JSON
> tables.

## Repository layout (Phase 0)

```
docs/       decision log, status, licences, standards, spike report,
            data collection
eval/       measurement spikes (0.1 recognizer, 0.2 markers, 0.3 capture,
            0.4 layout round-trip, 0.5 size/speed), research payloads
tools/      shared spike utilities
```

`packages/` and `apps/` are intentionally absent until the owner approves
Phase 0 (STOP GATE 1).

## Key documents

- [docs/DECISIONS.md](docs/DECISIONS.md) — verified dependency versions/licences, decisions
- [docs/STATUS.md](docs/STATUS.md) — done / in progress / blocked / next
- [docs/SPIKE-REPORT.md](docs/SPIKE-REPORT.md) — Phase 0 numbers vs pass bars
- [docs/STANDARDS.md](docs/STANDARDS.md) — standards alignment (paper, OMR, QR, PDF/UA, WCAG, crypto)
- [docs/DATA-COLLECTION.md](docs/DATA-COLLECTION.md) — handwriting collection protocol + consent
- [docs/LICENSES.md](docs/LICENSES.md) — licence audit
- [docs/PRIVACY.md](docs/PRIVACY.md) — privacy commitments

## Licence

MIT (see [LICENSES.md](docs/LICENSES.md) for the dependency audit).
