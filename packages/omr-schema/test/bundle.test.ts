import { describe, expect, it } from "vitest";
import {
  decryptPayload,
  encryptPayload,
  generateKeypair,
  keyFingerprint,
  makeBundle,
  openBundle,
  signMessage,
  verifySignature,
} from "../src/bundle.js";
import { packUnlockQr, unpackUnlockQr } from "../src/qr-payload.js";
import type { AnswerKeyPayload } from "../src/types.js";

const PAYLOAD: AnswerKeyPayload = {
  format: "iOMR answer key",
  version: 1,
  templateId: 42,
  layoutHash: "a".repeat(64),
  paper: "A4",
  spec: {
    title: "Practice Test",
    templateId: 42,
    paper: "A4",
    mcqCount: 2,
    optionsPerQuestion: 4,
    shortAnswerCount: 1,
  },
  mcq: [
    { q: 1, option: "B" },
    { q: 2, option: "D" },
  ],
  short: [{ q: 41, answer: "council" }],
};

describe("AES-GCM bundle (D-27)", () => {
  it("encrypt → decrypt round-trips the answer key", async () => {
    const key = new Uint8Array(32).fill(7);
    const aad = { version: 1, templateId: 42, layoutHash: PAYLOAD.layoutHash };
    const { nonce, ciphertext } = await encryptPayload(PAYLOAD, key, aad);
    const out = await decryptPayload(nonce, ciphertext, key, aad);
    expect(out).toEqual(PAYLOAD);
  });

  it("fails under the wrong key (GCM authentication)", async () => {
    const key = new Uint8Array(32).fill(7);
    const wrong = new Uint8Array(32).fill(9);
    const aad = { version: 1, templateId: 42, layoutHash: PAYLOAD.layoutHash };
    const { nonce, ciphertext } = await encryptPayload(PAYLOAD, key, aad);
    await expect(decryptPayload(nonce, ciphertext, wrong, aad)).rejects.toThrow();
  });

  it("fails when transplanted to another template (AAD binding)", async () => {
    const key = new Uint8Array(32).fill(7);
    const aad = { version: 1, templateId: 42, layoutHash: PAYLOAD.layoutHash };
    const { nonce, ciphertext } = await encryptPayload(PAYLOAD, key, aad);
    await expect(
      decryptPayload(nonce, ciphertext, key, { ...aad, templateId: 43 }),
    ).rejects.toThrow();
    await expect(
      decryptPayload(nonce, ciphertext, key, { ...aad, layoutHash: "b".repeat(64) }),
    ).rejects.toThrow();
  });
});

describe("Ed25519 detached signature (D-27)", () => {
  it("sign/verify round-trips; tampering breaks verification", () => {
    const { privateKey, publicKey } = generateKeypair();
    const msg = new TextEncoder().encode("canonical payload");
    const sig = signMessage(msg, privateKey);
    expect(verifySignature(sig, msg, publicKey)).toBe(true);
    const tampered = msg.slice();
    tampered[0] ^= 0xff;
    expect(verifySignature(sig, tampered, publicKey)).toBe(false);
    expect(verifySignature(sig, msg, generateKeypair().publicKey)).toBe(false);
  });
});

describe("makeBundle / openBundle", () => {
  it("produces a verifiable bundle that opens with the unlock key", async () => {
    const key = new Uint8Array(32).fill(3);
    const signing = generateKeypair();
    const bundle = await makeBundle(PAYLOAD, key, signing);
    expect(bundle.format).toBe("iOMR answer key bundle");
    expect(bundle.algorithm).toBe("AES-256-GCM");
    expect(bundle.signatureAlgorithm).toBe("Ed25519");
    const opened = await openBundle(bundle, key);
    expect(opened.payload).toEqual(PAYLOAD);
    expect(opened.signatureValid).toBe(true);
  });

  it("signature breaks when the signed bytes are tampered", async () => {
    const key = new Uint8Array(32).fill(3);
    const signing = generateKeypair();
    const bundle = await makeBundle(PAYLOAD, key, signing);
    const tampered = { ...bundle, publicKey: bundle.publicKey.slice(0, -2) + "AA" };
    const opened = await openBundle(tampered, key);
    expect(opened.signatureValid).toBe(false);
  });

  it("ciphertext tampering fails GCM authentication outright", async () => {
    const key = new Uint8Array(32).fill(3);
    const signing = generateKeypair();
    const bundle = await makeBundle(PAYLOAD, key, signing);
    const tampered = { ...bundle, ciphertext: bundle.ciphertext.slice(0, -4) + "AAAA" };
    await expect(openBundle(tampered, key)).rejects.toThrow();
  });

  it("fingerprint formats as grouped hex", async () => {
    const fp = await keyFingerprint(generateKeypair().publicKey);
    expect(fp).toMatch(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/);
  });
});

describe("Unlock QR (D-27: ≤ 50 B byte-mode)", () => {
  it("packs 32-byte key + ids into 36 bytes and round-trips", () => {
    const key = new Uint8Array(32).map((_, i) => i);
    const payload = packUnlockQr({ templateId: 42, keyId: 1, key });
    expect(payload.length).toBe(36);
    const out = unpackUnlockQr(payload);
    expect(out.templateId).toBe(42);
    expect([...out.key]).toEqual([...key]);
    expect(out.keyId).toBe(1);
  });
});
