/**
 * Runtime + static types for iOMR data that crosses a trust boundary.
 * Zod parses at every boundary (manifests from QR/bundle import, scan
 * results from another device, bundles from disk).
 */
import { z } from "zod";

export const rectUm = z.tuple([z.number().int(), z.number().int(), z.number().int(), z.number().int()]);
export type RectUm = z.infer<typeof rectUm>; // [x, y, w, h]

export const paperFormat = z.enum(["A4", "Letter"]);
export type PaperFormat = z.infer<typeof paperFormat>;

export const assessmentSpecSchema = z.object({
  title: z.string().min(1).max(80),
  templateId: z.number().int().min(1).max(65535),
  paper: paperFormat,
  mcqCount: z.number().int().min(1).max(40),
  optionsPerQuestion: z.union([z.literal(4), z.literal(5)]),
  shortAnswerCount: z.number().int().min(0).max(4),
});
export type AssessmentSpec = z.infer<typeof assessmentSpecSchema>;

export const optionLetters = ["A", "B", "C", "D", "E"] as const;
export type OptionLetter = (typeof optionLetters)[number];

/** Sheet manifest, layout version 4 (integer µm; superset of fixture v3). */
export const manifestSchema = z.object({
  layoutVersion: z.literal(4),
  app: z.literal("iOMR"),
  spec: assessmentSpecSchema,
  page: z.object({
    w: z.number().int(),
    h: z.number().int(),
    paper: paperFormat,
  }),
  dictionary: z.literal("ARUCO_MIP_36h12"),
  dictionaryCode: z.literal(1),
  markers: z
    .array(
      z.object({
        id: z.number().int(),
        center: z.tuple([z.number().int(), z.number().int()]),
        side: z.number().int(),
      }),
    )
    .length(4),
  header: z.object({
    nameBox: z.object({ rect: rectUm, machineRead: z.literal(false) }),
    collegeBox: z.object({ rect: rectUm, machineRead: z.literal(false) }),
    studentIdGrid: z.object({
      origin: z.tuple([z.number().int(), z.number().int()]),
      cols: z.number().int(),
      rows: z.number().int(),
      machineRead: z.literal(true),
      expectedDigits: z.number().int(),
    }),
    sectionGrid: z.object({
      origin: z.tuple([z.number().int(), z.number().int()]),
      cols: z.number().int(),
      rows: z.number().int(),
      machineRead: z.literal(true),
      expectedDigits: z.number().int(),
    }),
  }),
  digitWriteBoxes: z.array(
    z.object({
      grid: z.enum(["id", "section"]),
      col: z.number().int(),
      rect: rectUm,
    }),
  ),
  bubbles: z.array(
    z.union([
      z.object({
        kind: z.literal("question"),
        q: z.number().int(),
        option: z.enum(["A", "B", "C", "D", "E"]),
        cx: z.number().int(),
        cy: z.number().int(),
        r: z.number().int(),
        /** Marks the pristine (unfilled) sheet — the product sheet has none. */
        filled: z.boolean().optional(),
      }),
      z.object({
        kind: z.literal("digit"),
        grid: z.enum(["id", "section"]),
        col: z.number().int(),
        row: z.number().int(),
        value: z.number().int(),
        cx: z.number().int(),
        cy: z.number().int(),
        r: z.number().int(),
        filled: z.boolean().optional(),
      }),
    ]),
  ),
  textBoxes: z.array(
    z.object({
      index: z.number().int(),
      q: z.number().int(),
      rect: rectUm,
      baselineY: z.number().int(),
    }),
  ),
  qr: z.object({ rect: rectUm }),
  labelBoxes: z.array(
    z.object({
      text: z.string(),
      sizePt: z.number(),
      fill: z.enum(["black", "gray"]),
      rect: rectUm,
    }),
  ),
  textBlocks: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      sizePt: z.number(),
      font: z.enum(["sans", "serif"]),
      bold: z.boolean().optional(),
      gray: z.boolean().optional(),
      rect: rectUm,
    }),
  ),
  footerY: z.number().int(),
  layoutHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type SheetManifest = z.infer<typeof manifestSchema>;

/** Manifest before the hash is attached. */
export type ManifestBase = Omit<SheetManifest, "layoutHash">;

/** Encrypted + signed answer-key bundle (D-27), the `.omrkey` file. */
export const answerKeyPayloadSchema = z.object({
  format: z.literal("iOMR answer key"),
  version: z.literal(1),
  templateId: z.number().int().min(1).max(65535),
  layoutHash: z.string().length(64),
  paper: paperFormat,
  /** Full assessment spec so the scanner can recompute the layout
   * deterministically and verify it against layoutHash. */
  spec: assessmentSpecSchema,
  mcq: z.array(z.object({ q: z.number().int(), option: z.enum(["A", "B", "C", "D", "E"]) })),
  short: z.array(z.object({ q: z.number().int(), answer: z.string().max(80) })),
});
export type AnswerKeyPayload = z.infer<typeof answerKeyPayloadSchema>;

export const answerKeyBundleSchema = z.object({
  format: z.literal("iOMR answer key bundle"),
  version: z.literal(1),
  templateId: z.number().int().min(1).max(65535),
  layoutHash: z.string().length(64),
  algorithm: z.literal("AES-256-GCM"),
  signatureAlgorithm: z.literal("Ed25519"),
  nonce: z.string(), // base64, 12 bytes (96-bit fresh nonce per D-27)
  ciphertext: z.string(), // base64, AES-GCM over canonical payload, AAD-bound
  signature: z.string(), // base64 Ed25519 detached signature (D-27)
  publicKey: z.string(), // base64 raw Ed25519 public key (32 B)
  createdAt: z.string(),
});
export type AnswerKeyBundle = z.infer<typeof answerKeyBundleSchema>;

export const zoneSchema = z.enum(["AUTO_CONFIRMED", "REVIEW"]);
export type Zone = z.infer<typeof zoneSchema>;

/** Scan result produced by the student PWA (canonical archive, D-28). */
export const scanResultSchema = z.object({
  format: z.literal("iOMR scan result"),
  version: z.literal(1),
  templateId: z.number().int(),
  layoutHash: z.string(),
  paper: paperFormat,
  title: z.string(),
  studentId: z.object({
    digits: z.array(z.number().int().nullable()),
    uncertain: z.boolean(),
  }),
  section: z.object({
    digits: z.array(z.number().int().nullable()),
    uncertain: z.boolean(),
  }),
  mcq: z.array(
    z.object({
      q: z.number().int(),
      marked: z.array(z.enum(["A", "B", "C", "D", "E"])),
      fills: z.array(z.number()),
      zone: zoneSchema,
      correct: z.boolean().nullable(),
    }),
  ),
  short: z.array(
    z.object({
      q: z.number().int(),
      blank: z.boolean(),
      literal: z.string().nullable(),
      zone: zoneSchema,
      correct: z.boolean().nullable(),
    }),
  ),
  score: z.object({
    mcqCorrect: z.number().int(),
    shortCorrect: z.number().int(),
    total: z.number().int(),
    max: z.number().int(),
  }),
  reviewCount: z.number().int(),
  gradedAt: z.string(),
  pipeline: z.record(z.string(), z.unknown()).optional(),
});
export type ScanResult = z.infer<typeof scanResultSchema>;
