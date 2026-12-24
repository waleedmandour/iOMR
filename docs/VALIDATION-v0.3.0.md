# VALIDATION — v0.3.0 (Teacher Mode, deployed relay)

Everything that cannot be automated honestly is written here as a
physical checklist with **blank result columns for the owner**. No
physical test has been marked passed by the author; "Pass mark" is the
acceptance criterion for the final `desktop-v0.3.0` tag.

Run the automated part first, on a **preview deployment** (never main):
the relay must be configured per `docs/VERCEL-DEPLOY.md` (Upstash Mumbai
+ env vars + enrolment code).

## 0. Automated checks (already run in CI / locally — owner re-runs)

| # | Check | Command | Result (owner) |
| --- | --- | --- | --- |
| 0.1 | Unit tests (schema, render, pwa, desktop) | `corepack pnpm -r test` | ______ |
| 0.2 | Typecheck both apps | `corepack pnpm -r typecheck` | ______ |
| 0.3 | Production builds (pwa + desktop) | `corepack pnpm --filter @iomr/pwa build && corepack pnpm --filter @iomr/desktop build` | ______ |
| 0.4 | Relay unit + contract tests (both storage adapters) | `corepack pnpm --filter @iomr/pwa vitest run test/relay-core.test.ts test/relay-store-contract.test.ts test/relay-http.test.ts test/relay-entry.test.ts` | ______ |
| 0.5 | Teacher Mode e2e (desktop ↔ phone ↔ local relay) | `corepack pnpm --filter @iomr/desktop build && corepack pnpm --filter @iomr/desktop test:e2e:teacher` | ______ |
| 0.6 | Preview function alive | `curl -s -X POST https://<preview-host>/api/relay -H 'Content-Type: application/json' -d '{"op":"none"}'` → HTTP 400 `unknown-op`. NOTE: the author's probe of the auto-preview (2026-12-24) was answered by Vercel **Deployment Protection** (HTTP 401 `Protected by Vercel Authentication`) before reaching the function — either disable SSO protection for preview deployments (Vercel → Settings → Deployment Protection) or send a bypass header: `-H "x-vercel-protection-bypass: <token>"` from Settings → Deployment Protection → Bypass Token. | ______ |
| 0.7 | Fail closed before env vars | same host, `{"op":"pair-start",...}` → HTTP 503 | ______ |
| 0.8 | CORS preflight (allowed) | `curl -s -D - -o /dev/null -X OPTIONS https://<preview-host>/api/relay -H 'Origin: tauri://localhost' -H 'Access-Control-Request-Method: POST'` → 204 + `access-control-allow-origin: tauri://localhost` | ______ |
| 0.9 | CORS preflight (blocked) | same with `Origin: https://evil.example` → **no** `access-control-allow-origin` header | ______ |
| 0.10 | Enrolment gate | after env vars: `pair-start` with wrong `enrolment` → 403 `enrolment-required` | ______ |
| 0.11 | Rate limit | 11 rapid `pair-start` calls from one IP → 11th is 429 | ______ |
| 0.12 | Function region | deployment log shows the relay function in `bom1` (Mumbai) | ______ |

## 1. Installed desktop app pairs with the preview relay (per OS available)

The **installed** app (from the GitHub release build), not the dev
server. Repeat the whole row per OS.

| OS (version) | Installer used | Pairing QR shown | Phone claimed | Scan arrived on dashboard | Revoked device refused | Result (pass/fail + notes) |
| --- | --- | --- | --- | --- | --- | ______ |
| Windows (____) | ______ | ______ | ______ | ______ | ______ | ______ |
| macOS (____) | ______ | ______ | ______ | ______ | ______ | ______ |
| Linux (____) | ______ | ______ | ______ | ______ | ______ | ______ |

## 2. Phones: iPhone + a low-cost Android, Wi-Fi AND mobile data

| Device | OS version | Campus Wi-Fi | Mobile data | Consent card shown once | Sends complete | Result |
| --- | --- | --- | --- | --- | --- | --- |
| iPhone ____ | ______ | ______ | ______ | ______ | ______ | ______ |
| Android ____ | ______ | ______ | ______ | ______ | ______ | ______ |

## 3. 30 sheets in a row

| Measure | Expected | Actual (owner) |
| --- | --- | --- |
| Sheets captured | 30 | ______ |
| Duplicates rejected | 0 false duplicates | ______ |
| Received on desktop | 30 (received counter = 30) | ______ |
| Duplicated results in dashboard | 0 | ______ |
| Lost submissions (poll/ack audit) | 0 | ______ |
| Relay leftovers after ack (`curl` poll → empty) | 0 | ______ |

## 4. Desktop closed mid-transfer and reopened

| Step | Expected | Actual (owner) |
| --- | --- | --- |
| Send 10 sheets, force-quit the desktop after ~5 received | app closes cleanly | ______ |
| Reopen, resume receiving (same pairing) | remaining submissions redelivered | ______ |
| Dashboard duplicates | 0 (idempotent store) | ______ |
| Relay still holds only the unacked ones | yes | ______ |

## 5. Scan offline, then reconnect

| Step | Expected | Actual (owner) |
| --- | --- | --- |
| Airplane mode, scan 5 sheets | queued on phone, "Sending is paused" state visible | ______ |
| Consent never accepted on a fresh relay host | nothing sent (relay poll stays empty) | ______ |
| Reconnect (Wi-Fi on) | queue flushes automatically | ______ |
| Desktop receives all 5 | yes, 0 duplicates | ______ |

## 6. Revoke a paired phone

| Step | Expected | Actual (owner) |
| --- | --- | --- |
| Revoke from the desktop device list | device shows "revoked" | ______ |
| Revoked phone tries to submit | refused (HTTP 403 `device-revoked`) | ______ |
| Legitimate phone still works | yes | ______ |

## 7. Faint HB marks and erasures

| Case | Expected | Actual (owner) |
| --- | --- | --- |
| Faint HB bubble (legitimately filled) | read or flagged for review — never silently wrong | ______ |
| Partly erased bubble | read as intended or flagged | ______ |
| Wrong-ID check | no wrong Student ID accepted without review flag | ______ |

## 8. Two-up sheets printed at 100 %, scanned cut and uncut

| Case | Expected | Actual (owner) |
| --- | --- | --- |
| Uncut A4 page, whole-page scan | read as TWO independent half sheets | ______ |
| Cut halves, scanned separately | each half scans on its own | ______ |
| Print scale | exactly 100 % (no fit-to-page) — verify QR + markers | ______ |
| Mixed v6 full-page sheets in the same stack | still read correctly (layout hash separates them) | ______ |

## Pass mark (final v0.3.0)

**No lost or duplicated submissions, and no wrong student ID accepted
without review** — across ALL rows above. Any fail blocks the
`desktop-v0.3.0` tag; fix, re-tag an `-rc.N`, and repeat the affected
rows.

## Untested by the author (stated honestly)

- Every physical row above (1–8): no real iPhone/Android/installed-app
  run happened during development — the author ran the Playwright e2e
  (simulated sheets, real Chromium, local relay) only.
- A real Upstash roundtrip: the adapter is covered by contract tests
  against a fake REST pipeline; the live database behaviour (native
  TTLs, GETDEL atomicity under real concurrency, region) must be
  confirmed on the preview deployment (rows 0.6–0.12 + 1).
- The Vercel preview deploy itself: a preview WAS auto-built for this
  branch (Vercel bot comment on PR #17), but the author's curl probes
  (function alive, CORS preflight, fail-closed) were answered by
  Vercel's Deployment Protection (HTTP 401 SSO) before reaching the
  function — the owner completes rows 0.6–0.12 with the bypass token
  or after disabling preview protection.
