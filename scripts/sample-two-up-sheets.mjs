/**
 * Two-up sample sheet PDFs for the v0.3 brief ("send me sample PDFs to
 * print"): two-up A4/Letter at 20 and 10 questions (A-D and A-E), a
 * written-answers variant, plus a full-page A4 comparison sheet.
 * Deterministic bytes (fixed timestamps, vendored OFL fonts).
 *
 * Usage: node scripts/sample-two-up-sheets.mjs [outputDir]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeLayout, finalizeManifest } from "../packages/omr-schema/dist/index.js";
import { renderSheetPdf } from "../packages/omr-render/dist/index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, process.argv[2] ?? "../../download/two-up-samples");
const FONT_DIR = path.resolve(HERE, "../apps/desktop/public/fonts");

const FONTS = {
  sans: new Uint8Array(readFileSync(path.join(FONT_DIR, "LiberationSans-Regular.ttf"))),
  serifBold: new Uint8Array(readFileSync(path.join(FONT_DIR, "LiberationSerif-Bold.ttf"))),
};

const samples = [
  { name: "two-up-A4-20q-A-E.pdf", spec: { title: "Two-Up Sample A4 (20 questions, A-E)", templateId: 901, paper: "A4", mcqCount: 20, optionsPerQuestion: 5, shortAnswerCount: 0, sheetsPerPage: 2 } },
  { name: "two-up-A4-10q-A-D.pdf", spec: { title: "Two-Up Sample A4 (10 questions, A-D)", templateId: 902, paper: "A4", mcqCount: 10, optionsPerQuestion: 4, shortAnswerCount: 0, sheetsPerPage: 2 } },
  { name: "two-up-Letter-20q-A-D.pdf", spec: { title: "Two-Up Sample Letter (20 questions, A-D)", templateId: 903, paper: "Letter", mcqCount: 20, optionsPerQuestion: 4, shortAnswerCount: 0, sheetsPerPage: 2 } },
  { name: "two-up-A4-20q-2-written.pdf", spec: { title: "Two-Up Sample A4 (20 MCQ + 2 written)", templateId: 904, paper: "A4", mcqCount: 20, optionsPerQuestion: 4, shortAnswerCount: 2, sheetsPerPage: 2 } },
  { name: "full-page-A4-40q-comparison.pdf", spec: { title: "Full-Page Sample A4 (40 questions)", templateId: 905, paper: "A4", mcqCount: 40, optionsPerQuestion: 4, shortAnswerCount: 0 } },
];

mkdirSync(OUT, { recursive: true });
for (const s of samples) {
  const manifest = await finalizeManifest(computeLayout(s.spec));
  const bytes = await renderSheetPdf(manifest, FONTS, {
    title: s.spec.title,
    templateId: s.spec.templateId,
    layoutHash: manifest.layoutHash,
  });
  writeFileSync(path.join(OUT, s.name), bytes);
  console.log(`wrote ${s.name} (${bytes.length} bytes, layout v${manifest.layoutVersion})`);
}
