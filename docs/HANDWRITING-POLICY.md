# HANDWRITING POLICY

Normative rules for how iOMR reads and grades handwritten answers. The
external audit (H-08.1) found this policy referenced everywhere but
committed nowhere; it now lives here. The mechanical implementation for
Phase 0 is `eval/spikes/0.1-recognizer/harness.mjs`.

## 1. Literal reading — no silent correction

- The recogniser's output is graded **literally**. No spellchecker, no
  dictionary, no n-gram smoothing anywhere in the grading path (D10).
- IELTS marks misspellings wrong; so does iOMR. A silent auto-correction
  changes a wrong score into a right one and is the single most dangerous
  failure mode of the product.

## 2. Normalisation (comparison only, never the displayed literal)

- Lowercase, trimmed whitespace.
- **Trailing period** stripped from both literal and key before comparison
  (previously an open owner question — decided here; the UI always shows
  the literal as read).
- **UK/US variant tables** (e.g. colour/color, harbour/harbor) expand the
  *key* side only; a variant match is graded correct but displayed as the
  literal reading.
- Hyphenated keys: the literal must match the key or a listed variant
  exactly — hyphen-deletion typos are NOT auto-accepted (contrast-set
  evidence shows hyphenated edits are unreliable).
- Numbers: byte-exact match only. The contrast-set machinery is disabled
  for numeric answers (it is degenerate there — audit C-02.3).

## 3. Decision zones (product default: review-first)

| Zone | Meaning | Product default |
| --- | --- | --- |
| `AUTO_CONFIRMED` | literal matches key/variant AND teacher-forced likelihood beats the best alternative by the calibrated margin | **disabled at Phase 0** |
| `REVIEW` | anything else | **default for every handwriting item** |
| `AUTO_INCORRECT` | auto-marking a wrong answer | **disabled by default** |

The audit's corrected measurements (proper teacher forcing, 176 synthetic
crops, 2026-12-20): silent autocorrection **24.4% / 14.1% / 5.1%** at
margins 0.5 / 1.0 / 2.0, and **~33-42% of auto-accepted answers wrong**
(false discovery). The earlier "0% at margin ≥ 1" was a double-BOS scoring
bug (C-02). Bar 1 is **reopened**: auto-accept may only be enabled after a
real-writer risk–coverage study shows auto-accept precision ≥ 99.5% at
useful coverage. Until then the product is proud to be **review-first**:
~20 crops verified on one screen take 20-45 seconds of teacher time and
carry zero silent-corruption risk (audit §7.5).

- `AUTO_INCORRECT` additionally requires written-as-wrong evidence from
  scored candidates (the old `dLitKey >= 2` gate could never fire on
  accurately-read one-letter misspellings — backwards for the dominant
  IELTS failure mode).
- One new metric is tracked: `falseAutoIncorrectRate =
  P(AUTO_INCORRECT | written == key)` — wrongly failing a correct student
  is the most damaging classroom error. The old `falseAcceptRate`
  (same numerator as silent autocorrection over all crops) is retired as
  dataset-composition-dependent; `autoAcceptFalseDiscovery =
  P(written != key | AUTO_CORRECT)` replaces it.

## 3a. Bubbles: faint or partly erased pencil marks (D-40, provisional)

The sheet instruction is HB pencil only (D-39), but the bubble thresholds
were tuned on pen ink: a pixel is ink below 0.6 x local paper brightness and
a bubble counts as marked at fill >= 0.4 (FILL_MARKED_THRESHOLD). A light
pencil mark or a leftover erasure shadow often lands between those bands and
was silently recorded as a **confident blank**.

New rule: a bubble with fill >= FILL_FAINT_THRESHOLD (0.15) but below the
marked threshold is "faint or partly erased". It is **never** counted as
marked (no guessing) and never silently dropped: the question (or digit
column) goes to REVIEW, and the student's review screen shows a
"faint or partly erased" chip so the mark can be resolved deliberately.

The 0.15 boundary is provisional. Calibrate with real HB sheets and at
least three phones per docs/HB-CALIBRATION-PROTOCOL.md before treating the
band as stable; log light-mark, erasure and graphite-glare cases from the
Stage B print-photograph rounds against it.

## 4. Candidate set (Phase 1 grader)

Key + UK/US variants + the greedy literal + beam N-best hypotheses + edit-1
neighbours, ranked by a cheap pre-score; the current synthetic contrast set
(40 blind mutations of the key) is a spike tool, not the product design —
it misses substitution typos, rejects hyphen/digit strings, and never
scores what the model actually read (audit C-02.3).

## 5. Blank detection

`ink < 1%` over the whole crop is **wrong for real sheets**: a ruled box
(border + baseline) carries ~2-3% dark pixels at capture resolution
(audit C-02.4). The product blank gate = **excess ink above the printed
template**: compare against the pristine template render from the manifest
(or measure an inner ROI excluding border/baseline ± 1 mm bands) relative
to local paper white. Synthetic smoke data keeps the simple gate with a
comment.

## 6. Privacy boundary

- Name and college boxes are **never machine-read** (cropped for the
  teacher only).
- Identifiers (Student ID 7-digit, Section 3-digit grids) are read from
  shaded bubbles on-device by the bubble grader — never OCR'd.
- Handwriting samples collected for evaluation are governed by
  `docs/templates/consent-form.docx` (model-training use is a separate
  explicit opt-in).
