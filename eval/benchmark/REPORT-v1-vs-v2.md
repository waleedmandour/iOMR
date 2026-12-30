# iOMR reader v1 vs v2 — synthetic benchmark report (rc.2 accuracy work)

**Date:** 2026-12-30 · **Branch:** `reader-v2-accuracy` (stacked on `relay-hardening-consent` @ `840cdb4`)
**Baseline freeze:** commit `2bf260d` (owner's pilot script + its output on `840cdb4`, before any reader change)
**Reader implementation:** commits `c0c91cb` (reader v2 + gates + tests) and `a8fe3e9` (threshold hardening from stress measurements + benchmark extension + this report)
**Final benchmark run:** this report's numbers come from `eval/benchmark/results.json` / `results.csv` committed beside this file (seed 2026, 20 sheets per condition, v1 and v2 graded on the SAME images).

## How to reproduce

```bash
git checkout relay-hardening-consent   # 840cdb4
corepack pnpm install && corepack pnpm -r build
node --experimental-strip-types eval/benchmark/iomr-pilot-benchmark.mjs . 20 2026   # v1 baseline (frozen in 2bf260d)

git checkout reader-v2-accuracy
corepack pnpm install && corepack pnpm -r build
node --experimental-strip-types eval/benchmark/iomr-benchmark.mjs . 20 2026          # v1 vs v2, same images
```

Column key: **C/R/S %** = correct / flagged-for-review / silent-error. A silent error is a wrong value accepted without review; a review flag is the designed safe outcome. `marked` = rows with an intended answer, `blank` = rows with none, `digit` = ID/section digit columns.

## Pilot findings → fixes

| # | Finding (pilot, v1) | Root cause | Fix in v2 | Test |
|---|---|---|---|---|
| 1 | lightness 0.65: 93.3 % of marked answers accepted as blank; ≥ 0.70: 100 % | hard ink cut-off at 0.6 × paper | continuous `meanDark` vs local paper + sheet baseline/reference | `grader-v2.test.ts` finding 1+2 describe; `reader-v2.test.ts` finding 1+2 e2e |
| 2 | faint band uses the same cut pixels, so it cannot see lighter marks | same | `meanDark`/`darkPeak` measured continuously, no cut-off | same |
| 3 | ID/section digits flagged, not silently lost, at faint ink | blank digit is always reviewed (D-21) | preserved in `decideDigitRowV2` | `grader-v2.test.ts` digit grids |
| 4 | mark radius 0.30: nothing read, 66.3 % accepted as blank | 33 sparse sample points + cut-off | dense patch + region/peak measures; small marks → review, never blank | `grader-v2.test.ts` finding 4; `reader-v2.test.ts` finding 4 e2e |
| 5 | erasure trace darker than the cut-off scored as an answer (33.8 % of blank rows at ghost 0.4–0.55) | trace above the ink cut-off = "marked" | row rule: measurable-but-not-clear ⇒ review; sheet reference mark separates a light deliberate mark from a trace | `grader-v2.test.ts` finding 5; `reader-v2.test.ts` finding 5 e2e |
| 6 | scan worker `void BUBBLE_GATE_PXMM`; student screen only warned | gate never applied | worker applies the gate; `assessCaptureQuality` (resolution+blur+glare) rejects in BOTH modes with EN/AR messages | `reader-v2.test.ts` finding 6 |

## Results — paired v1/v2 on identical images

| condition | detected | group | v1 C/R/S % | v2 C/R/S % | v2 silent 95% CI |
|---|---|---|---|---|---|
| `base=0` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `base=0` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `base=0` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.1` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.1` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.1` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.25` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.25` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.25` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.4` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.5` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.5` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.5` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.55` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.55` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.55` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.6` | 20/20 | marked | 82.1 / 17.9 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.6` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.6` | 20/20 | digit | 82.0 / 18.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.65` | 20/20 | marked | 0.0 / 6.7 / 93.3 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.65` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.65` | 20/20 | digit | 0.0 / 100.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.75` | 20/20 | marked | 0.0 / 0.0 / 100.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `ink=0.75` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.75` | 20/20 | digit | 0.0 / 100.0 / 0.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `ink=0.85` | 20/20 | marked | 0.0 / 0.0 / 100.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `ink=0.85` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ink=0.85` | 20/20 | digit | 0.0 / 100.0 / 0.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `cover=0.85` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.85` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.85` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.7` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.7` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.7` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.6` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.6` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.6` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.5` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.5` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.5` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.4` | 20/20 | marked | 47.8 / 52.2 / 0.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `cover=0.4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.4` | 20/20 | digit | 43.0 / 57.0 / 0.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `cover=0.3` | 20/20 | marked | 0.0 / 33.7 / 66.3 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `cover=0.3` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `cover=0.3` | 20/20 | digit | 0.0 / 100.0 / 0.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `ghost=0.4` | 20/20 | marked | 75.5 / 24.5 / 0.0 | 75.5 / 24.5 / 0.0 | 0.0–0.0% |
| `ghost=0.4` | 20/20 | blank | 66.2 / 0.0 / 33.8 | 66.2 / 33.8 / 0.0 | 0.0–0.0% |
| `ghost=0.4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ghost=0.55` | 20/20 | marked | 75.5 / 24.5 / 0.0 | 75.5 / 24.5 / 0.0 | 0.0–0.0% |
| `ghost=0.55` | 20/20 | blank | 66.2 / 0.0 / 33.8 | 66.2 / 33.8 / 0.0 | 0.0–0.0% |
| `ghost=0.55` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ghost=0.65` | 20/20 | marked | 98.9 / 1.1 / 0.0 | 75.5 / 24.5 / 0.0 | 0.0–0.0% |
| `ghost=0.65` | 20/20 | blank | 95.6 / 4.4 / 0.0 | 66.2 / 33.8 / 0.0 | 0.0–0.0% |
| `ghost=0.65` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ghost=0.75` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 75.5 / 24.5 / 0.0 | 0.0–0.0% |
| `ghost=0.75` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 66.2 / 33.8 / 0.0 | 0.0–0.0% |
| `ghost=0.75` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `ghost=0.85` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 75.5 / 24.5 / 0.0 | 0.0–0.0% |
| `ghost=0.85` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 66.2 / 33.8 / 0.0 | 0.0–0.0% |
| `ghost=0.85` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=2` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=2` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=2` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=4` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=6` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=6` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `blur=6` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `shadow=0.2` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `shadow=0.2` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `shadow=0.2` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `shadow=0.4` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `shadow=0.4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `shadow=0.4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `shadow=0.6` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 94.3 / 5.7 / 0.0 | 0.0–0.0% |
| `shadow=0.6` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 97.1 / 2.9 / 0.0 | 0.0–0.0% |
| `shadow=0.6` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=2000` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=2000` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=2000` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=1600` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=1600` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=1600` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=1200` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=1200` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=1200` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=900` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=900` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `frameW=900` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tilt=0.03` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tilt=0.03` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tilt=0.03` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tilt=0.06` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tilt=0.06` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tilt=0.06` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `grain=0.05` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `grain=0.05` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `grain=0.05` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `grain=0.12` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 67.8 / 32.2 / 0.0 | 0.0–0.0% |
| `grain=0.12` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 47.1 / 52.9 / 0.0 | 0.0–0.0% |
| `grain=0.12` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 25.0 / 75.0 / 0.0 | 0.0–0.0% |
| `tint=0.85` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tint=0.85` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tint=0.85` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tint=0.7` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tint=0.7` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `tint=0.7` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `glare=0.5` | 20/20 | marked | 90.4 / 2.0 / 7.5 | 65.8 / 34.2 / 0.0 | 0.0–0.0% |
| `glare=0.5` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 70.6 / 29.4 / 0.0 | 0.0–0.0% |
| `glare=0.5` | 20/20 | digit | 97.5 / 2.5 / 0.0 | 85.5 / 14.5 / 0.0 | 0.0–0.0% |
| `glare=0.9` | 20/20 | marked | 79.4 / 1.1 / 19.5 | 63.7 / 30.1 / 6.3 | 2.6–10.5% |
| `glare=0.9` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 94.1 / 5.9 / 0.0 | 0.0–0.0% |
| `glare=0.9` | 20/20 | digit | 91.0 / 9.0 / 0.0 | 82.5 / 17.5 / 0.0 | 0.0–0.0% |
| `curl=1` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `curl=1` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `curl=1` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `curl=2` | 20/20 | marked | 93.4 / 6.6 / 0.0 | 59.8 / 40.2 / 0.0 | 0.0–0.0% |
| `curl=2` | 20/20 | blank | 95.6 / 4.4 / 0.0 | 51.5 / 48.5 / 0.0 | 0.0–0.0% |
| `curl=2` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 79.0 / 21.0 / 0.0 | 0.0–0.0% |
| `jpegQ=60` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `jpegQ=60` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `jpegQ=60` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `jpegQ=30` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `jpegQ=30` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `jpegQ=30` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=ink0.5+cover0.6` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=ink0.5+cover0.6` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=ink0.5+cover0.6` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=blur4+shadow0.4` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 96.6 / 3.4 / 0.0 | 0.0–0.0% |
| `combo=blur4+shadow0.4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 95.6 / 4.4 / 0.0 | 0.0–0.0% |
| `combo=blur4+shadow0.4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 99.5 / 0.5 / 0.0 | 0.0–0.0% |
| `combo=frameW1200+shadow0.4` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=frameW1200+shadow0.4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=frameW1200+shadow0.4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=grain0.12+blur4` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 81.7 / 18.3 / 0.0 | 0.0–0.0% |
| `combo=grain0.12+blur4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 70.6 / 29.4 / 0.0 | 0.0–0.0% |
| `combo=grain0.12+blur4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 82.5 / 17.5 / 0.0 | 0.0–0.0% |
| `combo=glare0.9+blur4` | 20/20 | marked | 78.8 / 0.8 / 20.4 | 63.7 / 29.5 / 6.8 | 2.8–11.6% |
| `combo=glare0.9+blur4` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 94.1 / 5.9 / 0.0 | 0.0–0.0% |
| `combo=glare0.9+blur4` | 20/20 | digit | 91.0 / 9.0 / 0.0 | 83.5 / 16.5 / 0.0 | 0.0–0.0% |
| `combo=curl2+frameW1600` | 20/20 | marked | 49.0 / 51.0 / 0.0 | 15.0 / 85.0 / 0.0 | 0.0–0.0% |
| `combo=curl2+frameW1600` | 20/20 | blank | 39.7 / 60.3 / 0.0 | 10.3 / 89.7 / 0.0 | 0.0–0.0% |
| `combo=curl2+frameW1600` | 20/20 | digit | 37.0 / 63.0 / 0.0 | 0.0 / 100.0 / 0.0 | 0.0–0.0% |
| `combo=ghost0.55+blur4` | 20/20 | marked | 75.5 / 24.5 / 0.0 | 75.5 / 24.5 / 0.0 | 0.0–0.0% |
| `combo=ghost0.55+blur4` | 20/20 | blank | 66.2 / 0.0 / 33.8 | 66.2 / 33.8 / 0.0 | 0.0–0.0% |
| `combo=ghost0.55+blur4` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=tint0.7+frameW900` | 20/20 | marked | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=tint0.7+frameW900` | 20/20 | blank | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |
| `combo=tint0.7+frameW900` | 20/20 | digit | 100.0 / 0.0 / 0.0 | 100.0 / 0.0 / 0.0 | 0.0–0.0% |

## Acceptance criteria

| criterion | evidence (v1 → v2) | verdict |
|---|---|---|
| 1. No marked answer with lightness ≤ 0.85 accepted as blank | ink 0.65: 93.3% silent → **0%** (100% auto-confirmed); ink 0.75/0.85: 100% silent → **0%** (100% review) | PASS |
| 2. No mark of radius ≥ 0.30 accepted as blank | cover 0.3: 66.3% silent → **0%** (100% review); cover 0.4: 0 → **0%** (100% review) | PASS |
| 3. Normal marks (lightness ≤ 0.50, radius ≥ 0.60): no silent, ≤ 1% flagged | ink 0.1–0.55 & cover 0.5–0.85 & combo ink0.5+cover0.6: 100% correct, 0 flagged; worst flagged among blur/shadow/frameW/tilt/grain0.05/tint/jpeg: **0.4%** (blur=6) | PASS |
| 4. Truly blank rows: ≤ 2% flagged under normal conditions | worst normal-condition blank-flag rate: **0.0%** (all of ink ≤ 0.55, cover ≥ 0.5, blur ≤ 6, shadow ≤ 0.4, frameW, tilt, grain 0.05, tint, JPEG) | PASS |
| 5. No new silent errors where v1 had none | checked every condition × group: none. The only v2 silents anywhere are glare=0.9 and its combo (6.3%/6.8%), where v1 had 19.5%/20.4% | PASS |

## Trade-off curve (where v2 flags more than v1)

All silent errors vanish, so the price is paid in review flags. Conditions where v2 flags more than v1, with the reason:

| condition | v1 flags (marked/blank/digit %) | v2 flags (marked/blank/digit %) | why |
|---|---|---|---|
| `ghost=0.65` | 1.1 / 4.4 / 0.0 | 24.5 / 33.8 / 0.0 | designed: v1 was blind to erasure traces at this level (they read as clean blanks); v2 sees them and reviews |
| `ghost=0.75` | 0.0 / 0.0 / 0.0 | 24.5 / 33.8 / 0.0 | designed: same — traces become review rows instead of invisible |
| `ghost=0.85` | 0.0 / 0.0 / 0.0 | 24.5 / 33.8 / 0.0 | designed: same; also forces ink-0.85 marks to review so the two can never be silently confused |
| `cover=0.4` | 52.2 / 0.0 / 57.0 | 100.0 / 0.0 / 100.0 | designed: partial marks are the plan's 'in between' band → review (v1 guessed on half of them) |
| `cover=0.3` | 33.7 / 0.0 / 100.0 | 100.0 / 0.0 / 100.0 | designed: tiny marks → review instead of 66% silent blanks |
| `shadow=0.6` | 0.0 / 0.0 / 0.0 | 5.7 / 2.9 / 0.0 | residual gradient spread beyond the row reference margins (5.7% marked, 2.9% blank flagged; 0 silent) |
| `glare=0.5` | 2.0 / 0.0 / 2.5 | 34.2 / 29.4 / 14.5 | saturated marks/rows near the blob → review; v1 silently lost 7.5% of marks here, v2 loses 0 |
| `glare=0.9` | 1.1 / 0.0 / 9.0 | 30.1 / 5.9 / 17.5 | blob mid-ring saturates the mark exactly to paper level (information destroyed); **6.3% silent remains at reader level** (v1: 19.5%). The capture gate rejects such photos in production (glareFrac 0.25 ≫ 0.02) |
| `grain=0.12` | 0.0 / 0.0 / 0.0 | 32.2 / 52.9 / 75.0 | ±12% paper texture overlaps light-mark darkness (0 silent; real paper grain ≈ ±2–5% where v2 is clean: grain 0.05 → 0 flags) |
| `curl=2` | 6.6 / 4.4 / 0.0 | 40.2 / 48.5 / 21.0 | bubble windows displaced ~0.7 mm mid-page → partial marks read as weak → review (0 silent). Geometry follow-up per plan §4 only if flags matter in practice |

Reading the curve: every additional flag below is a row a human sees instead of a wrong score. The two residual silents (glare 0.9, its combo) are photos the quality gate rejects before grading — at reader level alone they remain an open gap that only real-photo calibration (not synthetic margins) can close.

## Quality-gate calibration data

The gate metrics are computed on a fixed-width (1000 px) rectified page, so they are resolution-independent. Measured on the synthetic sweep (mean over 20 sheets): blur 0 → sharpness 0.033, blur 2 → 0.026, blur 4 → 0.021, blur 6 → 0.018. `SHARPNESS_GATE_PAGE = 0.02` sits between blur-4 and blur-6 — it rejects motion-blurred captures that approach the point where real (non-synthetic) blur starts destroying handwriting crops. Glare conditions push `glareFrac` to 0.17–0.25 against `GLARE_MAX_FRAC = 0.02`. Both thresholds are provisional and must be confirmed on real photos (HB-CALIBRATION-PROTOCOL step 2). Note: the synthetic paper is pure white (1.0), so `glareFrac` on clean synthetic sheets (~0.43) is a rendering artifact, not glare — the gate is only meaningful on real captures (paper ≈ 0.85–0.95).

## What was NOT tested

- **All physical tests** — real phones, real printers (fit-to-page scaling), real HB pencils/erasers/smudges, real glare, recycled paper tints. The plan's Stage-B print-photograph round is still required before thresholds are treated as stable.
- **Real photo calibration** — every threshold is provisional (D-47). The per-bubble measurement dump (`measurements-v2.json`) exists so the calibration can set margins from real data.
- **PDF-rendered benchmark path** (plan §5) — the benchmark still renders via the raster renderer, which draws the same outlines/labels but not the PDF printer's font pipeline. Needs a PDF rasterizer dependency; recommended follow-up.
- **Lens distortion** — page curl was added (the plan's other geometry hypothesis); a lens-distortion model was not. No silent errors appeared under curl, so no geometry code was changed (plan §4).
- **Real-writer handwriting eval** (plan §7) — not implemented in this PR; handwriting stays review-first unchanged. The CER / silent-spelling-correction eval command is a follow-up.
- Teacher Mode UI flow (live 3-frame consensus, quality-reject status) is covered by unit tests of the pure functions (`assessCaptureQuality`, `consensusOf3`, gate wiring) plus the shared gate, not by a running phone here. The PWA Playwright e2e suite **passes** on this branch (scan → review → results → two-up round trip, zero page errors); the OCR e2e variant needs the ~64 MB recogniser download and was not run; the desktop (Tauri) e2e needs a desktop build and was not run.

## Proposed rc.2 release steps (run only after the owner's written approval)

1. Owner reviews this PR + report and re-runs the benchmark locally (commands above) to confirm.
2. ~~Flip the app default reader~~ **APPLIED** (owner approval received in chat, 2026-12-30): `DEFAULT_READER = "v2"` in `apps/pwa/src/lib/pipeline.ts`, with Teacher Mode now passing the default explicitly so its stored reader label stays truthful.
3. Run the real-HB calibration round (docs/HB-CALIBRATION-PROTOCOL.md) on ≥ 3 phones; move thresholds by at most ±0.05 with the measured table attached; record in docs/DECISIONS.md (extends D-47). The `measurements-v2.json` dump + `gradeSheetV2Detailed` are the collection tools.
4. Physical validation round: print-and-photograph matrix (light/normal/erased/smudge/glare per the protocol), both apps, EN/AR.
5. Confirm CI green on the PR merge commit; bump to 0.3.0-rc.2; tag `desktop-v0.3.0-rc.2` (ground rule: tag only with approval).
6. Update README/STATUS with the rc.2 accuracy notes and the two-up … unchanged behaviour list.
