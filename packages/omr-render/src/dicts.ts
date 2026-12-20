/**
 * ArUco bit matrices from the SAME dictionary data the browser detector
 * uses (js-aruco2, S-9 single source). bit 1 = white cell; the marker is
 * drawn as a solid black square (side 16 mm) with white cells punched out.
 * Cross-checked 1:1 against OpenCV matrices for ids 0-3 (s9_check.py).
 */
import { AR } from "./vendor/aruco2/index.js";

export interface MarkerBits {
  id: number;
  n: number; // matrix dimension (8 for ARUCO_MIP_36h12)
  /** row-major matrix, bit 1 = white cell, 0 = black */
  bits: Uint8Array;
}

function codeToBits(code: string, n: number): Uint8Array {
  // 36-bit code string (MSB-first) → 6x6 data grid → 8x8 with black border
  const data = Math.sqrt(code.length);
  const bits = new Uint8Array(n * n);
  for (let r = 0; r < data; r++) {
    for (let c = 0; c < data; c++) {
      bits[(r + 1) * n + (c + 1)] = code[r * data + c] === "1" ? 1 : 0;
    }
  }
  return bits;
}

const MIP_36H12_DATA = 6;

export function markerBitsFor(ids: readonly number[]): MarkerBits[] {
  const dict = AR.DICTIONARIES["ARUCO_MIP_36h12"];
  if (!dict) throw new Error("ARUCO_MIP_36h12 dictionary missing from js-aruco2");
  const n = dict.markSize ?? MIP_36H12_DATA + 2;
  return ids.map((id) => {
    const entry = dict.codeList[id];
    const code = Array.isArray(entry)
      ? entry
          .map((b: number) => b.toString(2).padStart(8, "0"))
          .join("")
          .slice(-MIP_36H12_DATA * MIP_36H12_DATA)
      : entry.toString(2).padStart(dict.nBits, "0");
    return { id, n, bits: codeToBits(code, n) };
  });
}

/** Sanity self-check: the four sheet markers must exist and be printable. */
export function assertSheetMarkers(): MarkerBits[] {
  const bits = markerBitsFor([0, 1, 2, 3]);
  if (bits.length !== 4) throw new Error("expected 4 marker bit matrices");
  for (const m of bits) {
    if (m.n !== 8) throw new Error(`marker ${m.id}: expected 8x8 matrix, got ${m.n}`);
  }
  return bits;
}
