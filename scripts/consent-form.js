// Consent form for handwriting sample collection (iOMR spike 0.1).
// English, formal profile (Times New Roman, pure black), no cover, no TOC,
// signature lines via bottom-bordered table cells (no underscore decoration).
// Review H-06 fixes: keepNext on headings (no orphan heading at a page break),
// retention + withdrawal-channel wording, explicit model-training consent
// clause, D-22 attribution pair, canonical output into docs/templates/.
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, WidthType, BorderStyle, ShadingType, HeadingLevel,
} = require("docx");
const fs = require("fs");
const path = require("path");

const FONT = { ascii: "Times New Roman", eastAsia: "SimSun" };
const BLACK = "000000";
const LINE = { line: 312 }; // 1.3x

function body(text, opts = {}) {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { ...LINE, after: 100, ...(opts.spacing || {}) },
    children: [new TextRun({ text, size: 22, color: BLACK, font: FONT, ...(opts.run || {}) })],
  });
}

function label(text, opts = {}) {
  return new Paragraph({
    keepNext: true, // never strand a heading at the bottom of a page
    spacing: { ...LINE, before: opts.before ?? 120, after: 50 },
    children: [new TextRun({ text, bold: true, size: 22, color: BLACK, font: FONT })],
  });
}

function checklist(text, indentLeft = 360) {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    indent: { left: indentLeft, hanging: 360 },
    spacing: { ...LINE, after: 80 },
    children: [new TextRun({ text: "[   ]  " + text, size: 22, color: BLACK, font: FONT })],
  });
}

const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const cellBottom = { bottom: { style: BorderStyle.SINGLE, size: 6, color: BLACK }, top: noBorder, left: noBorder, right: noBorder };

function signatureRow(leftLabel, rightLabel) {
  const mk = (label2, width) => new TableCell({
    width: { size: width, type: WidthType.PERCENTAGE },
    borders: { top: noBorder, left: noBorder, right: noBorder, bottom: noBorder },
    margins: { top: 60, bottom: 0, left: 0, right: 240 },
    children: [
      new Paragraph({
        spacing: { before: 420, line: 312 },
        borders: { bottom: { style: BorderStyle.SINGLE, size: 6, color: BLACK } },
        children: [new TextRun({ text: " ", size: 22, font: FONT })],
      }),
      new Paragraph({
        spacing: { before: 40, after: 200, line: 276 },
        children: [new TextRun({ text: label2, size: 18, color: "444444", font: FONT })],
      }),
    ],
  });
  return new TableRow({
    cantSplit: true,
    children: [mk(leftLabel, 50), mk(rightLabel, 50)],
  });
}

function signatureTable() {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder,
               insideHorizontal: noBorder, insideVertical: noBorder },
    rows: [
      signatureRow("Participant - full name", "Writer code (assigned by organiser)"),
      signatureRow("Participant - signature", "Date (DD/MM/YYYY)"),
      signatureRow("Parent or guardian - full name (if under 18)", "Parent or guardian - signature"),
      signatureRow("Organiser - full name and role", "Organiser - signature and date"),
    ],
  });
}

const doc = new Document({
  styles: {
    default: {
      document: {
        run: { font: FONT, size: 22, color: BLACK },
        paragraph: { spacing: LINE },
      },
    },
  },
  sections: [{
    properties: {
      page: {
        size: { width: 11906, height: 16838 },
        margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
      },
    },
    children: [
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 40, line: 400, lineRule: "atLeast" },
        children: [new TextRun({ text: "Handwriting Sample Collection - Participant Consent Form", bold: true, size: 30, color: BLACK, font: FONT })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240, line: 312 },
        children: [new TextRun({ text: "Project: iOMR - an open-source answer-sheet scanning study. Created by Dr. Waleed Mandour, 2026. Not affiliated with IELTS, the British Council, IDP or Cambridge.", size: 18, color: "444444", font: FONT })],
      }),

      label("1. What you are asked to do"),
      body("You are invited to handwrite a short list of about 20 words on a collection sheet, copying each word exactly as printed beside its box (a few of the printed words are deliberately misspelled - please copy them as they appear). It takes about five minutes. You write in your normal hand, print or cursive, whatever is natural for you."),

      label("2. What is collected and how it is labelled"),
      body("The organiser photographs or scans your completed sheet. Each sheet is labelled only with a writer code (for example W07) - never your name. Alongside the sheet, the organiser records what each word was supposed to be, so the software can later be measured against what was actually written, including any misspellings you copied."),

      label("3. Why it is collected"),
      body("The samples are used to measure how accurately the project's on-device handwriting reading works, in particular whether it reads words literally without silently correcting spelling. Results are used as aggregate statistics (accuracy rates per condition). No grades, no personal assessment, and no connection to any real examination is involved."),

      label("4. Storage, privacy and retention"),
      body("Photographs and crops are stored on the organiser's device, in a private folder that is excluded from the project's public repository. They are never uploaded anywhere by the software itself. Aggregate results may be published in the project's documentation; your individual writing will not be identifiable from those statistics."),
      body("Retention: raw photographs and crops are deleted within 90 days of the aggregate results being compiled, unless you tick the optional public-dataset box below (in which case the images are kept under that separate consent). Signed paper consent forms are stored separately from the handwriting folders, accessible only to the organiser, and securely destroyed 12 months after collection."),

      label("5. Optional wider use (all separate opt-ins)"),
      body("Separately from the evaluation above, the project may want to publish example handwriting images (labelled with your writer code only) so that other developers can reproduce the measurements. Training or improving the project's handwriting-recognition software on your samples, and any other wider use, happens only if you tick the matching box. None of these are required to participate, and you may take part in the evaluation while declining all of them."),
      checklist("I consent to my handwriting samples being used for this project's evaluation as described above."),
      checklist("OPTIONAL - I additionally consent to my handwriting images being included in a publicly shared dataset, labelled with my writer code only."),
      checklist("OPTIONAL - I additionally consent to my handwriting samples being used to train or improve the project's handwriting-recognition models (models derived from them would carry the same project licence; you are not asked to consent to commercial use here)."),

      label("6. Voluntary participation and withdrawal"),
      body("Participation is voluntary. You may stop at any time before completing the sheet. You may withdraw your stored samples at any time before their scheduled deletion (see section 4) by contacting the organiser in writing, who will delete them and confirm the deletion. Already-published aggregate percentages cannot be altered retroactively, but they never identify you. Withdrawing has no consequences of any kind. Organiser contact details are printed at the end of this form and on the collection sheet's organiser copy."),

      label("7. Risks and benefits"),
      body("There are no foreseeable risks beyond those of ordinary handwriting; no sensitive personal data is collected. There is no payment or compensation. If this collection is carried out as part of research at a school or institution, the organiser must check the applicable ethics and data-protection requirements before collecting any samples."),

      label("8. Questions"),
      body("Questions about the collection, the writer codes, or deletion of your samples can be directed to the organiser named below.", { spacing: { after: 60 } }),
      body("Organiser contact: ______________________________________________"),

      new Paragraph({ spacing: { before: 160, after: 0, line: 312 }, children: [new TextRun({ text: "By ticking the boxes and signing below, I confirm that I have read and understood this form and that I consent to the participation of my handwriting samples as described. For participants under 18, a parent or guardian must also sign.", size: 22, color: BLACK, font: FONT })] }),

      signatureTable(),

      new Paragraph({
        spacing: { before: 240, line: 276 },
        children: [new TextRun({ text: "Created by Dr. Waleed Mandour, 2026.", size: 16, color: "444444", font: FONT })],
      }),
      new Paragraph({
        spacing: { after: 0, line: 276 },
        children: [new TextRun({ text: "Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge.", size: 16, color: "444444", font: FONT })],
      }),
    ],
  }],
});

const outPath = process.argv[2]
  || path.join(__dirname, "..", "docs", "templates", "consent-form.docx");
Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(outPath, buf);
  console.log("wrote", outPath, buf.length, "bytes");
});
