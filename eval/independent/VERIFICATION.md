# Round 2 verification (owner, 2026-12-31)

Before this archive was committed, the three headline findings of the
independent round (see `iOMR-rc2-benchmark-report.md`) were re-tested
against the same committed code (branch `reader-v2-accuracy`) using the
repo's own modules. The original report and data files are kept
byte-for-byte; these notes are separate on purpose.

## 1. Quality gate false-rejects — REPRODUCED

With no blur at all, the whole-page mean-|Δ| sharpness metric falls
below `SHARPNESS_GATE_PAGE` (0.02) when less ink is printed or contrast
drops: at the same focus and resolution, a 10-question A4 sheet scores
≈ 0.016–0.021 and a 40-question sheet ≈ 0.025, and dimmer paper lowers
it further. The gate therefore rejects photos by CONTENT, not focus.
Owner repro (`renderSheet` → `warpSheet` → `detectSheetGroups` →
`assessCaptureQuality`, gate ignored for grading): 10q / bright paper →
sharpness 0.0158 REJECT-blur; 40q / tint 0.6 → 0.0150 REJECT-blur; both
grade 100 % correctly when the gate is bypassed. Absolute numbers differ
from the report's poppler values because the rasterizers differ, but the
mechanism and direction are identical. The glare metric shows the
complementary failure on scans (page-wide clipped white reads as glare).

## 2. Mixed pencil pressure — CONFIRMED, with a nuance

The reference-mark rule uses ALL bubbles of the sheet. On the
independent round's realistic paper (≈ 0.88, PDF render) light answer
marks fall BELOW `V2_REF_SEED` (0.5), so the reference is set only by
the darkest marks (dark ID bubbles) and answers within `V2_REF_DROP` of
that reference are flagged — the report's 100 %-review row. On a
paper = 1.0 render the same answer marks DO reach the seed, join the
reference, and auto-confirm (30/30 in the owner's repro, refMark 0.50).
Both data points are real; the review cost is capture-brightness-
dependent. No silent errors in either case.

## 3. Circled bubble — REPRODUCED; most serious finding

A dark circle drawn around the bubble (0.85 r–1.25 r, outside the 0.7 r
fill disc) leaves the disc empty: 30/30 circled answers in the owner's
repro were recorded as confident blanks (silent), matching the report's
finding. Circled digit grids were correctly flagged uncertain (7/7).
This violates the review-first invariant for one marking style and is
recorded as open work.

## Cross-checks

- The archived CSV (`iomr-independent-results.csv`, seed 9001, merged
  per-suite runs) is internally consistent: 265 sheets, 265 detected,
  8,425 question + 2,650 digit decisions, 0 silent errors, review counts
  match the report (2,211 / 41).
- `renderSheetPdf` exists at the tagged commit (`4e9cbac`), so the
  script's reproduce commands are valid.
- The report's seed-2026 cross-check against the committed benchmark
  (90 result cells, 0 mismatches) is the runner's claim and was not
  independently re-executed; the seed-7777 run is summarized in the
  report without raw data.

## Fix status

None of the three findings is fixed in this branch. They are kept as
open work so reviewers can see the defect and the round that found it
together; a round 3 (gate rework: marker-local sharpness + scan/photo
glare discrimination; circle/region marking; reference-mark scoping)
would document the fixes the same way.
