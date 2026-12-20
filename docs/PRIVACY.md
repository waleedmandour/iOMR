# PRIVACY

Commitments that hold for both apps (v1 scope), stated so teachers and
students can rely on them:

1. **No network exfiltration.** Photographs of answer sheets, handwritten
   text, crops, model outputs and marks never leave the device. The student
   PWA has no backend; the desktop app exports files the teacher chooses to
   share.
2. **No telemetry, no analytics, no crash reporting, no remote config**
   anywhere in either app. No secrets or API keys exist in the codebase.
3. **Recognition is on-device.** The TrOCR-small ONNX model is downloaded once
   (size and progress shown before the first download) and cached; afterwards
   scanning works fully offline. A self-hosted model URL may be configured by
   the operator — that download is still a one-way fetch of model weights.
4. **Local storage is minimal.** Preferences, the model cache, imported key
   bundles and nothing else, unless the user exports results. Both apps ship a
   **“Clear all local data”** action.
5. **Handwritten free-text is never machine-read.** The candidate **name**
   and **college** boxes are cropped for the teacher’s eyes only; the
   recogniser never sees them.
6. **Identifiers are read on-device and stay local.** The **Student ID**
   (7 digits) and **Section** (3 digits) shaded grids are machine-read so a
   scan can be matched to a student; they exist only in local result data
   and local exports, and an ambiguous grid goes to review rather than
   being guessed.
7. **Answer keys are encrypted at rest and in transit.** The `.omrkey` bundle is
   AES-GCM encrypted with a random 256-bit key; the Unlock QR carries the key
   and is shown only after the test.
8. **CSP.** Strict Content-Security-Policy on the PWA; `wasm-unsafe-eval` is
   allowed only where WebAssembly (ONNX runtime, zxing-wasm, OpenCV.js)
   requires it — justified in the architecture notes at Phase 3.
9. **Collected data stays local.** Handwriting collected under
   `docs/DATA-COLLECTION.md` for evaluation lives in `eval/private/`
   (gitignored), never committed, never published.

10. **Shared photos carry no EXIF.** Any sample photo that leaves the
    organiser's device (protocol share folders) is re-encoded without
    EXIF/IPTC/XMP first — phone JPEGs often embed GPS coordinates; a
    pre-share check asserts zero GPS tags.
11. **Secrets hygiene.** No secrets in HEAD; gitleaks runs in CI. History
    note: the initial commit once contained a `.env` with a local
    `file:` SQLite path (no credentials, verified redacted 2026-12-20) —
    no rotation was needed, and GitHub secret scanning + push protection
    are enabled on the repository.

Student-side marking is **formative practice** — not tamper-proof and not an
official score. Official IELTS scoring is unaffected by this project.
