/**
 * Teacher-side assessment model + export pipeline (pure, Node-testable).
 * Browser/Tauri adapters consume the byte outputs from here.
 */
import {
  answerKeyPayloadSchema,
  computeLayout,
  finalizeManifest,
  generateKeypair,
  keyFingerprint,
  layoutHashMatches,
  makeBundle,
  makeScanLink,
  packUnlockQr,
  randomKey,
  safeFilename,
  type AnswerKeyBundle,
  type AnswerKeyPayload,
  type AssessmentSpec,
} from "@iomr/schema";
import { renderSheetPdf, renderUnlockPagePdf, renderScanQrPagePdf, qrMatrixFor, type RenderFonts } from "@iomr/render";

export interface AssessmentDraft {
  spec: AssessmentSpec;
  /** MCQ answer key: option letter per question number. */
  mcqKeys: Record<number, string>;
  /** Short-answer expected strings (literal, variants expanded at grade time). */
  shortKeys: Record<number, string>;
}

export const defaultDraft = (): AssessmentDraft => ({
  spec: {
    title: "Class Quiz 1",
    templateId: 101,
    paper: "A4",
    mcqCount: 20,
    optionsPerQuestion: 4,
    // Written (handwritten) answers are optional: 0 keeps the sheet MCQ-only.
    shortAnswerCount: 0,
    // Marks stay teacher-only until the teacher releases them from the
    // dashboard; "auto" shows the score in the scan app right after the
    // student confirms the review.
    releaseGrades: "off",
  },
  mcqKeys: {},
  shortKeys: {},
});

export interface ExportInputs {
  draft: AssessmentDraft;
  /** Teacher signing keypair (D-27). Generated once, stored locally. */
  signing: { privateKey: Uint8Array; publicKey: Uint8Array };
  /** Unlock key id counter (increments per export). */
  keyId: number;
  fonts: RenderFonts;
  /** Student app URL — becomes the self-contained Scan QR link. */
  pwaUrl: string;
  /** Fixed creation timestamp for reproducible exports (default: fixed). */
  timestamp?: number;
}

export interface ExportResult {
  sheetPdf: Uint8Array;
  unlockPdf: Uint8Array;
  scanQrPdf: Uint8Array;
  bundle: AnswerKeyBundle;
  bundleJson: string;
  unlockFragment: string;
  scanLink: string;
  scanLinkBytes: number;
  releaseGrades: "auto" | "off";
  keyFingerprint: string;
  layoutHash: string;
  filenames: { sheet: string; bundle: string; unlock: string; scanQr: string };
}

/** Build the full teacher export from a draft. */
export async function buildExport(inputs: ExportInputs): Promise<ExportResult> {
  const { draft, signing, fonts } = inputs;
  const manifest = await finalizeManifest(computeLayout(draft.spec));
  const mcq = Object.entries(draft.mcqKeys)
    .map(([q, option]) => ({ q: Number(q), option: option.toUpperCase() as "A" | "B" | "C" | "D" | "E" }))
    .sort((a, b) => a.q - b.q);
  if (mcq.length !== draft.spec.mcqCount) {
    throw new Error(`answer key incomplete: ${mcq.length}/${draft.spec.mcqCount} MCQ entries`);
  }
  const short = Object.entries(draft.shortKeys)
    .map(([q, answer]) => ({ q: Number(q), answer }))
    .sort((a, b) => a.q - b.q);
  if (short.length !== draft.spec.shortAnswerCount) {
    throw new Error(`short answers incomplete: ${short.length}/${draft.spec.shortAnswerCount} entries`);
  }
  const payload: AnswerKeyPayload = answerKeyPayloadSchema.parse({
    format: "iOMR answer key",
    version: 1,
    templateId: draft.spec.templateId,
    layoutHash: manifest.layoutHash,
    paper: draft.spec.paper,
    spec: draft.spec,
    mcq,
    short,
  });
  const key = randomKey();
  const bundle = await makeBundle(payload, key, signing);
  const sheetPdf = await renderSheetPdf(manifest, fonts, { title: draft.spec.title });
  const unlockPdf = await renderUnlockPagePdf(key, {
    assessmentTitle: draft.spec.title,
    templateId: draft.spec.templateId,
    layoutHash: manifest.layoutHash,
    bundleFingerprint: await bundleFingerprintOf(bundle),
    keyId: inputs.keyId,
  }, fonts);
  const unlockPayload = packUnlockQr({ templateId: draft.spec.templateId, keyId: inputs.keyId, key });
  const unlockFragment = unlockFragmentOf(unlockPayload);
  const releaseGrades = draft.spec.releaseGrades ?? "off";
  // Self-contained Scan QR: one phone-camera scan imports the encrypted
  // bundle + unlock key and lands on the scanner (learner autonomy).
  const scanLink = makeScanLink(inputs.pwaUrl, bundle, {
    templateId: draft.spec.templateId,
    keyId: inputs.keyId,
    key,
  });
  const qr = qrMatrixFor(new TextEncoder().encode(scanLink), "L");
  const scanQrPdf = await renderScanQrPagePdf(scanLink, {
    assessmentTitle: draft.spec.title,
    templateId: draft.spec.templateId,
    releaseGrades,
    payloadBytes: scanLink.length,
    qrVersion: qr.version,
    qrModules: qr.n,
    pwaUrl: inputs.pwaUrl.trim().replace(/\/+$/, ""),
  }, fonts);
  const base = safeFilename(draft.spec.title.replace(/\s+/g, "-").toLowerCase());
  return {
    sheetPdf,
    unlockPdf,
    scanQrPdf,
    bundle,
    bundleJson: JSON.stringify(bundle, null, 2),
    unlockFragment,
    scanLink,
    scanLinkBytes: scanLink.length,
    releaseGrades,
    keyFingerprint: await keyFingerprint(signing.publicKey),
    layoutHash: manifest.layoutHash,
    filenames: {
      sheet: `${base}-sheet-${draft.spec.paper.toLowerCase()}.pdf`,
      bundle: `${base}.omrkey`,
      unlock: `${base}-unlock-qr.pdf`,
      scanQr: `${base}-scan-qr.pdf`,
    },
  };
}

async function bundleFingerprintOf(bundle: AnswerKeyBundle): Promise<string> {
  // short fingerprint over the ciphertext prefix — for the printed page
  let acc = 0;
  for (const c of bundle.ciphertext.slice(0, 64)) acc = (acc * 31 + c.charCodeAt(0)) >>> 0;
  const hex = acc.toString(16).padStart(8, "0").toUpperCase();
  return (hex.match(/.{4}/g) ?? []).join(" ");
}

function unlockFragmentOf(payload: Uint8Array): string {
  let bin = "";
  for (const b of payload) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `#k=${b64}`;
}

/** Verify a bundle against a manifest hash prefix (used by import + tests). */
export function bundleMatchesLayout(bundle: AnswerKeyBundle, layoutHash: string): boolean {
  return bundle.layoutHash === layoutHash;
}

void layoutHashMatches;
