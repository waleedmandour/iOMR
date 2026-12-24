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
relay cannot read them (see docs/DECISIONS.md D-42/D-43).

**Storage adapter — an explicit owner decision (do not skip).** The
shipped default `IOMR_RELAY_STORAGE=memory` is per-lambda and local-only:
production pair-starts are REFUSED (HTTP 503) so a misconfigured deploy
cannot silently lose submissions. Before enabling Teacher Mode in
production, implement the small `RelayStore` interface
(`api/lib/relay-store.js`) for the chosen managed store and register it in
`api/relay.ts`. Candidate free-tier-compatible options (all fit the
interface; choice + region pending owner approval):

| Option | Notes |
| --- | --- |
| Supabase (Postgres) | rows for pairings/devices/submissions; TTL sweep via cron or on-request purge |
| Upstash Redis | keys with native TTL; simplest expiry story |
| Vercel KV / Blob | same-hosint stack, regional pinning to verify |
| Neon (Postgres) | serverless Postgres, regional endpoints |

Requirements for ANY adapter: ciphertext only; delete on ack or 24 h;
durable desktop-token → pairId mapping; device registry with revocation;
region chosen to satisfy the institutional consent decision (Oman) — see
docs/PRIVACY.md §12.

**Post-deploy relay checks:**
1. `POST /api/relay {"op":"none"}` → 400 unknown-op (handler alive).
2. With the default adapter and a non-localhost Host, `pair-start` → 503
   storage-unconfigured (expected until the adapter is configured).
3. Desktop → Teacher Mode → set the relay URL to the deployment → pairing
   QR → phone pairs → a scan lands on the dashboard.
