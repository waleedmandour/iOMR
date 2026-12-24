/* Regenerate the layout golden fixtures for layout v5. */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { computeLayout } from "../packages/omr-schema/dist/layout.js";
import { canonicalize } from "../packages/omr-schema/dist/canonical-json.js";

const GOLDEN = resolve(dirname(fileURLToPath(import.meta.url)), "../packages/omr-schema/test/golden");
const specs = {
  "a4-20q-4opt-2short": { title: "Class Quiz 1", templateId: 101, paper: "A4", mcqCount: 20, optionsPerQuestion: 4, shortAnswerCount: 2 },
  "a4-40q-5opt-0short": { title: "Full Mock", templateId: 7, paper: "A4", mcqCount: 40, optionsPerQuestion: 5, shortAnswerCount: 0 },
  "letter-12q-4opt-4short": { title: "Letter Quiz", templateId: 55, paper: "Letter", mcqCount: 12, optionsPerQuestion: 4, shortAnswerCount: 4 },
};

for (const [name, spec] of Object.entries(specs)) {
  const m = computeLayout(spec);
  writeFileSync(`${GOLDEN}/${name}.json`, canonicalize(m));
  console.log("regenerated", name, "layoutVersion", m.layoutVersion);
}
