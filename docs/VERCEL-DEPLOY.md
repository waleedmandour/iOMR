# DEPLOY — Student PWA on Vercel

The student app is a static, offline-first PWA — Vercel serves it as-is.

## Point your existing deployment at the new app

Your Vercel project already exists; configure it to build the monorepo
workspace (Project → Settings):

| Setting | Value |
| --- | --- |
| Framework Preset | Vite |
| Root Directory | `apps/pwa` |
| Build Command | `pnpm build` (from `apps/pwa/vercel.json`) |
| Output Directory | `dist` |
| Install Command | `pnpm install --frozen-lockfile` |

Vercel auto-installs pnpm 12.30.1 from the root `packageManager` field.

Alternatively connect a fresh project to the same repo with the same
settings — `apps/pwa/vercel.json` carries the build config, security
headers (CSP, nosniff, referrer, permissions), immutable caching for the
self-hosted model + wasm assets, and the service-worker header.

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
