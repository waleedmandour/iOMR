# DATA-COLLECTION — handwriting samples for evaluation

This document defines how the project collects the real handwriting it needs
to measure the recogniser (spike 0.1 and Phase 4 tuning). **No student data
is ever committed or published.** Everything collected lives in
`eval/private/`, which is gitignored.
   - Before any photo enters a share folder it must pass
     `python3 scripts/strip-exif.py --check <files>` (zero GPS tags; strip
     re-encodes without EXIF/IPTC/XMP). Phone JPEGs commonly embed home or
     school GPS coordinates.

## What we need (from the master prompt)

- At least **15 different writers**, about **20 words each**.
- A mix of **cursive and print** handwriting (record which per writer).
- **Correct spellings, deliberate one-letter misspellings, and messy words**
  (the sheet's blur/scan conditions add "messy" naturally).
- Labels record **what was ACTUALLY written**, including misspellings.

## Kit (all generated, in the repo)

| File | Purpose |
| --- | --- |
| `eval/spikes/0.1-recognizer/collection-sheet.pdf` | 2 printable pages, 20 numbered boxes; the target word is printed beside each box, including deliberate misspellings — the writer copies exactly what is shown, so labels are unambiguous |
| `eval/spikes/0.1-recognizer/collection-words.json` | machine-readable word list (index, shown word, note) → becomes the label file |
| `download/consent-form.docx` (also `docs/templates/`) | participant consent form, one per writer; includes the optional public-dataset consent as a separate tick-box |

## Protocol

1. **Consent first.** Every writer (or a parent/guardian if under 18) signs
   the consent form *before* writing. File the signed forms with the
   organiser; never scan them into the repo.
2. **Writer code.** Assign a code (W01, W02, …) and write it on the sheet.
   The code is the only link between samples and a person; keep any
   code→name mapping offline with the organiser.
3. **Writing conditions.** Normal pen or pencil, normal paper, no time
   pressure. Mark the sheet with the writer's hand style (print/cursive).
   For "messy" coverage, some writers can be asked to write a second sheet
   on a bumpy surface or with a blunt pencil — note the condition.
4. **Capture.** Photograph each page straight-on in even light (the spike
   0.3 capture page can verify ≥ 11.8 px/mm before collecting). One folder
   per writer: `eval/private/W01/page1.jpg`, `page2.jpg` + a copy of
   `collection-words.json` (labels are identical for every writer because
   every writer copies the same printed words).
5. **Quality gate.** Re-photograph if the capture page reports < 11.8 px/mm
   or any corner square is missing.
6. **Storage discipline.** `eval/private/` stays out of git (checked in
   `.gitignore`). Backups, if any, are the organiser's local copies. When a
   writer withdraws (see the consent form), delete their folder and note the
   withdrawal against their writer code.

## Ethics and licensing obligations (owner)

- If you are collecting as part of research at a school or institution,
  **check your institution's research-ethics requirements** before collecting
  (the consent form is a template, not legal advice).
- Writer data is **never** committed, pushed, or attached to issues.
- If a custom recognition model is ever trained on the collected samples and
  redistributed, check the consent scope first (public sharing is opt-in via
  the second tick-box) and the licence of any public dataset mixed in.
- Public datasets used for the HANDWRITING POLICY fallback must have their
  licences recorded in `docs/LICENSES.md` before use.
