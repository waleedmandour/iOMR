# Spike 0.3 — Print & Photograph Protocol (owner actions)

Goal: measure real camera capture on **three phones** (iPhone, Android,
budget Android) against the px/mm gates (≥ 8 px/mm for bubbles, ≥ 11.8 px/mm
for handwriting) and the marker-finding rate (≥ 98 %).

You need: a printer (A4), the calibration sheet PDF, the capture test page,
~15 minutes per phone.

## 1. Print the calibration sheet

1. Print `calibration-sheet.pdf` on plain white A4 at **100 % scale**
   (printer dialog: "Actual size" / 100 % — never "Fit to page").
   Laser or good inkjet both fine; black-and-white is fine.
2. Optional fidelity check: measure the 100 mm reference square with a ruler
   and note any deviation (e.g. "99 × 100 mm — printer scales 99 %"). If it
   deviates more than 2 %, reprint with scaling corrected.

## 2. Open the capture test page on each phone

`capture-test-page.html` is a single self-contained file — no install, no
network. Two ways to open it:

- **Easiest:** host it anywhere over HTTPS (GitHub Pages / Netlify drop /
  `npx serve` + a tunnel) and open the link on the phone. The camera check
  works over HTTPS.
- **Offline:** copy the file to the phone and open it from Files; the photo
  check (section 2 on the page) works without a secure context — only the
  optional live-camera check needs HTTPS/localhost.

## 3. Photograph (repeat per phone, 3 shots each)

Good, even light; avoid glare and hard shadows; hold the phone parallel to
the sheet.

| Shot | Framing | Purpose |
| --- | --- | --- |
| A | Sheet fills the frame, all 4 squares visible, comfortable distance | the normal scan case |
| B | Closer (sheet overfills frame, corners still in) | best-case px/mm |
| C | Further away (sheet ~60 % of frame) | worst case — expect gate failures here |

After each shot, the page shows the marker overlay and the verdict
(bubble / handwriting gate PASS/FAIL). Check that the four green circles sit
on the four corner squares — that confirms the ids matched.

## 4. Send back the reports

Tap **Download report** after each shot (3 files per phone, 9 total) and
send them with the phone model names. The JSON contains only camera
capabilities and measured px/mm — no image data. If you can also share one
sample photo per phone, that helps the Phase 1 hard-set (kept in
`eval/private/`, never committed).

## 5. What we measure from your numbers

- Marker-finding rate per phone (bar: ≥ 98 % — shots A and B should all find 4/4).
- px/mm per phone at framing A (bar: ≥ 8 px/mm bubbles, ≥ 11.8 px/mm handwriting).
- ImageCapture availability + takePhoto resolution per phone (feeds the
  capture-path decision: `takePhoto` vs `capture=environment` file input).
- EXIF orientation handling (the page reports the decoded dimensions).

Enter the numbers in `docs/SPIKE-REPORT.md` § 0.3 table when replying, or
just attach the JSON files and the report will be updated.
