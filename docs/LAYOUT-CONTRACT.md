# LAYOUT CONTRACT

Normative geometry rules for every iOMR sheet. Enforced at build time by
`check_layout()` in `eval/spikes/0.4-layout/build_sheet.py` (fixture v3) and
in CI by `scripts/lint_layout.py` over both paper formats. Physical
print-and-photograph confirmation of the quiet-zone rules is a **Stage B
gate** (3-phone protocol), not assumed.

This file exists because the external audit (H-08.1) found the contract
referenced but never committed. Phase 1 moves `computeLayout(pageFormat)`
into `packages/omr-schema` (TypeScript, shared with the PWA); the Python
fixture then consumes the exported manifest instead of owning geometry.

## 1. Page and units

- Absolute millimetres, origin top-left. A4 = 210×297, US Letter =
  215.9×279.4 (ISO 216 / ANSI Y14.1). One `computeLayout(pageFormat)`
  produces the whole layout — vertical positions derive from page height
  (the audit showed fixed absolute positions overflow Letter by 3.6 mm).
- The renderer never recomputes geometry (D3): Typst receives literal
  `dx/dy` values; the browser scanner consumes the same manifest JSON.

## 2. Fiducial markers

- Four corner ArUco markers, dictionary **ARUCO_MIP_36h12**, black square
  exactly **16.0 mm**, inset **12.0 mm**, corner ids `[0, 1, 2, 3]`
  (TL, TR, BR, BL). Marker ids recover sheet orientation for free.
- Drawn as **vector** rects from the dictionary bit matrix (never raster
  PNGs — no resampling; bit 1 = white cell, black square = manifest side).
  Matrix cross-checked cv2 ↔ js-aruco2 1:1 (`s9_check.py`).
- Quiet zone: text, boxes and the QR keep **≥ 4 mm** white around every
  marker. The question-bubble grid intentionally sits **1.9 mm** from the
  marker edge (measured safe in spikes 0.2/0.4; real-photo confirmation in
  Stage B may tighten this).
- Dictionary identity travels in the QR `dictionaryCode` byte — the scanner
  must verify `manifest.dictionary === detectorDictionary` before detecting.

## 3. Bubbles and grids

- Bubble diameter **4.2 mm** (r = 2.1); horizontal pitch **≥ 7.0 mm**;
  vertical pitch **≥ 5.8 mm** (A4 uses 6.5; Letter compresses to 5.8/5.9).
- Measurement window = centre ± 1.6 r = **± 3.36 mm**: **no other ink**
  (labels, borders, write-boxes, column headers) may enter a bubble's
  window. Row labels sit ≥ 6 mm left of the grid origin, vertically
  centered via fixed-size box `align(center + horizon)`.
- Option columns carry **A B C D labels** centered over each column — a
  form without them is unusable (audit C-03) and fails the linter. All
  label ink (column headers, A-D, digit row labels, question numbers)
  lives in the manifest as `labelBoxes` and is rendered FROM the manifest,
  so the linter and the renderer share one geometry (review pass 2).
- Inner fill disc sampled by the grader: **0.7 r**.
- Digit grids (Student ID 7, Section 3): per digit position a 5×5 mm
  write-box at the top, digits 0-9 as shaded rows below; grader rule: 0 or
  ≥ 2 shaded digits in a position ⇒ uncertain ⇒ review, never guessed.

## 4. Text, boxes and margins

- Every printed element keeps **≥ 6 mm** printer margin (audit C-03:
  4.4 mm footers clip on common office printers).
- Instructions must state: fill convention ("Use an HB pencil only. Write
  your name and college in BLOCK CAPITALS. To change an answer, erase it
  completely." — layout v6 wording, D-39; supersedes the earlier pen
  convention), which items are bubbles vs handwritten boxes, and the
  word-limit convention for write-in answers
  ("NO MORE THAN TWO WORDS AND/OR A NUMBER").
- Each digit write-box is horizontally centred on its bubble column
  (box centre = bubble cx) so the shaded digit sits directly under the
  square the student wrote in.
- Footer (D-22): "Created by Dr. Waleed Mandour, 2026." on the line before
  "Not affiliated with or endorsed by IELTS, the British Council, IDP or
  Cambridge.", 6.5 pt, starting at x ≥ 34 mm.

## 5. QR code

- Manifest `qr.rect` = **symbol bounds only**; the quiet zone (≥ 4 modules)
  is page whitespace around it — never drawn inside the rect.
- Payload: compact **24-byte binary** (revised D-7, audit C-06):
  `u8 schemaVersion | u16 templateId (BE) | u8 dictionaryCode | 16-byte
  layoutHash prefix (128-bit) | u32 reserved` → QR version 2 at 25 mm
  (module pitch ~1.0 mm ≈ 11.8 px at 300 dpi). The old ≤ 1,200 B budget
  produced QR v29 (0.177 mm pitch) and decoded 0/20 at capture gates.
  Unlock QR: ≤ 50 B byte-mode (32 B key + ids), never hex strings.
- `dictionaryCode` registry: 1 = ARUCO_MIP_36h12.
- layoutHash = SHA-256 over canonical JSON of the manifest. Known
  limitation (audit H-01.5): Python/JS/Rust float formatting can diverge —
  Phase 1 migrates to RFC 8785 (JCS) + integer micrometres and adds
  cross-language test vectors. Truncation to 128 bits is deliberate.

## 6. Documents

- Typst output: `#set document(title, author)`, `#set text(lang: "en")`,
  compiled with `pdf_standards = ["ua-1"]`. Measured on typst-py 0.15.2:
  `alt: none` does **not** satisfy UA-1 (still "missing alt text"); every
  image carries a short descriptive `alt` string. veraPDF validation is a
  Phase 1 CI gate (audit H-07).
- Fonts are vendored in `assets/fonts/` (Liberation, SIL OFL 1.1) so PDF
  bytes stay deterministic across machines.

## 7. Linter checklist (CI)

`scripts/lint_layout.py --formats A4,Letter` runs `check_layout()` on both
papers: page bounds with margins, fiducial quiet zones, bubble-window
clearance, digit-write-box clearance, QR symbol bounds, and label-ink vs
bubble-window clearance (rule 5 — added in the review pass; it caught a
real header/window graze on A4 during development). Planned addition:
PyMuPDF extraction of the rendered PDF's actual text bboxes so *glyph* ink,
not just manifest rectangles, is checked.
