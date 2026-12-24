# DEPLOY — Student PWA on Vercel

The student app is a static, offline-first PWA — Vercel serves it as-is.

## Two supported configurations

**A. Zero-config (default).** The repo root carries a `vercel.json` that
builds only the PWA workspace (`pnpm --filter @iomr/pwa build`) and
serves `apps/pwa/dist`, including the security headers and caching
rules. A Vercel project connected to this repository with **default
settings** (Root Directory = repository root) needs no manual
configuration — every push to `main` deploys.

**B. Workspace-rooted project.** Set the project's Root Directory to
`apps/pwa`; then `apps/pwa/vercel.json` takes over with the identical
build config, headers and caching.

| Setting | Mode A (default) | Mode B |
| --- | --- | --- |
| Root Directory | *(repository root)* | `apps/pwa` |
| Build Command | auto (root `vercel.json`) | auto (`apps/pwa/vercel.json`) |
| Output Directory | auto (`apps/pwa/dist`) | `dist` |
| Install Command | auto (`pnpm install --frozen-lockfile`) | auto |

Both build commands build the workspace packages first
(`@iomr/schema`, `@iomr/render`) because their `dist/` outputs are
gitignored — without them the app build cannot resolve `@iomr/schema`.

Vercel auto-installs pnpm 10.34.10 from the root `packageManager` field
in both modes.

## What gets deployed

- App shell + service worker (`sw.js`) — precached, auto-update.
- `models/` — TrOCR-small q8 (~69 MB, pinned HF revision
  `02bea33c…`, SHA-256 manifest at `models/manifest.json`) and `ort/` —
  onnxruntime-web WASM. Served same-origin; the app never contacts
  huggingface.co or any other third party at runtime.
- `vendor/zxing_reader.wasm` — the QR decoder for Unlock pages.

First deployment is ~155 MB of static assets; Vercel's limit is 40 GB
per deployment, so this is fine. Model files are `immutable` cached and
runtime-cached by the service worker after first download (D-9).

## Post-deploy checks (2 minutes)

1. Load the app — the address bar shows an install icon (PWA manifest OK).
2. DevTools → Application → Service Workers: `sw.js` activated.
3. DevTools → Network, filter other origins: **zero** requests off-origin.
4. Settings → "Download model (~64 MB)": progress completes once, second
   visit is instant (Cache Storage `iomr-models-v1`).
5. DevTools → Application → set Offline → scan a printed sheet: the whole
   flow still works.

## Custom domain (optional)

Vercel → Project → Domains. The CSP is origin-agnostic (`self`), so no
config change is needed.

## Teacher Mode relay (v0.3)

The relay ships WITH the PWA deployment: `api/relay.ts` is a Vercel
serverless function that the desktop and the phone reach at
`https://<your-pwa-host>/api/relay`. It is op-routed (pair-start,
pair-claim, submit, poll, ack, devices, revoke) and holds **ciphertext
only** — submissions are encrypted to the teacher's desktop key and the
relay cannot read them (see docs/DECISIONS.md D-42/D-43/D-45).

**The function is deployed from the repo root.** Vercel discovers
functions only under `<Root Directory>/api`. Both deployment modes work
without dashboard changes:

- **Mode A (repo root project):** the root `api/relay.ts` wrapper is the
  deployed function. (Before this wrapper existed, `apps/pwa/api/relay.ts`
  was NOT picked up: `POST /api/relay` fell through the SPA rewrite to
  `index.html` — verified on the production deployment 2026-12-24, which
  answered HTTP 405 with `content-disposition: index.html`.)
- **Mode B (`apps/pwa` root directory):** `apps/pwa/api/relay.ts` is the
  function.

Both entries import the SAME shared transport (`api/lib/relay-http.js`):
one CORS policy, one 2 MB body limit, one fail-closed storage selection,
one error-masking rule. The SPA rewrites in both `vercel.json` files
exclude `/api/*` so the function path can never be captured by the
`index.html` rewrite.

### Function region (data residency)

The root `vercel.json` pins the function:

```json
"functions": { "api/relay.ts": { "regions": ["bom1"], "maxDuration": 15 } }
```

`bom1` = Mumbai, colocated with the Upstash database below. If the
dashboard shows a different region after deploy, set Project → Settings →
Functions → Region to Mumbai (the vercel.json value wins on CLI deploys;
dashboard deploys honour it too — verify in the deployment log).

### Storage adapter — Upstash Redis (chosen for v0.3, owner configures)

`IOMR_RELAY_STORAGE` selects the adapter (fail closed: an unknown value
or missing credentials → 503 on EVERY op; `memory` is refused on Vercel —
the platform is detected from the environment, never the Host header):

| Value | Behaviour |
| --- | --- |
| `upstash` | durable adapter (production) — requires the two credentials below |
| `memory` | local development / e2e ONLY; refused on Vercel |
| anything else / unset on Vercel | 503 `storage-unconfigured` on every op |

**Owner steps (free tier, no card):**
1. Create a free Upstash account → console → **Create Database** → name
   `iomr-relay`, **Region: Mumbai (ap-south-1)**, type Regional (free).
2. Open the database → **REST API** section → copy
   `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
3. Choose an enrolment code (any long random string, e.g.
   `openssl rand -base64 24`) — teachers enter it once in the desktop's
   Teacher Mode settings; never commit it.
4. Vercel → Project → Settings → Environment Variables (Production +
   Preview):

| Variable | Value |
| --- | --- |
| `IOMR_RELAY_STORAGE` | `upstash` |
| `UPSTASH_REDIS_REST_URL` | *(from the Upstash console)* |
| `UPSTASH_REDIS_REST_TOKEN` | *(from the Upstash console — secret)* |
| `IOMR_RELAY_ENROLMENT_CODE` | *(owner-chosen secret; required in Production — without it production pair-starts return 503)* |

5. Redeploy, then run the post-deploy relay checks below.

**Lifetimes (native Redis TTLs — implemented in
`api/lib/relay-store-upstash.js`):**

| Data | Lifetime |
| --- | --- |
| Pairing rows (QR claims) | 2 minutes (`PAIRING_TTL_MS`) |
| Submissions (ciphertext) | 24 hours (`SUBMISSION_TTL_MS`) or deleted on desktop ack, whichever is first |
| **Desktop tokens** | **30 days** — the desktop must re-pair with a fresh QR after 30 days (or sooner, at the teacher's choice) |
| **Device records** | **30 days** — a re-pair creates a fresh record; revoked records are kept (revoked flag) until the TTL clears them |

30 days was chosen to cover a full term without mid-term re-pairing while
keeping dormant paired phones from lingering for years. Change
`DESKTOP_TOKEN_TTL_SECONDS` / `DEVICE_TTL_SECONDS` in
`api/lib/relay-store-upstash.js` if the institution requires shorter.

**Access control (server-enforced):** `pair-start` requires the
enrolment code (constant-time compare); `pair-start` 10 / `pair-claim`
20 / `submit` 120 requests per 10-minute window (rate limited across all
lambda instances via atomic INCR + EXPIRE NX in Upstash); request bodies
over 2 MB → 413; internal errors return `{error:"internal"}` with no
detail; CORS allows only `tauri://localhost`, `http(s)://tauri.localhost`
(the real Tauri webview origins on macOS/Linux/Windows) and
`http(s)://localhost` / `127.0.0.1` / `[::1]` for development — never a
wildcard.

### CSP note (relay URL)

Both CSPs allow the default relay host: `connect-src` in the root +
`apps/pwa` `vercel.json` (PWA) and `tauri.conf.json` (desktop) contain
`https://*.vercel.app`. A **custom relay domain** is blocked until
`connect-src` is extended in all three files — update the single
`connect-src` directive to add the exact host (e.g.
`https://relay.example.edu.om`) in the root `vercel.json`,
`apps/pwa/vercel.json` and `apps/desktop/src-tauri/tauri.conf.json`, then
redeploy/rebuild. The relay URL is data the operator chooses, so it is a
static allow-list entry, not a wildcard.

**Post-deploy relay checks:**

If the deployment answers `HTTP 401 {"message":"Protected by Vercel
Authentication"}` before reaching the function (preview deployments are
SSO-protected by default), either disable that for previews
(Settings → Deployment Protection → Only Preview Deployments → off) or
add a bypass header to every curl below:
`-H "x-vercel-protection-bypass: <token>"` (Settings → Deployment
Protection → Bypass Token).

1. `POST /api/relay {"op":"none"}` → HTTP 400 `{"error":"unknown-op"}` —
   proves the FUNCTION is deployed (index.html or 405 here means the
   wrapper is missing: check the root `api/relay.ts` on the branch that
   was deployed).
2. Before env vars are set: `POST /api/relay {"op":"pair-start", ...}` →
   503 `storage-unconfigured` (fail-closed proof).
3. After env vars: `pair-start` with a WRONG enrolment code → 403
   `enrolment-required`; with the correct code + a valid pairing QR
   payload → 200 with a desktop token.
4. Preflight: `OPTIONS /api/relay` with `Origin: tauri://localhost` → 204
   + `Access-Control-Allow-Origin: tauri://localhost`; with
   `Origin: https://evil.example` → no `Access-Control-Allow-Origin`
   header.
5. Full round trip: desktop (installed app) → pairing QR → phone pairs →
   a scan lands on the dashboard; then revoke the device and confirm
   submits are refused (403 `device-revoked`).
