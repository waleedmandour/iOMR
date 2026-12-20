# STATUS

Updated: 2026-12-20 (third owner session — external audit response; STOP
GATE 1 re-opened, P0 fixes landed, physical-evidence rounds are next)

## Done (third owner session, 2026-12-20 — audit response)

An independent audit of all 59 tracked files confirmed fatal defects in
three headline results plus strategic risks. Response, all landed and
re-measured:

- **Capture page unbroken (C-01):** stray `});` removed; detector cached;
  honest report fields (search SHORT edge); `build-page.js` now runs a
  `vm.Script` syntax check on every inline script — the failure class is
  caught by the build. Validated end-to-end again on the simulated photo.
- **Recognizer scoring fixed (C-02):** proper teacher forcing ([BOS, …ids] →
  […ids, EOS], pad id 1, max-shifted logsumexp); metrics redefined
  (auto-accept false discovery, false-auto-incorrect rate); zone gate
  `dLitKey ≥ 1`; broken synthetic pairs fixed + assertion. Honest numbers:
  silent autocorrection 24.4/14.1/5.1 % at margins 0.5/1/2; ~40 % of
  auto-accepts wrong → **review-first default (D-26)**; bar 1 re-opened.
- **Downloader reproducible (C-05):** pinned HF commit SHA, tokenizer.json +
  generation_config.json included, SHA-256 manifest written and verified at
  harness start. Clean-machine run now works end to end.
- **Marker math fixed (C-04):** `analyze.py` edge pairing corrected;
  same-data before/after on a fresh 960-scene run: 2.639 % → 0.018 %
  (non-perspective median 0.015 %); `detect.js` fails loudly on detector
  crashes; `export_dicts.js` regenerates the js dictionary export from a
  clean checkout.
- **S-9 record corrected (H-03):** own reproduction shows cv2 ↔ js-aruco2
  bit matrices match 1:1 for ids 0-3 in both dictionaries, bit 1 = white in
  both (`s9_check.py`); real hazard = cross-dictionary false ids, mitigated
  by expected-ids + expected-corners + QR `dictionaryCode`.
- **Sheet rebuilt as fixture v3 (C-03/H-01/H-02/C-06):** A-D option labels;
  41-42 explained with the word-limit convention; ID/Section labels clear
  of the name box; ≥ 6 mm printer margins; vector markers + vector QR;
  **24-byte binary QR payload → QR v2** (1.0 mm pitch; the old 1,200 B
  budget was QR v29 and undecodable at gates); A4 **and** US Letter
  parameterised layouts; build-time layout linter (it caught a real
  collision during development). Round trip: 260/260 bubbles ≤ 0.089 mm on
  both papers; QR 625/625 module-exact; realistic-fill simulation replaces
  the tautological solid-disc separation.
- **PDF/UA-1 (H-07):** all three Typst generators compile with
  `pdf_standards=["ua-1"]` (document title/author/lang + descriptive alt;
  measured: `alt: none` does not satisfy UA-1 on typst-py 0.15.2). veraPDF
  in CI at Phase 1.
- **Consent form (H-06):** keepNext headings, retention period, withdrawal
  channel, explicit model-training opt-in clause, D-22 footer pair,
  canonical output to `docs/templates/` (CLI-overridable path); DOCX/PDF
  regenerated together; postcheck clean.
- **Strategy (C-07) and licensing (C-08):** README/STANDARDS repositioned —
  general offline paper-assessment generator, IELTS-style as one template,
  with the official paper-IELTS sunset quote; TrOCR/IAM provenance recorded
  in LICENSES.md with the non-commercial boundary (D-30).
- **Portability & hygiene (H-05/H-08):** `collect.py` path-free + workload
  corrected (260 bubbles/2 boxes vs product 20-box target); package.json →
  MIT + private + real test scripts + exact pins; `eval/requirements-lock.txt`
  (actual installed versions); Liberation fonts vendored in `assets/fonts/`;
  stale long-edge comments/keys renamed; S-3 annotated; README `tools/`
  removed; `download/README.md` explains the delivery folder; PRIVACY
  numbering fixed + EXIF + secrets-history notes; ISO/IEC 18004:2024
  citation; CI workflow added (below).
- **Specs committed (H-08.1):** `docs/LAYOUT-CONTRACT.md` and
  `docs/HANDWRITING-POLICY.md` are now normative files in the repo;
  D1-D19 provenance summarised in DECISIONS.md.

## Done (second owner session, 2026-12-20)

- Standards alignment doc (`docs/STANDARDS.md`), iOMR rename (D-20),
  student header block decided + implemented (D-21), attribution footer
  (D-22), repository published (github.com/waleedmandour/iOMR, MIT).

## Done (first session, 2026-12-20)

- Dependency verification (Rule 1) with raw registry payloads; TrOCR-small
  q8 cached offline (63.61 MB + 4.5 MB tokenizer); spikes 0.1-0.5 built and
  measured (recogniser harness + zones, 960-scene marker sweep, capture
  kit, layout round trip, size/speed consolidation); STOP GATE 1 reached
  pending owner review.

## Next (Stage A remainder → Stage B)

1. CI hardening: gitleaks over full history; Playwright page-level smoke
   test for the capture page; veraPDF in CI; branch protection on `main`;
   commit author identity for owner push.
2. Realistic camera simulator upgrade for the marker corpus (desk
   backgrounds, true projection, lens distortion) before citing harsh-matrix
   rates.
3. **Owner physical rounds (Stage B):** 3-phone capture protocol with the
   FIXED page; print + photocopy bubble ROC with real pens (fills, double
   marks, cross-outs); ≥ 15-writer handwriting collection with the revised
   non-priming collection sheet and consent form; EXIF stripping on any
   shared samples.
4. Phase 1 build: `packages/omr-schema` (computeLayout in TypeScript,
   RFC 8785 canonical hash + integer micrometres + cross-language vectors,
   pure grader with property tests, CSV-injection-safe exports, AES-GCM +
   Ed25519 per D-27), desktop Tauri app, PWA with review-first UX.
