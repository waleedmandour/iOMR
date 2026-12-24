# HB Pencil Calibration Protocol (one page)

**Goal:** validate the provisional bubble thresholds on real HB pencil marks
before they are treated as stable (D-40). Currently: ink = pixel below
0.6 × local paper brightness; marked = fill ≥ 0.4 (FILL_MARKED_THRESHOLD);
faint = 0.15 ≤ fill < 0.4 (FILL_FAINT_THRESHOLD, provisional).

**Materials**

- 20+ sheets printed at 100 % scale (no fit-to-page), layout v6 or newer.
- Fresh HB pencils (two different brands), good erasers, one desk lamp and
  one shaded window spot.
- At least **three phones** (mix of brands; one must be a low-cost Android,
  one an older iPhone) with their default camera app.

**Sample set — every phone photographs every sheet**

1. **Light marks:** 10 sheets with deliberately light bubbles (barely
   visible graphite, as a tired student leaves).
2. **Normal marks:** 10 sheets with firm, complete fills.
3. **Erasures:** 8 sheets where a filled bubble was erased and a different
   bubble filled (the classic "change of mind").
4. **Smudges:** 4 sheets dragged across a desk so the graphite smears.
5. **Glare:** each phone photographs one normal sheet under the lamp at the
   angle that produces the worst specular glare across a bubble block.

**Procedure**

1. Photograph each sheet with each phone (both camera apps if a phone has
   two), holding the phone parallel, all four corner markers visible.
2. For each capture, record the measured `fill` value of every bubble in
   the scan result JSON (the app stores all fills).
3. Build the table: for light / normal / erased / smudge / glare captures,
   the minimum, median and maximum fill of *intended* marks, and the maximum
   fill of *empty* bubbles and of erased ghosts.

**Acceptance gates (provisional; tighten after measuring)**

- Every intended normal mark ≥ 0.4 → no missed marks.
- Every erased ghost and every smudge-free empty bubble < 0.15 → no false
  faint flags on clean paper.
- Erased ghosts: ideally < 0.15; if real erasures land 0.15-0.4, that is
  acceptable — they surface as "faint" review rows, which is the designed
  behaviour, but note the share (if > 5 % of erasures become faint rows,
  tell the teacher in the guide).
- Glare captures: no empty bubble may cross 0.4 (a glare hotspot must not
  become a mark). If it does, tighten glare handling rather than raising
  the marked threshold.

**Decision**

- Keep the thresholds, or move them by at most ±0.05 with the measured
  table attached. Record the outcome as a dated note in
  `docs/DECISIONS.md` (D-40) and in the Stage B print-photograph round.
- Any bubble that cannot be resolved by thresholds alone stays REVIEW by
  design: review-first is the fallback, not a failure.

**If you cannot test on real devices:** run the same captures with any
phones you can borrow, and mark the result "partial coverage". List which
phone classes (screen size, camera resolution, OS version) were covered so
the missing ones can be tested later.
