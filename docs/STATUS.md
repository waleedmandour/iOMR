# STATUS

Updated: 2026-12-20 (end of Phase 0 work session — STOP GATE 1 reached)

## Done

- Decision log `docs/DECISIONS.md` written first (per FIRST ACTION), then
  kept current: dependency verification table (Rule 1) + measured decisions
  S-8…S-14.
- Dependency verification (Rule 1): npm / crates.io / PyPI / HF registries
  queried 2026-12-20; exact versions + licences in DECISIONS.md/LICENSES.md;
  raw payloads in `eval/research/`.
- TrOCR-small-handwritten (MIT, q8) cached offline: 63.61 MB ONNX +
  4.5 MB tokenizer.
- **Spike 0.1** harness (`eval/spikes/0.1-recognizer/harness.mjs`): greedy +
  teacher-forced verification with encoder-once/batched-decoder (14×
  speed-up); 176-crop synthetic smoke run; silent-autocorrect-at-greedy
  defect demonstrated and caught by the zones; margin sweep recorded.
- **Spike 0.2** (`eval/spikes/0.2-markers/`): 960-scene harsh matrix +
  216-scene realistic sweep + diagnostic experiments; conventions verified;
  cv2≠js dictionary trap found; search-scale trap found; phantom
  candidates measured; **pick: ARUCO_MIP_36h12 @ 16 mm, search short edge
  1200 px**.
- **Spike 0.3** (`eval/spikes/0.3-capture/`): `calibration-sheet.pdf`,
  self-contained `capture-test-page.html` (57.8 KB, no network),
  `PROTOCOL.md`; validated end-to-end on a simulated 12 MP photo.
- **Spike 0.4** (`eval/spikes/0.4-layout/`): manifest→Typst→300 dpi round
  trip; all region errors ≤ 0.136 mm (bar 0.3 mm); QR decodes; B/W
  photocopy separation ≈ 1.00; deterministic bytes require a fixed
  timestamp (measured); round trip caught a real placement bug.
- **Spike 0.5** (`eval/spikes/0.5-size-speed/`): model payload 69.5 MB;
  bundle components measured; scan-time projection vs 10 s bar = 40.9 s on
  CPU → mitigation plan recorded.
- `docs/DATA-COLLECTION.md` + collection sheet + `consent-form.docx`
  (docx skill chain followed; postcheck clean).
- `docs/SPIKE-REPORT.md` — numbers against every pass bar, deviations,
  open questions, owner actions.

## In progress

- nothing — Phase 0 is complete up to the gate

## Blocked (needs owner — STOP GATE 1)

- Gate review/approval (bars confirmations, deviations §, open questions).
- Three phones: spike 0.3 protocol (px/mm gates, ImageCapture, EXIF).
- Print-and-photograph round: marker pick confirmation on real paper.
- ≥ 15 writers × ~20 words via DATA-COLLECTION kit → real 0.1 metrics and
  threshold tuning.

## Next (after Gate 1 approval)

- Phase 1: pnpm monorepo, CI, `packages/omr-schema` (Zod schemas,
  computeLayout with the measured defaults, grader + property tests, band
  tables + anchor tests, template codec, AES-GCM bundle, KeySource).
  Spike harnesses graduate into CI (0.4 → round-trip test, 0.2 → marker
  regression fixture, perspective fixtures re-modeled with markers kept
  in frame).
