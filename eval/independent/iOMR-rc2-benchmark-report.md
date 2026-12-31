# iOMR 0.3.0-rc.2: independent accuracy benchmark

Date: 2026-12-30. Tag: `desktop-v0.3.0-rc.2` (`4e9cbac`). Reader: v2.

## Verdict

- **Bubble reading: passed.** 0 wrong values accepted in 8,425 question decisions and 2,650 ID/section digit decisions (265 simulated sheet reads). 2,211 questions and 41 digits went to manual review, many from deliberately awkward marks.
- **Photo quality check: failed.** It rejects photos that the reader grades 100% correctly, including every 10- and 5-question sheet under ordinary simulated conditions. I would fix this before a final release.
- **Mixed pencil pressure: safe but costly.** Nothing is mis-graded, but up to all answers can land in manual review.

## Checks on the committed work

- 274 unit tests pass.
- Same seed (2026): 90 result cells compared (base, ink, part of mark size), 0 mismatches.
- New seed (7777), for ink, erasure, mark size, glare and shadow: same pattern. The only silent errors were at glare 0.9 (6.3% of marked rows). That sheet's glare score (0.22) is far above the rejection limit (0.02).

## Method

Printed PDF from `renderSheetPdf`, rasterised by poppler, then synthetic pencil marks, a simulated phone photo (perspective, paper brightness 0.88, blur, noise, lighting gradient, JPEG), and the app's detect, quality-check and grade functions. Every sheet was graded even if the quality check rejected it. Seed 9001. 3 to 5 photos per condition.

## 1. Quality check

Reading accuracy was 100% in every row below.

| Condition | Photos accepted |
|---|---|
| 40, 30, 20 questions; Letter; A-E; written boxes; two-up | all |
| **10 and 5 questions, A4** | **none ("blurry")** |
| 40 questions, paper brightness 0.75 to 1.0 | all |
| 40 questions, paper brightness 0.6 or 0.5 (dim) | none ("blurry") |
| 10 questions, paper brightness 0.88 or lower | none ("blurry") |
| Clean flatbed-style scan | none ("glare") |
| JPEG quality 45 | none ("blurry") |
| Rotated 90/180/270, strong tilt, 12 degrees, shadow | all |

Cause: the sharpness score averages pixel differences over the whole sheet, so it depends on how much is printed and on contrast, not only on focus. The limit is 0.02; sharp 40-question photos score about 0.024 and 10-question photos about 0.020. With no blur at all, 10-question photos do pass (0.022), so the margin is very thin. Both Student and Teacher modes reject on this check.

Suggested fix: measure edge sharpness on the four corner markers only, divided by local black-to-paper contrast. Markers are on every sheet. Then set the limit from real photos.

For glare: treat page-wide clipped white (a scan) differently from a local bright patch.

## 2. Pencil pressure

Level is mark brightness relative to paper (0 = black, 1 = invisible). "Auto" means graded correctly without review.

| Marking | Auto | Review | Wrong |
|---|---|---|---|
| All 0.30, all 0.50, or all 0.65 | 100% | 0% | 0% |
| ID bubbles 0.30, answers 0.40 | 100% | 0% | 0% |
| **ID bubbles 0.30, answers 0.50** | **0%** | **100%** | 0% |
| Varied 0.15 to 0.45 | 92.5% | 7.5% | 0% |
| Varied 0.25 to 0.55 | 75% | 25% | 0% |
| Varied 0.35 to 0.65 | 50.6% | 49.4% | 0% |

Cause: a mark must be within 0.10 of the sheet's typical dark mark (`V2_REF_DROP`). Dark ID bubbles raise that bar for lighter answers. The committed benchmark paints every mark on a sheet at one level, so it cannot show this.

Possible fix (untested): take the reference mark from answer bubbles only. For variation among answers, try a larger `V2_REF_DROP`, then re-test erased-and-left-blank rows, which this rule protects.

## 3. Marking behaviour

| Behaviour | Outcome |
|---|---|
| Solid dark fill; blank row | Graded correctly |
| Two marks (any darkness pair, or with a tick) | All sent to review |
| Faint erasure plus new dark answer | All sent to review |
| Tick, cross, slash, dot, half fill, off-centre | All sent to review |
| Circled bubble | **Recorded as blank, no flag** |

Tell students to shade, not tick or circle.

## Not tested

Real phones, printers, pencils or erasers; the installed desktop apps; written-answer recognition; Teacher Mode's three-frame agreement and relay; answer-key scoring and CSV export beyond the unit tests. Real camera texture and sharpening could move the quality scores either way, so confirm section 1 on a phone first: print a 10-question sheet and photograph it five times.

## Reproduce

Put the script in `eval/independent/`, build the repo, install poppler, then:

```bash
node --experimental-strip-types eval/independent/iomr-independent-benchmark.mjs layouts 5 9001
# exposure 4, marking 3, pressure 4, gate 4, geometry 4
```
