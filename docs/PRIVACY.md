# PRIVACY

Commitments that hold for both apps, stated so teachers and students can
rely on them. Two modes exist since v0.3 — the STUDENT mode commitments
are unchanged; TEACHER Mode adds a controlled, encrypted path described
in §12:

1. **No network exfiltration in student mode.** Photographs of answer
   sheets, handwritten text, crops, model outputs and marks never leave
   the device when a student scans their own paper. The student PWA has
   no backend for this flow; the desktop app exports files the teacher
   chooses to share.
2. **No telemetry, no analytics, no crash reporting, no remote config**
   anywhere in either app. No secrets or API keys exist in the codebase.
   The Teacher Mode relay is the one deliberate exception to "no network"
   and it carries CIPHERTEXT ONLY (§12) — it receives no telemetry and
   sends nothing back to the phone.
3. **Recognition is on-device.** The TrOCR-small ONNX model is downloaded once
   (size and progress shown before the first download) and cached; afterwards
   scanning works fully offline. A self-hosted model URL may be configured by
   the operator — that download is still a one-way fetch of model weights.
4. **Local storage is minimal.** Preferences, the model cache, imported key
   bundles, Teacher Mode pairing data (device key, token, relay URL) and
   the offline submission outbox, and nothing else, unless the user
   exports results. Both apps ship a **“Clear all local data”** action
   (clearing also removes pairing + outbox).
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
   and is shown only after the test. The **Scan QR** page embeds the key and
   the encrypted bundle in one URL so a phone camera can onboard the marking
   app in one scan — treat the printed page exactly like the Unlock QR page:
   hand it out for the test, keep it with the papers, destroy it after.
   **Limitation (D-41):** this offline fallback cannot fully protect the key —
   anyone holding the printed Scan QR page can recover the marking key. With
   `releaseGrades: "off"` the phone hides and never exports marks (readings
   only leave the device), but the key itself still travels inside the QR.
   The Teacher Mode relay (v0.3+) closes this gap: teacher scans are sent
   encrypted to the teacher's own desktop and the phone never holds a key.
8. **CSP.** Strict Content-Security-Policy on the PWA; `wasm-unsafe-eval` is
   allowed only where WebAssembly (ONNX runtime, zxing-wasm, OpenCV.js)
   requires it — justified in the architecture notes at Phase 3.
9. **Collected data stays local.** Handwriting collected under
   `docs/DATA-COLLECTION.md` for evaluation lives in `eval/private/`
   (gitignored), never committed, never published.

10. **The desktop connectivity check is manual and one-way.** "Check
    connection" (optional, teacher-initiated) sends a single no-cors request
    to the student app URL to verify it is reachable before the Scan QR is
    printed. No sheet, mark or key data is transmitted, ever.
11. **Shared photos carry no EXIF.** Any sample photo that leaves the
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

12. **Teacher Mode (v0.3, opt-in, D-42).** When the teacher chooses to
    scan a class stack with a paired phone:
    - **What is sent:** ENCRYPTED readings of each sheet (bubble
      selections, shaded digits, crops of handwritten answer boxes) and no
      answer key, no verdicts and no scores. The ciphertext is addressed to
      the teacher's own desktop key; the phone cannot read it back, and no
      one else can read it at all.
    - **The relay stores ciphertext only** and deletes each submission when
      the desktop confirms receipt (ack) or after 24 h, whichever comes
      first. It cannot decrypt, forge or replay submissions (device
      signatures are verified by the desktop; identity mismatches are
      rejected by both).
    - **Entry is device-bound** (D-43): a one-time, 2-minute, single-use
      pairing QR signed by the teacher's identity key; the phone then
      unlocks Teacher Mode with a passkey or a limited-attempt PIN, and
      locks after 5 minutes of inactivity. The desktop lists paired
      devices and can revoke any of them; revocation is immediate at the
      relay.
    - **One-time send consent on the phone (v0.3):** nothing is
      transmitted until the phone's Teacher Mode shows its send-consent
      message and the operator agrees. The card states, in three short
      steps: sheets are captured on the phone first; when the teacher
      agrees, each reading is encrypted to the desktop's key and sent
      through the relay server (the host is shown); the desktop
      decrypts, grades and saves the results, and the relay deletes its
      copy once the desktop confirms receipt or after 24 hours at the
      latest. The consent is remembered per relay destination (a new
      destination asks again); scans made before agreeing stay in the
      on-device outbox only — "Sending is paused … Nothing leaves this
      device before that." — and sending then runs automatically until
      the queue is empty. The exact strings (EN + MSA Arabic) are
      recorded for approval in `docs/i18n-AR-REVIEW.md` §7.
    - **Students are told too (v0.3):** `docs/STUDENT-CONSENT.md` is a
      one-page bilingual (EN/AR) notice and consent form covering what
      is collected, why, where it is processed (including outside
      Oman), how long it is kept on the relay and on the teacher's
      computer, who sees it, how to refuse or withdraw, and the
      alternative for refusers (hand marking). It is a DRAFT for review
      by SQU's data protection contact; only dummy students are used
      until the owner confirms it is approved.
    - **The relay itself is locked down (v0.3):** pairing (pair-start)
      requires an owner-issued **enrolment code** (server-side
      `IOMR_RELAY_ENROLMENT_CODE`, entered once in the desktop's
      Teacher Mode settings); pair-start, pair-claim and submit are
      rate-limited; request bodies are capped at 2 MB; internal error
      messages are never returned to callers; and CORS is restricted to
      the three real Tauri webview origins plus localhost development
      (no wildcard).
    - **Storage adapter (chosen, awaiting owner configuration):** the
      production adapter is **Upstash Redis (free tier), database
      region ap-south-1 (Mumbai), Vercel function pinned to bom1** —
      native TTLs enforce every lifetime: pairings 2 minutes,
      submissions 24 hours, desktop tokens and device records **30
      days** (after 30 days the desktop re-pairs with a fresh QR).
      Until the owner sets the credentials, production pair-starts are
      refused (503) and nothing can leak. The deployment steps are in
      `docs/VERCEL-DEPLOY.md`.
    - **No lost submissions, no silent retention:** the relay
      redelivers every unacknowledged submission until the desktop
      confirms it stored the result (ack deletes it, scoped to the
      caller's pairing only) or the 24-hour TTL expires — a restart or
      a dropped connection cannot lose a scan, and nothing lingers
      after receipt.
    - **Duplicates are kept, not overwritten:** if a student AND the
      teacher submit for the same Student ID, both results are stored and
      the teacher's scan is marked primary.
