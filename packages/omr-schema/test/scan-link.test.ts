/**
 * Scan-link round trip: makeScanLink → parseScanLink → openBundle with the
 * carried key. This is the payload the printable Scan QR encodes.
 */
import { describe, expect, it } from "vitest";
import { makeScanLink, parseScanLink, scanLinkByteLength, SCAN_LINK_MAX_BYTES } from "../src/scan-link.js";
import { makeBundle, randomKey, generateKeypair, openBundle } from "../src/bundle.js";
import { finalizeManifest, computeLayout } from "../src/layout.js";
import { assessmentSpecSchema, type AnswerKeyBundle, type AnswerKeyPayload } from "../src/types.js";

const SPEC = assessmentSpecSchema.parse({
  title: "Term 1 Practice",
  templateId: 321,
  paper: "A4",
  mcqCount: 20,
  optionsPerQuestion: 4,
  shortAnswerCount: 1,
  releaseGrades: "auto",
});

async function fixtureBundle(): Promise<{ bundle: AnswerKeyBundle; payload: AnswerKeyPayload; key: Uint8Array }> {
  const manifest = await finalizeManifest(computeLayout(SPEC));
  const payload: AnswerKeyPayload = {
    format: "iOMR answer key",
    version: 1,
    templateId: SPEC.templateId,
    layoutHash: manifest.layoutHash,
    paper: SPEC.paper,
    spec: SPEC,
    mcq: Array.from({ length: 20 }, (_, i) => ({ q: i + 1, option: "A" as const })),
    short: [{ q: 21, answer: "council" }],
  };
  const key = randomKey();
  const bundle = await makeBundle(payload, key, generateKeypair());
  return { bundle, payload, key };
}

describe("scan link", () => {
  it("round-trips through the URL fragment and opens the bundle", async () => {
    const { bundle, payload, key } = await fixtureBundle();
    const unlock = { templateId: SPEC.templateId, keyId: 2, key };
    const link = makeScanLink("https://iomr.vercel.app", bundle, unlock);
    expect(link.startsWith("https://iomr.vercel.app#s=")).toBe(true);

    const parsed = parseScanLink(link);
    expect(parsed).not.toBeNull();
    expect(parsed!.templateId).toBe(321);
    expect(parsed!.keyId).toBe(2);
    expect(parsed!.bundle.templateId).toBe(321);

    const opened = await openBundle(parsed!.bundle, parsed!.key);
    expect(opened.payload.mcq.length).toBe(payload.mcq.length);
    expect(opened.payload.spec.releaseGrades).toBe("auto");
    expect(opened.signatureValid).toBe(true);
  });

  it("survives URL-ish noise: parses from a full URL with a path", async () => {
    const { bundle, key } = await fixtureBundle();
    const link = makeScanLink("https://iomr.vercel.app/", bundle, { templateId: 321, keyId: 1, key });
    expect(parseScanLink(`https://example.com/redirect?to=${encodeURIComponent(link)}`)).toBeNull();
    expect(parseScanLink(link)).not.toBeNull();
  });

  it("returns null on truncated or tampered payloads", async () => {
    const { bundle, key } = await fixtureBundle();
    const link = makeScanLink("https://iomr.vercel.app", bundle, { templateId: 321, keyId: 1, key });
    const raw = link.slice(0, link.length - 40);
    expect(parseScanLink(raw)).toBeNull();
    expect(parseScanLink("#s=garbage.garbage")).toBeNull();
    expect(parseScanLink("#k=other")).toBeNull();
  });

  it("rejects URLs without a scheme", async () => {
    const { bundle, key } = await fixtureBundle();
    expect(() => makeScanLink("iomr.vercel.app", bundle, { templateId: 1, keyId: 1, key })).toThrow(/http/);
    expect(() => makeScanLink("https://iomr.vercel.app", bundle, { templateId: 999, keyId: 1, key })).toThrow(
      /different templates/,
    );
  });

  it("keeps the biggest supported sheet inside the printable QR budget", async () => {
    // the biggest sheet the app allows: 40 MCQ (A-E) + 4 written answers
    const bigSpec = assessmentSpecSchema.parse({ ...SPEC, title: "Term 1 Full Mock Exam", mcqCount: 40, optionsPerQuestion: 5, shortAnswerCount: 4 });
    const manifest = await finalizeManifest(computeLayout(bigSpec));
    const key = randomKey();
    const kp = generateKeypair();
    const bigBundle = await makeBundle({
      format: "iOMR answer key",
      version: 1,
      templateId: 321,
      layoutHash: manifest.layoutHash,
      paper: "A4",
      spec: bigSpec,
      mcq: Array.from({ length: 40 }, (_, i) => ({ q: i + 1, option: "A" as const })),
      short: Array.from({ length: 4 }, (_, i) => ({ q: 41 + i, answer: "answer".repeat(8) })),
    }, key, kp);
    const link = makeScanLink("https://iomr.vercel.app", bigBundle, { templateId: 321, keyId: 1, key });
    expect(scanLinkByteLength(link)).toBeLessThan(SCAN_LINK_MAX_BYTES);
    // and it still opens: payload + signature + AAD binding all survive
    const parsed = parseScanLink(link);
    expect(parsed).not.toBeNull();
    const opened = await openBundle(parsed!.bundle, parsed!.key);
    expect(opened.payload.spec.releaseGrades).toBe("auto");
    expect(opened.signatureValid).toBe(true);
  });

  it("keeps typical links inside the QR budget and reports their byte length", async () => {
    const { bundle, key } = await fixtureBundle();
    const link = makeScanLink("https://iomr.vercel.app", bundle, { templateId: 321, keyId: 1, key });
    const len = scanLinkByteLength(link);
    expect(len).toBeLessThan(SCAN_LINK_MAX_BYTES);
    expect(len).toBe(link.length); // all-ASCII → QR byte-mode load
  });
});
