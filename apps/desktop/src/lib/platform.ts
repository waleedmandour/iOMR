/**
 * Platform adapter: browser mode uses downloads; Tauri mode uses the dialog
 * + fs plugins to write next to a chosen folder.
 */
export interface SaveResult {
  path: string;
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Connectivity check for the student app URL (opt-in, one GET). The Scan
 * QR embeds this URL, so a typo or a stale deployment would send students
 * nowhere — this check catches that before the teacher prints anything.
 * Uses no-cors: the fetch resolves for any reachable web page without
 * reading the response (nothing is sent beyond the request itself).
 */
export async function checkPwaOnline(url: string, timeoutMs = 5000): Promise<{ online: boolean; detail: string }> {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) {
    return { online: false, detail: "the URL must start with http:// or https://" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(trimmed, { mode: "no-cors", signal: controller.signal, cache: "no-store" });
    return { online: true, detail: `reachable — the Scan QR will open ${trimmed}` };
  } catch (e) {
    const msg = e instanceof Error && e.name === "AbortError" ? "no response within 5 s" : String((e as Error).message || e);
    return { online: false, detail: `could not reach ${trimmed} (${msg})` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Widen the desktop window once generation succeeds (owner request: the
 * layout expands horizontally after the test and answer files are built).
 * Browser mode ignores this — the CSS grid just uses more of the viewport.
 */
export async function expandWindowForResults(): Promise<void> {
  if (!isTauri()) return;
  try {
    const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    const [size, factor] = await Promise.all([win.outerSize(), win.scaleFactor()]);
    // grow to ~1440 logical px wide (the OS caps it to the work area)
    const target = new LogicalSize(Math.max(1440, Math.round(size.width / factor)), Math.round(size.height / factor));
    await win.setSize(target);
  } catch {
    /* window resize is best-effort; the CSS fallback still applies */
  }
}

export async function saveFile(
  filename: string,
  data: Uint8Array | string,
): Promise<SaveResult> {
  if (isTauri()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({ defaultPath: filename });
    if (!path) throw new Error("save cancelled");
    const bytes: Uint8Array =
      typeof data === "string" ? new TextEncoder().encode(data) : data;
    await writeFile(path, bytes);
    return { path };
  }
  const blob = new Blob([data as BlobPart], {
    type: typeof data === "string" ? "application/json" : "application/octet-stream",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  return { path: filename };
}

/**
 * Load fonts (vendored OFL Liberation) as bytes for the renderer.
 * The TTFs live in `public/fonts/` so Vite copies them verbatim into the
 * production bundle (and serves them in dev); `BASE_URL` keeps the path
 * correct under the Tauri custom protocol. Every response is validated
 * against the sfnt TrueType/OpenType magic so a stale install or a
 * mis-bundled build surfaces as a clear, actionable error instead of the
 * cryptic fontkit "Unknown font format".
 */
export interface RenderFontPair {
  sans: Uint8Array;
  serifBold: Uint8Array;
}

/** sfnt magic numbers: TrueType (00 01 00 00), 'true', 'ttcf', OpenType 'OTTO'. */
export function looksLikeSfnt(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const u32 = (o: number): number =>
    ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const magic = u32(0);
  return (
    magic === 0x00010000 ||
    magic === 0x74727565 || // "true"
    magic === 0x74746366 || // "ttcf"
    magic === 0x4f54544f // "OTTO"
  );
}

async function fetchFont(relPath: string): Promise<Uint8Array> {
  const base = import.meta.env.BASE_URL ?? "/";
  const url = new URL(relPath, new URL(base, document.baseURI)).href;
  let res: Response;
  try {
    res = await fetch(url);
  } catch (cause) {
    throw new Error(
      `Could not read the bundled print font "${relPath}" (${String(cause)}). Reinstall the app — the installation looks incomplete.`,
    );
  }
  if (!res.ok) {
    throw new Error(
      `Could not read the bundled print font "${relPath}" (HTTP ${res.status}). Reinstall the app — the installation looks incomplete.`,
    );
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!looksLikeSfnt(bytes)) {
    throw new Error(
      `The bundled print font "${relPath}" is missing or corrupted (got ${bytes.length} bytes of non-font data). Reinstall the app.`,
    );
  }
  return bytes;
}

export async function loadFonts(): Promise<RenderFontPair> {
  const [sans, serifBold] = await Promise.all([
    fetchFont("fonts/LiberationSans-Regular.ttf"),
    fetchFont("fonts/LiberationSerif-Bold.ttf"),
  ]);
  return { sans, serifBold };
}

// --- teacher signing key persistence ---------------------------------------

const LS_PRIV = "iomr.teacher.ed25519.priv";
const LS_PUB = "iomr.teacher.ed25519.pub";
const LS_KEYID = "iomr.unlock.keyId";

export async function loadOrCreateSigningKeypair(): Promise<{ privateKey: Uint8Array; publicKey: Uint8Array }> {
  const priv = localStorage.getItem(LS_PRIV);
  const pub = localStorage.getItem(LS_PUB);
  if (priv && pub) {
    return { privateKey: b64ToBytes(priv), publicKey: b64ToBytes(pub) };
  }
  const { generateKeypair } = await import("@iomr/schema");
  const kp = generateKeypair();
  localStorage.setItem(LS_PRIV, bytesToB64(kp.privateKey));
  localStorage.setItem(LS_PUB, bytesToB64(kp.publicKey));
  return kp;
}

export function nextKeyId(): number {
  const cur = Number(localStorage.getItem(LS_KEYID) ?? "0");
  localStorage.setItem(LS_KEYID, String(cur + 1));
  return cur + 1;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
