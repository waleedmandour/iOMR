# BUILD — Teacher desktop app (Tauri 2)

The desktop app ships as a complete Tauri 2 project. The frontend is plain
web tech (built by Vite) and shares the TypeScript core with the student
PWA; the Rust layer is the thin native shell (window + save dialog + scoped
filesystem writes). Nothing in the Rust layer touches the network.

## Prerequisites

- Node ≥ 22 and pnpm 10.34.10 (`corepack enable` or `npm i -g pnpm@10.34.10`)
- Rust (stable, ≥ 1.82) via [rustup](https://rustup.rs)
- Platform packages for Tauri:
  - **Windows**: WebView2 (preinstalled on Win 11); MSVC Build Tools
  - **macOS**: Xcode Command Line Tools
  - **Linux**: `libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`

## Development

```bash
pnpm install
pnpm tauri dev          # from apps/desktop — opens the native window
```

Browser-only mode (no Rust needed):

```bash
pnpm dev:desktop        # http://localhost:1420 — downloads instead of save dialogs
```

## Production build

```bash
pnpm tauri build        # bundles installers for the current OS
```

Artifacts land in `apps/desktop/src-tauri/target/release/bundle/`.

### Icons

All platform icons (PNG set, `icon.icns`, `icon.ico`, Windows square
logos) are generated from the committed source `app-icon.png` and are
committed, so macOS and Windows bundle without a local generation step.
To regenerate after changing the source icon:

```bash
pnpm --filter @iomr/desktop exec tauri icon src-tauri/icons/app-icon.png
# then delete src-tauri/icons/android/ and src-tauri/icons/ios/
```

## Releases

`.github/workflows/release-desktop.yml` builds the app on all four
platforms (Linux AppImage/deb/rpm, Windows MSI/NSIS, macOS arm64 + universal
dmg) and publishes the installers on a **GitHub pre-release**.

To cut one:

1. Keep the app version plain semver (`0.1.0`) in
   `apps/desktop/src-tauri/tauri.conf.json`, `Cargo.toml` and
   `package.json` — the MSI bundler only accepts numeric-only
   pre-release identifiers, so the "rc" lives in the **tag**.
2. Bump the literal `tagName` / `releaseName` in
   `.github/workflows/release-desktop.yml` (e.g. `desktop-v0.1.0-rc.2`)
   and push that tag.

The tag triggers the workflow; artifacts attach automatically. Builds
are **unsigned** — Windows shows a SmartScreen prompt and macOS needs
right-click → Open on first launch.

## Security notes

- CSP is set in `tauri.conf.json` (`default-src 'self'`; no remote origins).
- The `fs` capability is scoped to `$DOWNLOAD`, `$DOCUMENT`, `$DESKTOP`.
- The teacher signing keypair lives in the webview's local storage for v1;
  moving it into the OS keychain (D-27 end state) is a tracked follow-up —
  a native plugin can read the OS keyring and hand the key to the UI at
  sign time without it ever hitting disk.
