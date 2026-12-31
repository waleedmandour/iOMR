/** Session assembly: scan draft + unlocked key + review confirmations → ScanResult. */
import {
  gradeLiteral,
  isBlank,
  scoreAnswers,
  type AnswerKeyPayload,
  type ScanResult,
  type SheetManifest,
} from "@iomr/schema";

export interface ReviewItem {
  kind: "mcq" | "short" | "id" | "section";
  q?: number;
  index?: number;
  marked: string[];
  literal: string | null;
  blank: boolean;
  zone: "AUTO_CONFIRMED" | "REVIEW";
  correct: boolean | null;
}

export interface DraftState {
  manifest: SheetManifest;
  pxPerMm: number;
  handwritingGate: boolean;
  /** which reader graded this draft (v1 | v2) — stored in every result */
  reader: "v1" | "v2";
  questions: Array<{ q: number; markedOptions: string[]; fills: number[]; zone: "AUTO_CONFIRMED" | "REVIEW" }>;
  idDigits: Array<{ col: number; digit: number | null; uncertain: boolean }>;
  sectionDigits: Array<{ col: number; digit: number | null; uncertain: boolean }>;
  crops: Array<{ index: number; q: number; inkFraction: number; w: number; h: number; gray: Float32Array }>;
  literals: Map<number, string | null>; // q → literal (null = blank/unread)
  scannedAt: string;
}

export function buildResult(draft: DraftState, key: AnswerKeyPayload): ScanResult {
  const mcq = draft.questions.map((qq) => {
    const keyEntry = key.mcq.find((k) => k.q === qq.q);
    const marked = qq.markedOptions as Array<"A" | "B" | "C" | "D" | "E">;
    const correct = marked.length === 1 && keyEntry ? marked[0] === keyEntry.option : null;
    return {
      q: qq.q,
      marked,
      fills: qq.fills,
      zone: qq.zone,
      correct,
    };
  });

  const short = draft.manifest.spec.shortAnswerCount > 0 ? draft.manifest.textBoxes.map((t) => {
    const keyEntry = key.short.find((k) => k.q === t.q);
    const crop = draft.crops.find((c) => c.index === t.index);
    const blank = crop ? isBlank(crop.inkFraction) : true;
    const literal = draft.literals.get(t.q) ?? null;
    const verdict = blank || literal === null ? { correct: null } : gradeLiteral(literal, keyEntry?.answer ?? "");
    return {
      q: t.q,
      blank,
      literal,
      zone: "REVIEW" as const,
      correct: verdict.correct,
    };
  }) : [];

  const score = scoreAnswers({
    mcq: mcq.map((m) => ({
      q: m.q,
      option: m.marked.length === 1 ? m.marked[0] : null,
      key: key.mcq.find((k) => k.q === m.q)?.option ?? "",
    })),
    short: short.map((s) => ({
      q: s.q,
      literal: s.literal,
      key: key.short.find((k) => k.q === s.q)?.answer ?? "",
      blank: s.blank,
    })),
  });

  const reviewCount =
    mcq.filter((m) => m.zone === "REVIEW").length +
    short.filter((s) => s.literal === null && !s.blank).length +
    (draft.idDigits.some((d) => d.uncertain) ? 1 : 0) +
    (draft.sectionDigits.some((d) => d.uncertain) ? 1 : 0);

  return {
    format: "iOMR scan result",
    version: 1,
    templateId: draft.manifest.spec.templateId,
    layoutHash: draft.manifest.layoutHash,
    paper: draft.manifest.page.paper,
    title: draft.manifest.spec.title,
    studentId: {
      digits: draft.idDigits.map((d) => d.digit),
      uncertain: draft.idDigits.some((d) => d.uncertain),
    },
    section: {
      digits: draft.sectionDigits.map((d) => d.digit),
      uncertain: draft.sectionDigits.some((d) => d.uncertain),
    },
    mcq,
    short,
    score,
    reviewCount,
    gradedAt: new Date().toISOString(),
    pipeline: {
      pxPerMm: +draft.pxPerMm.toFixed(2),
      handwritingGate: draft.handwritingGate,
      reviewFirst: true,
      reader: draft.reader,
    },
  };
}
