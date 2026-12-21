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

/** Load fonts (vendored OFL Liberation) as bytes for the renderer. */
export async function loadFonts(): Promise<{ sans: Uint8Array; serifBold: Uint8Array }> {
  const sansUrl = new URL("../../../assets/fonts/LiberationSans-Regular.ttf", import.meta.url);
  const serifUrl = new URL("../../../assets/fonts/LiberationSerif-Bold.ttf", import.meta.url);
  const [sans, serifBold] = await Promise.all([
    fetch(sansUrl).then((r) => r.arrayBuffer()),
    fetch(serifUrl).then((r) => r.arrayBuffer()),
  ]);
  return { sans: new Uint8Array(sans), serifBold: new Uint8Array(serifBold) };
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
