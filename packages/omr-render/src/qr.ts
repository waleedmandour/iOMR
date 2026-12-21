/**
 * QR matrices for print (byte-mode payloads). The renderer draws modules as
 * vector rects; the quiet zone is page whitespace (LAYOUT-CONTRACT §5) —
 * border = 0 here. Uses qrcode-generator (MIT) with Latin-1 byte input so
 * binary payloads stay byte-exact.
 */
import qrcode from "qrcode-generator";

export interface QrMatrix {
  n: number;
  version: number;
  /** row-major, 1 = dark module */
  modules: Uint8Array;
}

export function qrMatrixFor(bytes: Uint8Array, level: "L" | "M" | "Q" | "H" = "M"): QrMatrix {
  // qrcode-generator consumes byte strings via charCodeAt & 0xFF.
  let latin = "";
  for (const b of bytes) latin += String.fromCharCode(b);
  const qr = qrcode(0, level); // 0 = pick the smallest type number
  qr.addData(latin, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  const modules = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      modules[r * n + c] = qr.isDark(r, c) ? 1 : 0;
    }
  }
  return { n, version: qr.getModuleCount() <= 21 ? 1 : qr.getModuleCount() <= 25 ? 2 : qr.getModuleCount() <= 29 ? 3 : 4, modules };
}
