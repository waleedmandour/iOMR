# Evaluation archive

All synthetic benchmark rounds for the iOMR bubble reader, kept verbatim
for reviewers (the accuracy work is intended for journal publication).
Every round is reproducible: seeds, sheet counts and run commands are in
each round's report, and commit hashes anchor each run to the exact code
state it measured.

| round | script | report | data | code state | runner |
|---|---|---|---|---|---|
| 1a — pilot, v1 baseline | `benchmark/iomr-pilot-benchmark.mjs` | findings recorded in the freeze commit message + `benchmark/results-v1-baseline.csv` | `benchmark/results.json` (frozen) | `840cdb4` (frozen at `2bf260d`) | owner |
| 1b — paired v1 vs v2 | `benchmark/iomr-benchmark.mjs` | `benchmark/REPORT-v1-vs-v2.md` | `benchmark/results.json` + `.csv`, `benchmark/measurements-v2.json` | `reader-v2-accuracy` (`c0c91cb`…`970a151`) | owner (agent) |
| 2 — independent, PDF path | `independent/iomr-independent-benchmark.mjs` | `independent/iOMR-rc2-benchmark-report.md` | `independent/iomr-independent-results.csv` | `desktop-v0.3.0-rc.2` (`4e9cbac`) | independent agent (Claude) |

## What each round covers

- **Round 1a (pilot).** The owner's original synthetic pilot on the rc.1
  reader (v1): raster render → synthetic marks → camera warp. 20 sheets
  per condition, seed 2026. Produced the six findings the rc.2 plan
  fixed (faint marks silently blanked, erasure traces scored as answers,
  sparse sampling, ignored resolution gate, …). Committed unchanged as
  the frozen baseline; reproduces the owner's CSV byte-identically.
- **Round 1b (paired v1/v2).** v1 AND v2 graded on the SAME images;
  realism extensions (grain, tint, glare, curl, JPEG, combined
  conditions); per-sheet bootstrap 95 % CIs; per-bubble measurement dump
  for threshold studies. All five acceptance criteria PASS; trade-offs
  reported. 20 sheets per condition, seed 2026.
- **Round 2 (independent).** Fully separate runner and methodology:
  renders the ACTUAL printed PDF (`renderSheetPdf` rasterised by
  poppler at 241 dpi — covering round 1's known gap), synthetic pencil
  marks, simulated phone photo (perspective, paper brightness 0.88,
  blur, noise, gradient, JPEG), then the app's own detect → quality
  gate → grade in worker order. Suites: layouts (5/10/20/40 questions,
  Letter, A–E, two-up), exposure, marking behaviour, pencil pressure,
  gate, geometry. Seeds 9001 (archived CSV) and 7777 (summarised in the
  report). 265 sheets; 8,425 question + 2,650 digit decisions; 0 wrong
  values accepted.

## Round 2 verdicts and their verification

The independent round confirms the reading accuracy and finds three
issues. All three were re-tested by the owner against the same code
before archiving — see `independent/VERIFICATION.md` for methods,
numbers and the one nuance (the mixed-pressure review cost is
capture-brightness-dependent):

1. **Quality gate false-rejects** (release blocker for real devices): the
   blur gate measures printed-ink density, not focus — 10-question and
   dim sheets are rejected while grading 100 % correctly; clean scans are
   rejected by the glare metric (page-wide clipped white).
2. **Mixed pencil pressure is safe but costly** (up to all answers sent
   to review when dark ID bubbles set the reference mark).
3. **Circled bubbles are silently recorded as blank** — one marking style
   still bypasses review-first (open work).

No fixes are applied on this branch: the defects and the round that
found them are archived together. A round 3 would document the gate
rework (marker-local sharpness, scan/photo glare discrimination),
circle/region marking and reference-mark scoping the same way.

## Not covered by any round so far

Real phones, printers, pencils, erasers (the HB calibration protocol,
`docs/HB-CALIBRATION-PROTOCOL.md`); the installed desktop apps;
handwriting recognition accuracy; Teacher Mode relay/three-frame
consensus live; answer-key scoring and CSV export beyond unit tests.
