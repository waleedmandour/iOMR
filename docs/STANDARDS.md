# STANDARDS — how iOMR aligns with global standards

iOMR produces **practice** answer sheets in the conventions candidates meet
on real IELTS-style paper tests, so that practice transfers to the real
exam room. This document maps every design choice to the standard or
published convention it follows, and states plainly where no formal
standard exists. Nothing here reproduces official test content or
branding, and no affiliation with IELTS, the British Council, IDP or
Cambridge is claimed (see § 8).

## 1. Paper, print and marks (OMR form conventions)

There is **no dedicated ISO standard for OMR form layout** — commercial
OMR (Scantron-style) forms follow vendor and industry conventions. iOMR
therefore fixes its own measured contract (docs/LAYOUT-CONTRACT scope,
validated in spike 0.4) inside the adjacent standards:

| Aspect | iOMR choice | Anchor |
| --- | --- | --- |
| Page size | A4 default, US Letter option | ISO 216 (A-series); US Letter per ANSI/ASME Y14.1 |
| Print scale | Always 100 % / "actual size"; scaling detection via printed fiducials | OMR industry practice (any rescaling breaks mark geometry) |
| Bubble diameter | 4.2 mm (inner measuring disc 70 % radius) | inside the 3.2-5 mm range of common OMR forms; validated readable at ≥ 8 px/mm phone photos |
| Bubble pitch | ≥ 7 mm horizontal, ≥ 6.5 mm vertical | industry practice; prevents stray-mark coupling between positions |
| Filled mark | "Use an HB pencil only. Fill ONE bubble completely per question. To change an answer, erase it completely" printed on every sheet (D-25 superseded by D-39: HB pencil only, owner decision 2026-12) | school/OMR practice-test convention; the grader now also flags faint or partly erased pencil marks for review (D-40, provisional thresholds — see docs/HB-CALIBRATION-PROTOCOL.md) |
| Corrections | Write-in areas: cross out with a single line, write beside — matching the official convention; bubbles have no correction convention (re-scan the sheet) | see § 5 |
| Colour independence | No decoration may rely on colour; B/W photocopy survivability **measured**: filled/empty separation ≈ 1.00 at binarisation thresholds 120-210 (spike 0.4). (Traditional OMR "drop-out inks" are not used because we target phone cameras, not infrared OMR scanners.) | spike 0.4 measurements |
| Quiet zones | ≥ 4 mm white around fiducials; QR quiet zone ≥ 4 modules | QR: ISO/IEC 18004 |

## 2. Machine-readable codes

| Code | Standard | iOMR usage |
| --- | --- | --- |
| QR Code | **ISO/IEC 18004:2024** (the 2015 edition is withdrawn; ECC level M; quiet zone ≥ 4 modules of page whitespace, symbol-only bounds in the manifest) | template QR = 24-byte binary payload → version 2, ~1.0 mm module pitch at 25 mm (revised D-24: the old ≤ 1,200 B budget produced QR v29 at 0.177 mm pitch and decoded 0/20 at capture gates); Unlock QR ≤ 50 B byte-mode |
| ArUco fiducial markers | no ISO standard exists (academic marker family, Garrido-Jurado et al. 2014) | 4 corner markers, ARUCO_MIP_36h12 @ 16 mm; detection validated empirically: 100 % on realistic-augmented synthetic scenes (spike 0.2); owner print-and-photograph round confirms on real cameras |

## 3. Documents and accessibility

| Aspect | Standard | iOMR usage |
| --- | --- | --- |
| Tagged PDF | **PDF/UA-1, ISO 14289-1** | every generator compiles with `pdf_standards=["ua-1"]` (2026-12-20: measured — needs document title/author/lang and descriptive `alt` strings; `alt: none` does NOT satisfy UA-1 on typst-py 0.15.2); decorative graphics stay out of the reading order; veraPDF validation lands in CI at Phase 1 |
| App accessibility | **WCAG 2.2 AA** (W3C Recommendation; adds target size, dragging movements, focus-not-obscured — all relevant to the review UI) | both apps: keyboard access, focus order, contrast, labels (D-29) |
| Deterministic PDF | (no ISO standard; reproducible-build practice) | fixed creation timestamp → byte-identical output, measured in spike 0.4 |

## 4. Data, interchange and cryptography

| Aspect | Standard / practice | iOMR usage |
| --- | --- | --- |
| Result export | CSV per **RFC 4180** (quoting, CRLF), JSON per **RFC 8259** | teacher/student exports (Phase 4) |
| Timestamps | **ISO 8601 / RFC 3339** (UTC stored) | scan events, exports, logs |
| Encoding | UTF-8 everywhere | all files and exports |
| Key bundle encryption | **AES-GCM** per **NIST SP 800-38D** (GCM) and **RFC 5116** (AEAD interface); 256-bit keys per **FIPS 197 / SP 800-133**; keys from a CSPRNG per **RFC 4086** | `.omrkey` bundle + Unlock QR (D8); one WebCrypto implementation in omr-schema |
| Hashing | SHA-256 (**FIPS 180-4**) | layout hash over the canonical manifest |

## 5. IELTS answer-sheet conventions (one template among several)

**Market reality (D-25).** IELTS announced on 2026-03-05: "from mid-2026,
we will no longer offer IELTS as a paper-based test. All IELTS tests will
be delivered on computer. Exact timelines will vary by market"
(ielts.org/news-and-insights/updates-to-ielts-test-delivery; a
"Writing on Paper" handwriting option remains in selected markets, and
paper results stay valid for their two-year period). iOMR is therefore a
general offline paper-assessment generator (D-25); the conventions below
are kept for the **IELTS-style spelling/short-answer practice template**
and for any institution that still runs paper assessments.

The conventions are candidate-facing practices of the official
Listening/Reading answer sheet, confirmed against public candidate guides
(opened 2026-12-20: oneielts.com/ielts/answer-sheet, which reproduces the
official sheet's fields and instructions):

| Official convention | iOMR practice sheet |
| --- | --- |
| Candidate name **hand-written in block capitals** (never machine-read) | same: name write-in box; cropped for the teacher, never recognised (D10/PRIVACY) |
| Candidate number **written in boxes AND shaded digit-by-digit in a 0-9 grid** | same convention, scaled to the institution: **Student ID 7-digit grid** and **Section 3-digit grid** — digits written in boxes beside the grid, then shaded (new D13) |
| Test date shaded day/month/year | supported as an optional shaded grid (template option) |
| Answers on numbered lines 1-40, one per line | official sheets use *written lines*; iOMR's bubble grids and handwritten short-text boxes are a **deliberate design choice for automated practice marking** (stated in README), matching the master prompt's spec |
| Spelling counts: a misspelled word scores zero | enforced by design: recognition is literal, no spell-correction in the grading path (D10); UK/US variant table expands keys only, never recognition output |
| "Use an HB pencil only; fill completely; erase fully to change an answer" | same instruction printed on every sheet (layout v6) |
| One A4 page per paper, two-column 1-20 / 21-40 | same two-column arrangement for 40-question sheets |

Boundary: iOMR does **not** reproduce the official sheet's layout, content,
examiner panels or branding; band outputs are labelled **"Estimate"** from
editable tables (IELTS publishes only anchor marks).

## 6. Identifier handling (Student ID / Section) — validation rules

Digit grids follow the shaded-number convention with machine-checkable
integrity (Phase 1, omr-schema grader):

- exactly one shaded digit per position expected; 0 marks or ≥ 2 marks in a
  position ⇒ position **uncertain** ⇒ whole identifier goes to review (never
  guessed);
- Student ID validated as exactly 7 digits, Section as 1-3 digits as
  configured; identifiers are carried on results exports and used only for
  matching a scan to a student;
- privacy: identifiers are read **on-device** and stay local (PRIVACY.md);
  name and college are never machine-read.

## 7. Software engineering standards (repo hygiene)

Semantic versioning once packages exist; Conventional Commits (already in
use); MIT licence (OSI-approved) with third-party notices (LICENSES.md);
no secrets/telemetry in the codebase (PRIVACY.md); strict TypeScript;
WCAG-tested UI; reproducible PDF builds.

## 8. Trademark and affiliation

"IELTS" is a registered trademark of its respective owners (British
Council, IDP: IELTS Australia, Cambridge Assessment English). iOMR is an
independent practice tool: every generated sheet and the README carry
**"Created by Dr. Waleed Mandour, 2026."** followed by **"Not affiliated
with or endorsed by IELTS, the British Council, IDP or Cambridge."** No
official content, branding or band-score claims beyond the labelled
estimate are used.

## 9. Known gaps (honesty)

- No public standard defines OMR form geometry — our contract is measured
  and validated (spikes 0.2/0.4) rather than standardised.
- Real IELTS score conversion is not published as a standard; only anchor
  marks are official. Tables stay editable JSON with anchor unit tests.
- PDF/UA-1 compiles on every generator (2026-12-20, measured); independent
  veraPDF validation lands in CI at Phase 1.
- The bubble grid's 1.9 mm fiducial gap and fill-threshold behaviour under
  real cameras/pens are confirmed by the Stage B print-photograph rounds.

## 10. Change log

- 2026-12-20 (audit session): ISO/IEC 18004 citation updated to the 2024
  edition; PDF/UA-1 claim corrected to "compiles with pdf_standards" (with
  the measured `alt` requirements); WCAG target raised to 2.2 AA; QR budget
  revised to the 24-byte binary payload; pen wording unified with the sheet
  instructions; § 5 reframed around the paper-IELTS sunset (D-25); fill
  simulation made realistic (no more tautological separation).
