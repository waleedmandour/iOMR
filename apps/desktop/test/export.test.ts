/**
 * Teacher export round trip: draft → bundle → decrypt with the unlock QR
 * key → grade a synthetic scan. Verifies the whole Track 1 ↔ Track 2 handoff
 * without a browser.
 */
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import {
  computeLayout,
  finalizeManifest,
  openBundle,
  unpackUnlockQr,
  type AssessmentSpec,
} from "@iomr/schema";
import { buildExport, defaultDraft } from "../src/lib/assessment.js";

const FONTS = {
  sans: await readFile(new URL("../../../assets/fonts/LiberationSans-Regular.ttf", import.meta.url)),
  serifBold: await readFile(new URL("../../../assets/fonts/LiberationSerif-Bold.ttf", import.meta.url)),
};

describe("buildExport", () => {
  it("produces a bundle that opens with the key carried by the Unlock QR", async () => {
    const draft = defaultDraft();
    draft.spec = { title: "Class Quiz 1", templateId: 101, paper: "A4", mcqCount: 5, optionsPerQuestion: 4, shortAnswerCount: 1 };
    for (let q = 1; q <= 5; q++) draft.mcqKeys[q] = ["A", "B", "C", "D", "B"][q - 1];
    draft.shortKeys[6] = "council";
    const kp = (await import("@iomr/schema")).generateKeypair();
    const out = await buildExport({ draft, signing: kp, keyId: 3, fonts: FONTS, pwaUrl: "https://iomr.vercel.app" });

    expect(out.bundle.format).toBe("iOMR answer key bundle");
    expect(out.filenames.bundle.endsWith(".omrkey")).toBe(true);

    // the unlock fragment carries the same 36-byte payload the QR prints
    const frag = out.unlockFragment;
    expect(frag.startsWith("#k=")).toBe(true);
    const b64url = frag.slice(3).replace(/-/g, "+").replace(/_/g, "/");
    const bytes = new Uint8Array(Buffer.from(b64url, "base64"));
    const unlocked = unpackUnlockQr(bytes);
    expect(unlocked.templateId).toBe(101);
    expect(unlocked.keyId).toBe(3);

    const opened = await openBundle(out.bundle, unlocked.key);
    expect(opened.payload.mcq.length).toBe(5);
    expect(opened.payload.short[0].answer).toBe("council");
    expect(opened.signatureValid).toBe(true);
  });

  it("layout hash binds the bundle to the exact sheet layout", async () => {
    const draft = defaultDraft();
    draft.spec = { ...defaultDraft().spec, mcqCount: 10, shortAnswerCount: 0 };
    for (let q = 1; q <= 10; q++) draft.mcqKeys[q] = "A";
    const kp = (await import("@iomr/schema")).generateKeypair();
    const out = await buildExport({ draft, signing: kp, keyId: 1, fonts: FONTS, pwaUrl: "https://iomr.vercel.app" });
    const manifest = await finalizeManifest(computeLayout(draft.spec));
    expect(out.bundle.layoutHash).toBe(manifest.layoutHash);
  });

  it("rejects an incomplete answer key", async () => {
    const draft = defaultDraft();
    draft.spec = { ...defaultDraft().spec, mcqCount: 10 };
    for (let q = 1; q <= 9; q++) draft.mcqKeys[q] = "A"; // missing q10
    const kp = (await import("@iomr/schema")).generateKeypair();
    await expect(
      buildExport({ draft, signing: kp, keyId: 1, fonts: FONTS, pwaUrl: "https://iomr.vercel.app" }),
    ).rejects.toThrow(/answer key incomplete/);
  });
});

describe("sheet spec sanity", () => {
  it("the default draft lays out cleanly on both papers", () => {
    const spec: AssessmentSpec = defaultDraft().spec;
    expect(() => computeLayout(spec)).not.toThrow();
    expect(() => computeLayout({ ...spec, paper: "Letter" })).not.toThrow();
  });
});

describe("buildExport with test sections", () => {
  it("carries the sectioned spec into the bundle and renders the sheet", async () => {
    const draft = defaultDraft();
    draft.spec = {
      title: "Placement Mock",
      templateId: 210,
      paper: "A4",
      mcqCount: 30,
      optionsPerQuestion: 4,
      shortAnswerCount: 2,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10, optionsPerQuestion: 5 },
        { id: "vocab", title: "Vocabulary", mcqCount: 10 },
      ],
    };
    for (let q = 1; q <= 30; q++) draft.mcqKeys[q] = "B";
    draft.shortKeys[31] = "council";
    draft.shortKeys[32] = "40";
    const kp = (await import("@iomr/schema")).generateKeypair();
    const out = await buildExport({ draft, signing: kp, keyId: 4, fonts: FONTS, pwaUrl: "https://iomr.vercel.app" });
    expect(out.sheetPdf.length).toBeGreaterThan(200_000);
    expect(out.unlockPdf.length).toBeGreaterThan(150_000);

    const opened = await openBundle(out.bundle, unpackUnlockQr(bytesOf(out.unlockFragment)).key);
    expect(opened.payload.spec.sections?.length).toBe(3);
    expect(opened.payload.mcq.length).toBe(30);
    expect(opened.signatureValid).toBe(true);

    // the exported sheet's layout hash matches a recomputation from the spec
    const manifest = await finalizeManifest(computeLayout(draft.spec));
    expect(out.bundle.layoutHash).toBe(manifest.layoutHash);
    expect(manifest.sectionBands?.length).toBe(3);
  });
});

function bytesOf(fragment: string): Uint8Array {
  const b64url = fragment.slice(3).replace(/-/g, "+").replace(/_/g, "/");
  return new Uint8Array(Buffer.from(b64url, "base64"));
}

describe("Scan QR export (learner autonomy)", () => {
  it("produces a self-contained scan link that opens the bundle on a phone", async () => {
    const draft = defaultDraft();
    draft.spec = { ...defaultDraft().spec, mcqCount: 8, shortAnswerCount: 0, releaseGrades: "auto" };
    for (let q = 1; q <= 8; q++) draft.mcqKeys[q] = "B";
    const kp = (await import("@iomr/schema")).generateKeypair();
    const out = await buildExport({ draft, signing: kp, keyId: 7, fonts: FONTS, pwaUrl: "https://iomr.vercel.app" });

    expect(out.releaseGrades).toBe("auto");
    expect(out.filenames.scanQr.endsWith("-scan-qr.pdf")).toBe(true);
    expect(out.scanQrPdf.length).toBeGreaterThan(150_000);
    expect(out.scanLink.startsWith("https://iomr.vercel.app#s=")).toBe(true);
    expect(out.scanLinkBytes).toBeLessThan(2900);

    // the same link, parsed by the student app's parser, opens the bundle
    const { parseScanLink, openBundle } = await import("@iomr/schema");
    const parsed = parseScanLink(out.scanLink);
    expect(parsed).not.toBeNull();
    expect(parsed!.templateId).toBe(draft.spec.templateId);
    const opened = await openBundle(parsed!.bundle, parsed!.key);
    expect(opened.payload.spec.releaseGrades).toBe("auto");
    expect(opened.payload.mcq.length).toBe(8);
    expect(opened.signatureValid).toBe(true);
  });

  it("rejects a bad student app URL before printing", async () => {
    const draft = defaultDraft();
    draft.spec = { ...defaultDraft().spec, mcqCount: 5, shortAnswerCount: 0 };
    for (let q = 1; q <= 5; q++) draft.mcqKeys[q] = "A";
    const kp = (await import("@iomr/schema")).generateKeypair();
    await expect(
      buildExport({ draft, signing: kp, keyId: 1, fonts: FONTS, pwaUrl: "not-a-url" }),
    ).rejects.toThrow(/http/);
  });
});
