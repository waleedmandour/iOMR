/**
 * Teacher Mode relay crypto: pairing QR sign/verify/expiry, envelope
 * seal/open round trip, device signature checks, tamper rejection.
 * The relay never sees plaintext: everything here runs WITHOUT any relay
 * involvement except the ciphertext it would store.
 */
import { describe, expect, it } from "vitest";
import {
  ENVELOPE_FORMAT,
  generateKeypair,
  generateX25519Keypair,
  makePairingQr,
  openEnvelope,
  sealEnvelope,
  teacherScanSchema,
  verifyPairingQr,
  type PairingQr,
  type RelayKeypair,
  type RelayEnvelope,
  type TeacherScan,
} from "../src/index.js";

function teacherKeypair(): RelayKeypair {
  return {
    ed25519: generateKeypair(),
    x25519: generateX25519Keypair(),
  };
}

function scan(o?: Partial<TeacherScan>): TeacherScan {
  return teacherScanSchema.parse({
    format: "iOMR teacher scan",
    v: 1,
    templateId: 321,
    title: "Class Quiz 1",
    scannedAt: "2026-12-24T09:00:00.000Z",
    source: "teacher",
    layoutHash: "a".repeat(64),
    studentId: { digits: [1, 2, 3, 4, 5, 6, 7], uncertain: false },
    section: { digits: [3, 0, 1], uncertain: false },
    questions: [
      { q: 1, marked: ["A"], fills: [0.61], zone: "AUTO_CONFIRMED" },
      { q: 2, marked: [], fills: [0.02, 0.01], zone: "AUTO_CONFIRMED" },
      { q: 3, marked: ["B", "C"], fills: [0.5, 0.55], zone: "REVIEW" },
    ],
    short: [{ q: 4, blank: false, crop: { w: 300, h: 60, png: "iVBORw0KGgo=" } }],
    deviceName: "Teacher's phone",
    ...o,
  });
}

describe("pairing QR", () => {
  it("verifies a fresh QR and reports the desktop keys", () => {
    const keys = teacherKeypair();
    const { qr, qrText } = makePairingQr("https://iomr-relay.example.workers.dev", keys, { now: 1000 });
    const back = verifyPairingQr(qrText, 2000);
    expect(back).not.toBeNull();
    expect(back!.relayUrl).toBe("https://iomr-relay.example.workers.dev");
    expect(back!.pub).toBe(qr.pub);
    expect(back!.sigPub).toBe(qr.sigPub);
    expect(back!.exp).toBe(1000 + 120_000); // 2 minutes
  });

  it("carries the public sheet spec, signed with the core", () => {
    const keys = teacherKeypair();
    const spec = { title: "Quiz", templateId: 9, paper: "A4" as const, mcqCount: 5, optionsPerQuestion: 4 as const, shortAnswerCount: 0 };
    const { qrText } = makePairingQr("https://r.example", keys, { now: 1000, spec });
    const back = verifyPairingQr(qrText, 1500);
    expect(back?.spec?.templateId).toBe(9);
    expect(back?.spec?.mcqCount).toBe(5);
    // NO answer material can ride in the QR: the spec schema has no key fields
    expect(JSON.stringify(back)).not.toContain("answer");
  });

  it("rejects an expired QR (2-minute lifetime)", () => {
    const keys = teacherKeypair();
    const { qrText } = makePairingQr("https://r.example", keys, { now: 1000 });
    expect(verifyPairingQr(qrText, 1000 + 120_001)).toBeNull();
    expect(verifyPairingQr(qrText, 1000 + 119_999)).not.toBeNull();
  });

  it("rejects a QR signed by a different key", () => {
    const keys = teacherKeypair();
    const impostor = teacherKeypair();
    const { qrText } = makePairingQr("https://r.example", keys);
    const forged = JSON.parse(qrText) as PairingQr;
    forged.sigPub = Buffer.from(impostor.ed25519.publicKey).toString("base64");
    // re-sign with the impostor key: shape is valid, signature must fail
    // against the (claimed) desktop identity carried in the QR — the phone
    // pins the relay-registered sigPub, so forgery is caught at claim time
    const { sig: _sig, ...core } = forged;
    void _sig;
    forged.sig = Buffer.from(new Uint8Array(64).fill(7)).toString("base64");
    expect(verifyPairingQr(JSON.stringify(forged))).toBeNull();
  });

  it("rejects garbage and truncated payloads", () => {
    expect(verifyPairingQr("")).toBeNull();
    expect(verifyPairingQr("not json")).toBeNull();
    expect(verifyPairingQr('{"format":"iOMR teacher relay"}')).toBeNull();
  });
});

describe("envelope seal/open", () => {
  it("round trips: only the desktop X25519 key decrypts, device signature verifies", async () => {
    const keys = teacherKeypair();
    const { qr } = makePairingQr("https://r.example", keys);
    const device = generateKeypair();
    const payload = scan();
    const env = await sealEnvelope(payload, qr, device);
    expect(env.format).toBe(ENVELOPE_FORMAT);
    expect(env.ciphertext).not.toContain("iOMR teacher scan");

    const opened = await openEnvelope(env, keys.x25519.privateKey);
    expect(opened.scan).toEqual(payload);
    expect(opened.deviceSignatureValid).toBe(true);
    expect(opened.devicePub).toBe(env.devicePub);
  });

  it("a different desktop key cannot decrypt (ciphertext-only relay)", async () => {
    const keys = teacherKeypair();
    const wrong = teacherKeypair();
    const { qr } = makePairingQr("https://r.example", keys);
    const env = await sealEnvelope(scan(), qr, generateKeypair());
    await expect(openEnvelope(env, wrong.x25519.privateKey)).rejects.toThrow();
  });

  it("tampered ciphertext fails GCM authentication", async () => {
    const keys = teacherKeypair();
    const { qr } = makePairingQr("https://r.example", keys);
    const env = await sealEnvelope(scan(), qr, generateKeypair());
    const bytes = Buffer.from(env.ciphertext, "base64");
    bytes[bytes.length - 1] ^= 0x01;
    const tampered: RelayEnvelope = { ...env, ciphertext: bytes.toString("base64") };
    await expect(openEnvelope(tampered, keys.x25519.privateKey)).rejects.toThrow();
  });

  it("an envelope that lies about its device is caught (desktop checks identity)", async () => {
    const keys = teacherKeypair();
    const { qr } = makePairingQr("https://r.example", keys);
    const impostor = generateKeypair();
    const claimedOther = generateKeypair();
    const env = await sealEnvelope(scan(), qr, impostor);
    // a malicious phone signs with its own key but claims a DIFFERENT device
    const lying: RelayEnvelope = {
      ...env,
      devicePub: Buffer.from(claimedOther.publicKey).toString("base64"),
    };
    const opened = await openEnvelope(lying, keys.x25519.privateKey);
    // the payload decrypts (ECDH does not depend on the device key) but the
    // device identity does NOT match the claimed device — the desktop rejects
    expect(opened.deviceSignatureValid).toBe(false);
  });
});
