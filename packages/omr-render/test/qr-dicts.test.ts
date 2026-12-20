import { describe, expect, it } from "vitest";
import { packTemplateQr, packUnlockQr } from "@iomr/schema";
import { qrMatrixFor } from "../src/qr.js";
import { markerBitsFor, assertSheetMarkers } from "../src/dicts.js";

describe("marker bit matrices (S-9 single source)", () => {
  it("provides 8x8 matrices for ids 0-3 with black borders", () => {
    const bits = assertSheetMarkers();
    expect(bits.length).toBe(4);
    for (const m of bits) {
      expect(m.n).toBe(8);
      for (let i = 0; i < 8; i++) {
        expect(m.bits[i * 8]).toBe(0); // left border black
        expect(m.bits[i * 8 + 7]).toBe(0); // right border black
        expect(m.bits[i]).toBe(0); // top border black
        expect(m.bits[56 + i]).toBe(0); // bottom border black
      }
    }
    // ids must decode to distinct data matrices
    const sigs = bits.map((m) => [...m.bits.slice(9, 54)].join(""));
    expect(new Set(sigs).size).toBe(4);
  });
});

describe("QR matrices", () => {
  it("24-byte template payload → QR version 2 (25 modules)", () => {
    const payload = packTemplateQr(42, "a".repeat(64));
    const qr = qrMatrixFor(payload);
    expect(qr.n).toBe(25);
    expect(qr.version).toBe(2);
  });

  it("36-byte unlock payload stays small (29 modules, version 3)", () => {
    const payload = packUnlockQr({ templateId: 42, keyId: 1, key: new Uint8Array(32).fill(1) });
    const qr = qrMatrixFor(payload);
    expect(qr.n).toBe(29);
  });
});
