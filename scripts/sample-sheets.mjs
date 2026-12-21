/* Render sample sheets with the merged v5 layout for visual inspection. */
import { readFileSync, writeFileSync } from "node:fs";
import { computeLayout, finalizeManifest } from "../packages/omr-schema/dist/index.js";
import { renderSheetPdf } from "../packages/omr-render/dist/index.js";

const FONTS = {
  sans: readFileSync("/home/z/my-project/assets/fonts/LiberationSans-Regular.ttf"),
  serifBold: readFileSync("/home/z/my-project/assets/fonts/LiberationSerif-Bold.ttf"),
};

const specs = [
  { title: "IELTS-style Practice Test", templateId: 42, paper: "A4", mcqCount: 40, optionsPerQuestion: 4, shortAnswerCount: 2 },
  { title: "Class Quiz 1", templateId: 101, paper: "A4", mcqCount: 20, optionsPerQuestion: 4, shortAnswerCount: 0 },
  {
    title: "Mock Exam Version A",
    templateId: 9,
    paper: "A4",
    mcqCount: 30,
    optionsPerQuestion: 4,
    shortAnswerCount: 2,
    sections: [
      { id: "reading", title: "Reading", mcqCount: 10 },
      { id: "listening", title: "Listening", mcqCount: 10, optionsPerQuestion: 5 },
      { id: "vocab", title: "Vocabulary", mcqCount: 10 },
    ],
  },
];

for (const spec of specs) {
  const manifest = await finalizeManifest(computeLayout(spec));
  const pdf = await renderSheetPdf(manifest, FONTS, { title: spec.title });
  const out = `/tmp/render/v5-${spec.templateId}-${spec.paper}.pdf`;
  writeFileSync(out, pdf);
  console.log("wrote", out, pdf.length, "bytes");
}
