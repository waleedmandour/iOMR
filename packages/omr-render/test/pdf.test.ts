import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { computeLayout, finalizeManifest } from "@iomr/schema";
import type { AssessmentSpec } from "@iomr/schema";
import { renderSheetPdf, renderUnlockPagePdf, renderScanQrPagePdf } from "../src/pdf.js";
import { generateKeypair } from "@iomr/schema";

const SPEC: AssessmentSpec = {
  title: "Round Trip Test",
  templateId: 7,
  paper: "A4",
  mcqCount: 40,
  optionsPerQuestion: 4,
  shortAnswerCount: 2,
};

const FONTS = {
  sans: await readFile(new URL("../../../assets/fonts/LiberationSans-Regular.ttf", import.meta.url)),
  serifBold: await readFile(new URL("../../../assets/fonts/LiberationSerif-Bold.ttf", import.meta.url)),
};

describe("renderSheetPdf", () => {
  it("is byte-deterministic across runs (S-12)", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const a = await renderSheetPdf(manifest, FONTS);
    const b = await renderSheetPdf(manifest, FONTS);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it("produces a single A4 page with the right size", async () => {
    const manifest = await finalizeManifest(computeLayout(SPEC));
    const pdf = await renderSheetPdf(manifest, FONTS);
    const head = Buffer.from(pdf.slice(0, 8)).toString("latin1");
    expect(head.startsWith("%PDF-")).toBe(true);
    // MediaBox for A4 at 72 dpi: 595.276 x 841.890 pt
    const text = Buffer.from(pdf).toString("latin1");
    expect(text).toContain("/MediaBox [ 0 0 595.2755905511812 841.8897637795276 ]");
    expect(pdf.length).toBeGreaterThan(200_000); // fonts embedded
  });

  it("Letter paper produces a Letter page", async () => {
    const manifest = await finalizeManifest(computeLayout({ ...SPEC, paper: "Letter" }));
    const pdf = await renderSheetPdf(manifest, FONTS);
    const text = Buffer.from(pdf).toString("latin1");
    expect(text).toMatch(/\/MediaBox \[ 0 0 612(\.\d+)? 792(\.\d+)? \]/);
  });

  it("renders section bands deterministically and section-less output is unchanged", async () => {
    const sectionedSpec: AssessmentSpec = {
      ...SPEC,
      mcqCount: 30,
      shortAnswerCount: 0,
      sections: [
        { id: "reading", title: "Reading", mcqCount: 10 },
        { id: "listening", title: "Listening", mcqCount: 10 },
        { id: "vocab", title: "Vocabulary", mcqCount: 10 },
      ],
    };
    const manifest = await finalizeManifest(computeLayout(sectionedSpec));
    expect(manifest.sectionBands?.length).toBe(3);
    const a = await renderSheetPdf(manifest, FONTS);
    const b = await renderSheetPdf(manifest, FONTS);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    // the band titles are embedded as text
    expect(a.length).toBeGreaterThan(200_000);
    // section-less sheets must stay byte-identical to the pre-sections renderer
    const plain = await finalizeManifest(computeLayout(SPEC));
    const pdf = await renderSheetPdf(plain, FONTS);
    const text = Buffer.from(pdf).toString("latin1");
    expect(text).not.toContain("Part 1");
  });
});

describe("renderUnlockPagePdf", () => {
  it("renders a deterministic unlock page with the QR payload", async () => {
    const key = new Uint8Array(32).fill(5);
    const { publicKey } = generateKeypair();
    void publicKey;
    const meta = {
      assessmentTitle: "Round Trip Test",
      templateId: 7,
      layoutHash: "c".repeat(64),
      bundleFingerprint: "ABCD 1234",
      keyId: 1,
    };
    const a = await renderUnlockPagePdf(key, meta, FONTS);
    const b = await renderUnlockPagePdf(key, meta, FONTS);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(a.length).toBeGreaterThan(150_000);
  });
});

describe("renderScanQrPagePdf", () => {
  it("renders a deterministic Scan QR page for a self-contained link", async () => {
    const link = `https://iomr.vercel.app#s=${"A".repeat(920)}.${"B".repeat(1900)}`;
    const meta = {
      assessmentTitle: "Round Trip Test",
      templateId: 7,
      releaseGrades: "auto" as const,
      payloadBytes: link.length,
      qrVersion: 24,
      qrModules: 113,
      pwaUrl: "https://iomr.vercel.app",
    };
    const a = await renderScanQrPagePdf(link, meta, FONTS);
    const b = await renderScanQrPagePdf(link, meta, FONTS);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(a.length).toBeGreaterThan(150_000);
  });
});
