/**
 * computeLayout — the single source of sheet geometry (LAYOUT-CONTRACT §1,
 * D3). One function produces the whole manifest for an assessment spec; the
 * renderer and the scanner both consume the SAME manifest and never
 * recompute geometry. All coordinates are integers in micrometres.
 *
 * Layout v6 (IELTS-inspired compact header; v6 adds the erase instruction —
 * sheets printed with v5 or older must be reprinted): title and instructions on top,
 * a personal-details zone (Student ID and Section digit grids on the left,
 * name and college write-in boxes stacked on the right, template QR below
 * them), a solid separator rule, then the test items with named part bands.
 * Section-less specs keep the same compact header; specs with named parts
 * add header bands between question rows as before.
 */
import {
  APP,
  TU_ID_LABEL_Y_UM,
  TU_Q_COL_X_UM,
  TU_Q_Y0_UM,
  TU_Q_PITCH_A4_UM,
  TU_Q_PITCH_LETTER_UM,
  TU_GRID_Y0_UM,
  TU_GRID_PITCH_UM,
  TU_TITLE_Y_UM,
  TU_INSTR1_Y_UM,
  TU_INSTR2_Y_UM,
  TU_NAME_LABEL_Y_UM,
  TU_NAME_BOX_UM,
  TU_COLLEGE_LABEL_Y_UM,
  TU_COLLEGE_BOX_UM,
  TU_QR_RECT_UM,
  TU_ATTRIBUTION_Y_UM,
  TU_ATTRIBUTION_Y_LETTER_UM,
  TU_TEXT_BOX_Y0_UM,
  TWO_UP_MARKER_IDS,
  APP_MAX_MCQ,
  APP_MAX_OPTIONS,
  APP_MAX_SHORT_ANSWERS,
  BUBBLE_MARGIN_UM,
  BUBBLE_R_UM,
  COLLEGE_BOX_UM,
  COLLEGE_LABEL_Y_UM,
  CORNER_IDS,
  DIGIT_WRITE_BOX_UM,
  DICT_CODE_ARUCO_MIP_36H12,
  DICT_NAME,
  GRID_PITCH_UM,
  GRID_ROWS,
  GRID_Y0_UM,
  ID_COLS,
  ID_ORIGIN_X_UM,
  MARKER_INSET_UM,
  MARKER_SIDE_UM,
  NAME_BOX_UM,
  PAGE_MARGIN_UM,
  PERSONAL_LABEL_Y_UM,
  PITCH_X_UM,
  PT_UM,
  QR_X_UM,
  QR_Y_UM,
  QUESTION_COL_X_UM,
  RULE_H_UM,
  RULE_W_UM,
  RULE_X_UM,
  SECTION_BAND_H_UM,
  SECTION_BAND_TOP_ABOVE_QY0_UM,
  SECTION_BAND_X_UM,
  SECTION_COLS,
  SECTION_ORIGIN_X_UM,
  SECTION_PITCH_REDUCTION_UM,
  SECTION_ROW_SHIFT_UM,
  SECTION_TOP_SHIFT_UM,
  SHORT_BOX_GAP_UM,
  SHORT_BOX_H_UM,
  SHORT_BOX_W_FULL_UM,
  SHORT_BOX_W_HALF_UM,
  SHORT_BOX_X_FULL_UM,
  SHORT_BOX_X_HALF_UM,
  WINDOW_UM,
  WRITE_BOX_Y_UM,
  mm,
} from "./constants.js";
import { canonicalize } from "./canonical-json.js";
import { optionLetters } from "./types.js";
import type { AssessmentSpec, ManifestBase, OptionLetter, PaperFormat, RectUm, ResolvedSection, SheetManifest } from "./types.js";

export interface LayoutColumns {
  count: 1 | 2;
  rowsPerColumn: number;
}

/** Question block column plan: 1-10 → single column, 11-40 → two balanced
 * columns (economic use of the page width, IELTS answer-sheet style). */
export function questionColumns(mcqCount: number): LayoutColumns {
  if (mcqCount <= 10) return { count: 1, rowsPerColumn: mcqCount };
  return { count: 2, rowsPerColumn: Math.ceil(mcqCount / 2) };
}

/**
 * Validate + expand spec.sections into question ranges. Ranges are derived
 * from the running sum, so parts can never overlap or leave gaps. Throws a
 * descriptive (teacher-facing) error when the plan exceeds the sheet design
 * limits.
 */
export function resolveSections(spec: AssessmentSpec): ResolvedSection[] {
  const list = spec.sections ?? [];
  const out: ResolvedSection[] = [];
  let from = 1;
  for (const s of list) {
    const to = from + s.mcqCount - 1;
    if (to > spec.mcqCount) {
      throw new Error(
        `The test sections cover ${list.reduce((a, x) => a + x.mcqCount, 0)} questions, but the sheet design allows at most ${spec.mcqCount} per page. Reduce the questions per section so the total is ${spec.mcqCount} or less, or raise the total MCQ question count.`,
      );
    }
    out.push({
      id: s.id,
      title: s.title,
      from,
      to,
      options: s.optionsPerQuestion ?? spec.optionsPerQuestion,
    });
    from = to + 1;
  }
  return out;
}

/** Per-paper layout parameters (integer µm; vertical positions derive from
 * page height so both papers fit — audit C-03). The digit grid uses one
 * compact pitch on both papers (GRID_Y0_UM / GRID_PITCH_UM). */
export const PAPERS: Record<PaperFormat, PaperGeom> = {
  A4: {
    w: mm(210.0),
    h: mm(297.0),
    gridY0: GRID_Y0_UM,
    gridPitchY: GRID_PITCH_UM,
    ruleY: mm(107.0),
    part1Y: mm(108.1),
    qY0: mm(118.0),
    qPitchY: mm(6.0),
    footerY: mm(284.6),
    qrSize: mm(25.0),
  },
  Letter: {
    w: mm(215.9),
    h: mm(279.4),
    gridY0: GRID_Y0_UM,
    gridPitchY: GRID_PITCH_UM,
    ruleY: mm(105.5),
    part1Y: mm(106.6),
    qY0: mm(117.0),
    qPitchY: mm(5.8),
    footerY: mm(266.5), // raised vs fixture so the footer keeps the 6 mm margin
    qrSize: mm(22.0),
  },
};

/** Estimated ink rect for a left-placed single-line text block. */
function textRect(x: number, y: number, sizePt: number, text: string): RectUm {
  // Conservative width estimate: avg glyph ≈ 0.52 em, line box ≈ 1.1 em.
  const charW = Math.round(sizePt * PT_UM * 0.52);
  const h = Math.round(sizePt * PT_UM * 1.1);
  return [x, y, text.length * charW, h];
}

interface PaperGeom {
  w: number;
  h: number;
  gridY0: number;
  gridPitchY: number;
  ruleY: number;
  part1Y: number;
  qY0: number;
  qPitchY: number;
  footerY: number;
  qrSize: number;
}

function labelBox(
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  sizePt = 6,
): { text: string; sizePt: number; fill: "black"; rect: RectUm } {
  return { text, sizePt, fill: "black", rect: [x, y, w, h] };
}

/** Title block: centred on the page, font shrinks for long titles so the
 * line always fits inside the printer margins (16 pt → 12 pt floor). */
function titleBlock(text: string, pageW: number, y: number): { text: string; sizePt: number; rect: RectUm } {
  const maxW = pageW - 2 * PAGE_MARGIN_UM - mm(8);
  let sizePt = 16;
  const estW = (s: number): number => Math.round(text.length * s * PT_UM * 0.52);
  while (sizePt > 12 && estW(sizePt) > maxW) sizePt -= 2;
  const w = Math.min(estW(sizePt), maxW);
  const x = Math.max(mm(20), Math.round((pageW - w) / 2));
  const h = Math.round(sizePt * PT_UM * 1.15);
  return { text, sizePt, rect: [x, y, w, h] };
}

export function markerCenters(p: PaperGeom): Array<[number, number]> {
  const half = MARKER_SIDE_UM / 2;
  const xs = [MARKER_INSET_UM + half, p.w - MARKER_INSET_UM - half];
  const ys = [MARKER_INSET_UM + half, p.h - MARKER_INSET_UM - half];
  return [
    [xs[0], ys[0]],
    [xs[1], ys[0]],
    [xs[1], ys[1]],
    [xs[0], ys[1]],
  ];
}

/** Sanitize the assessment title to printable safe glyphs for print. */
export function safeTitle(title: string): string {
  const cleaned = title.replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
  return (cleaned.length ? cleaned : "Untitled assessment").slice(0, 80);
}

export function computeLayout(spec: AssessmentSpec): ManifestBase {
  if (spec.mcqCount < 1 || spec.mcqCount > APP_MAX_MCQ) {
    throw new Error(`mcqCount out of range 1..${APP_MAX_MCQ}`);
  }
  if (spec.sheetsPerPage === 2) {
    return computeTwoUpLayout(spec);
  }
  if (spec.shortAnswerCount > APP_MAX_SHORT_ANSWERS) {
    throw new Error(`shortAnswerCount out of range 0..${APP_MAX_SHORT_ANSWERS}`);
  }
  if (spec.optionsPerQuestion !== 4 && spec.optionsPerQuestion !== 5) {
    throw new Error("optionsPerQuestion must be 4 or 5");
  }
  const p = PAPERS[spec.paper];
  const options = spec.optionsPerQuestion;
  const letters = optionLetters.slice(0, options) as OptionLetter[];

  // --- named test parts (sections) ---------------------------------------
  // Ranges are derived from the running sum; options may be overridden per
  // part (A-D reading vs A-E listening). Section-less specs resolve to an
  // empty list and produce exactly the same geometry as before.
  const sections = resolveSections(spec);
  const sectionStart = new Map<number, ResolvedSection>();
  for (const s of sections) sectionStart.set(s.from, s);
  const optionsForQ = (q: number): number => {
    for (const s of sections) {
      if (q >= s.from && q <= s.to) return s.options;
    }
    return options;
  };
  // Sectioned specs use a slightly tighter question pitch so the extra
  // band shifts still fit between the digit grid and the answer boxes.
  const qPitchY = sections.length ? p.qPitchY - SECTION_PITCH_REDUCTION_UM : p.qPitchY;

  // --- markers ---------------------------------------------------------
  const centers = markerCenters(p);
  const markers = CORNER_IDS.map((id, i) => ({
    id,
    center: [centers[i][0], centers[i][1]] as [number, number],
    side: MARKER_SIDE_UM,
  }));

  // --- question bubbles ------------------------------------------------
  const cols = questionColumns(spec.mcqCount);

  // Per-column vertical shift from section bands: every part boundary
  // inserts extra space above its first row so the band ink stays clear of
  // the bubble measurement windows (all shifts are deterministic).
  const colShiftRows: number[][] = [];
  for (let c = 0; c < cols.count; c++) {
    const shifts: number[] = [];
    let acc = 0;
    for (let r = 0; r < cols.rowsPerColumn; r++) {
      const q = c * cols.rowsPerColumn + r + 1;
      if (q <= spec.mcqCount && sectionStart.has(q)) {
        acc += r === 0 ? SECTION_TOP_SHIFT_UM : SECTION_ROW_SHIFT_UM;
      }
      shifts.push(acc);
    }
    colShiftRows.push(shifts);
  }
  const rowY = (c: number, r: number): number =>
    p.qY0 + (colShiftRows[c]?.[r] ?? 0) + r * qPitchY;

  const bubbles: ManifestBase["bubbles"] = [];
  for (let qi = 0; qi < spec.mcqCount; qi++) {
    const col = cols.count === 1 ? 0 : Math.floor(qi / cols.rowsPerColumn);
    const row = cols.count === 1 ? qi : qi % cols.rowsPerColumn;
    const x0 = QUESTION_COL_X_UM[col];
    const y = rowY(col, row);
    const opts = optionsForQ(qi + 1);
    for (let k = 0; k < opts; k++) {
      bubbles.push({
        kind: "question",
        q: qi + 1,
        option: optionLetters[k],
        cx: x0 + k * PITCH_X_UM,
        cy: y,
        r: BUBBLE_R_UM,
      });
    }
  }

  // --- identifier digit grids (D-21) ------------------------------------
  // Each 5 mm write-box is horizontally CENTRED on its digit column
  // (bubble cx) so students shade the digit directly under the square
  // they wrote in — the old +500 offset skewed every square 3 mm right
  // of its bubble column (owner fix, 2026-12).
  const digitWriteBoxes: ManifestBase["digitWriteBoxes"] = [];
  for (const [grid, originX, nCols] of [
    ["id", ID_ORIGIN_X_UM, ID_COLS],
    ["section", SECTION_ORIGIN_X_UM, SECTION_COLS],
  ] as const) {
    for (let col = 0; col < nCols; col++) {
      digitWriteBoxes.push({
        grid,
        col,
        rect: [
          originX + col * PITCH_X_UM - Math.round(DIGIT_WRITE_BOX_UM / 2),
          WRITE_BOX_Y_UM,
          DIGIT_WRITE_BOX_UM,
          DIGIT_WRITE_BOX_UM,
        ],
      });
      for (let row = 0; row < GRID_ROWS; row++) {
        bubbles.push({
          kind: "digit",
          grid,
          col,
          row,
          value: row,
          cx: originX + col * PITCH_X_UM,
          cy: p.gridY0 + row * p.gridPitchY,
          r: BUBBLE_R_UM,
        });
      }
    }
  }

  // --- short-answer boxes: placed right below the question block so the
  //     sheet uses the paper economically (no fixed bottom band) ----------
  const textBoxes: ManifestBase["textBoxes"] = [];
  const nShort = spec.shortAnswerCount;
  let part2Y = 0;
  let boxY = 0;
  if (nShort > 0) {
    const twoCol = nShort > 2;
    const lastRowY = Math.max(
      ...Array.from({ length: cols.count }, (_, c) => rowY(c, cols.rowsPerColumn - 1)),
    );
    boxY = lastRowY + BUBBLE_R_UM + mm(10);
    part2Y = boxY - mm(5.5);
    for (let j = 0; j < nShort; j++) {
      const rowIdx = twoCol ? Math.floor(j / 2) : j;
      const colIdx = twoCol ? j % 2 : 0;
      const x = twoCol ? SHORT_BOX_X_HALF_UM[colIdx] : SHORT_BOX_X_FULL_UM;
      const w = twoCol ? SHORT_BOX_W_HALF_UM : SHORT_BOX_W_FULL_UM;
      const y = boxY + rowIdx * (SHORT_BOX_H_UM + SHORT_BOX_GAP_UM);
      textBoxes.push({
        index: j,
        q: spec.mcqCount + j + 1,
        rect: [x, y, w, SHORT_BOX_H_UM],
        baselineY: y + 6500,
      });
    }
  }

  // --- section bands (shaded part headers) ------------------------------
  const sectionBands: NonNullable<ManifestBase["sectionBands"]> = [];
  for (const s of sections) {
    const col = cols.count === 1 ? 0 : Math.floor((s.from - 1) / cols.rowsPerColumn);
    const row = cols.count === 1 ? s.from - 1 : (s.from - 1) % cols.rowsPerColumn;
    const [bx, bw] = SECTION_BAND_X_UM[Math.min(col, SECTION_BAND_X_UM.length - 1)];
    let bandY: number;
    if (row === 0) {
      // above the (shifted) column headers, below the digit-grid windows
      bandY = p.qY0 - SECTION_BAND_TOP_ABOVE_QY0_UM;
    } else {
      // centred in the ink-free zone between the bubble windows of the
      // rows above and below the boundary
      const gap = qPitchY + SECTION_ROW_SHIFT_UM;
      const zoneW = gap - 2 * WINDOW_UM;
      bandY = rowY(col, row) - WINDOW_UM - SECTION_BAND_H_UM - Math.round((zoneW - SECTION_BAND_H_UM) / 2);
    }
    sectionBands.push({ sectionId: s.id, from: s.from, to: s.to, rect: [bx, bandY, bw, SECTION_BAND_H_UM] });
  }

  // --- label ink (single source for renderer AND linter) ----------------
  const labels: ManifestBase["labelBoxes"] = [];
  // question-range headers beside each column (y follows the column shift)
  for (let c = 0; c < cols.count; c++) {
    const from = c * cols.rowsPerColumn + 1;
    const to = Math.min((c + 1) * cols.rowsPerColumn, spec.mcqCount);
    const x0 = QUESTION_COL_X_UM[c];
    labels.push(labelBox(`${from}-${to}`, x0 - 12000, rowY(c, 0) - 1200, 8000, 2400));
  }
  // option letter headers centered over every option column of that column
  // (max option count across the parts printed in that column — a 4-option
  // part under an A-E header simply has no E bubble on its rows)
  for (let c = 0; c < cols.count; c++) {
    const x0 = QUESTION_COL_X_UM[c];
    const q0 = c * cols.rowsPerColumn + 1;
    const q1 = Math.min((c + 1) * cols.rowsPerColumn, spec.mcqCount);
    let colMaxOpts = 0;
    for (let q = q0; q <= q1; q++) colMaxOpts = Math.max(colMaxOpts, optionsForQ(q));
    for (let k = 0; k < colMaxOpts; k++) {
      labels.push(labelBox(optionLetters[k], x0 + k * PITCH_X_UM - 3500, rowY(c, 0) - 6100, 7000, 2400));
    }
  }
  // digit row labels (0-9) left of each grid
  for (const originX of [ID_ORIGIN_X_UM, SECTION_ORIGIN_X_UM]) {
    for (let row = 0; row < GRID_ROWS; row++) {
      labels.push(
        labelBox(String(row), originX - 7800, p.gridY0 + row * p.gridPitchY - 1600, 4000, 3200),
      );
    }
  }
  // question numbers before the first option column
  for (const b of bubbles) {
    if (b.kind === "question" && b.option === letters[0]) {
      labels.push(labelBox(`${b.q}.`, b.cx - 9000, b.cy - 1600, 5000, 2900, 7));
    }
  }
  // short-answer numbers ("41.")
  for (const t of textBoxes) {
    labels.push(labelBox(`${t.q}.`, t.rect[0] + 800, t.rect[1] + 300, 5000, 2400, 6));
  }
  // section band titles: uppercase part name inside its band, auto-shrunk
  // so the longest label still fits the narrower second column
  for (let i = 0; i < sectionBands.length; i++) {
    const band = sectionBands[i];
    const s = sections.find((x) => x.id === band.sectionId);
    if (!s) continue; // unreachable — bands are built from sections
    const text = `Part ${i + 1} · ${s.title.toUpperCase()} (Questions ${s.from}-${s.to})`;
    const inner = band.rect[2] - 4000;
    const maxPt = inner / (text.length * 0.52 * PT_UM);
    const sizePt = Math.max(4.5, Math.min(6.5, maxPt));
    const charW = Math.round(sizePt * PT_UM * 0.52);
    const h = Math.round(sizePt * PT_UM * 1.1);
    labels.push({
      text,
      sizePt,
      fill: "black",
      rect: [band.rect[0] + 1500, band.rect[1] + Math.round((SECTION_BAND_H_UM - h) / 2), text.length * charW, h],
    });
  }

  // --- free text blocks --------------------------------------------------
  const title = safeTitle(spec.title);
  const sFirst = spec.mcqCount + 1;
  const sLast = spec.mcqCount + nShort;
  const instr1 =
    "Use an HB pencil only. Write your name and college in BLOCK CAPITALS. To change an answer, erase it completely.";
  const instr2 = `Questions 1-${spec.mcqCount}: shade ONE bubble completely per question.`;
  const instr3 =
    nShort > 0
      ? `Questions ${sFirst}-${sLast}: write your answers in the numbered boxes.`
      : "";
  const instr3Block: ManifestBase["textBlocks"] =
    nShort > 0
      ? [{ id: "instr3", text: instr3, sizePt: 8, font: "sans", rect: textRect(20000, mm(40.0), 8, instr3) }]
      : [];
  const part2Block: ManifestBase["textBlocks"] =
    nShort > 0
      ? [{ id: "part2", text: "Part 2: Written answers", sizePt: 8, font: "sans", bold: true, rect: textRect(20000, part2Y, 8, "Part 2: Written answers") }]
      : [];
  // "Part 1" heading only when no named part bands exist (bands carry the
  // part titles themselves for sectioned specs).
  const part1Block: ManifestBase["textBlocks"] =
    sections.length === 0
      ? [{ id: "part1", text: "Part 1: Multiple choice questions", sizePt: 8, font: "sans", bold: true, rect: textRect(20000, p.part1Y, 8, "Part 1: Multiple choice questions") }]
      : [];
  const titleLine = `${title} - Answer Sheet`;
  const titleFit = titleBlock(titleLine, p.w, mm(15.5));
  const titleText =
    titleFit.rect[0] + titleFit.rect[2] > p.w - PAGE_MARGIN_UM
      ? titleBlock(title, p.w, mm(15.5))
      : titleFit;
  const textBlocks: ManifestBase["textBlocks"] = [
    { id: "title", text: titleText.text, sizePt: titleText.sizePt, font: "serif", bold: true, rect: titleText.rect },
    { id: "instr1", text: instr1, sizePt: 8, font: "sans", rect: textRect(20000, mm(32.5), 8, instr1) },
    { id: "instr2", text: instr2, sizePt: 8, font: "sans", rect: textRect(20000, mm(36.25), 8, instr2) },
    ...instr3Block,
    ...part1Block,
    ...part2Block,
    { id: "nameLabel", text: "Student name (block capitals):", sizePt: 7, font: "sans", gray: true, rect: textRect(112000, PERSONAL_LABEL_Y_UM, 7, "Student name (block capitals):") },
    { id: "collegeLabel", text: "College:", sizePt: 7, font: "sans", gray: true, rect: textRect(112000, COLLEGE_LABEL_Y_UM, 7, "College:") },
    { id: "idLabel", text: `Student ID (${ID_COLS} digits):`, sizePt: 7, font: "sans", gray: true, rect: textRect(20000, PERSONAL_LABEL_Y_UM, 7, `Student ID (${ID_COLS} digits):`) },
    { id: "sectionLabel", text: "Section:", sizePt: 7, font: "sans", gray: true, rect: textRect(80000, PERSONAL_LABEL_Y_UM, 7, "Section:") },
    { id: "footer1", text: APP.footerAttribution, sizePt: 6.5, font: "sans", rect: textRect(34000, p.footerY, 6.5, APP.footerAttribution) },
    { id: "footer2", text: APP.footerNotice, sizePt: 6.5, font: "sans", gray: true, rect: textRect(34000, p.footerY + 3800, 6.5, APP.footerNotice) },
  ];

  // The manifest spec must stay a pure function of sheet geometry: the
  // grading-policy field releaseGrades is stripped (key deleted, never
  // undefined — canonicalize would emit null) so the layout hash keeps
  // binding GEOMETRY only and bundles exported before the field existed
  // stay verifiable.
  // sheetsPerPage is part of the geometry ONLY when two-up: absent and 1
  // produce the SAME canonical manifest, so bundles exported before the
  // field existed (and sheets printed from them) stay verifiable.
  const { releaseGrades: _releaseGrades, sheetsPerPage: _sheetsPerPage, ...geometrySpecNoSpp } = spec;
  void _releaseGrades;
  const geometrySpec = { ...geometrySpecNoSpp };
  const manifest: ManifestBase = {
    layoutVersion: 6,
    app: APP.name,
    spec: { ...geometrySpec, title },
    page: { w: p.w, h: p.h, paper: spec.paper },
    dictionary: DICT_NAME,
    dictionaryCode: DICT_CODE_ARUCO_MIP_36H12,
    markers,
    header: {
      nameBox: { rect: [...NAME_BOX_UM] as RectUm, machineRead: false },
      collegeBox: { rect: [...COLLEGE_BOX_UM] as RectUm, machineRead: false },
      studentIdGrid: {
        origin: [ID_ORIGIN_X_UM, p.gridY0],
        cols: ID_COLS,
        rows: GRID_ROWS,
        machineRead: true,
        expectedDigits: ID_COLS,
      },
      sectionGrid: {
        origin: [SECTION_ORIGIN_X_UM, p.gridY0],
        cols: SECTION_COLS,
        rows: GRID_ROWS,
        machineRead: true,
        expectedDigits: SECTION_COLS,
      },
    },
    digitWriteBoxes,
    bubbles,
    textBoxes,
    qr: { rect: [QR_X_UM, QR_Y_UM, p.qrSize, p.qrSize] },
    ...(sectionBands.length ? { sectionBands } : {}),
    labelBoxes: labels,
    textBlocks,
    rules: [{ rect: [RULE_X_UM, p.ruleY, RULE_W_UM, RULE_H_UM] }],
    footerY: p.footerY,
  };
  checkLayout(manifest);
  return manifest;
}

/**
 * Layout-contract linter — fails the BUILD, not the scan. Extends fixture
 * v3 check_layout() with text-ink clearance for every manifest element.
 * Throws with a descriptive message on the first violation.
 */
export function checkLayout(manifest: ManifestBase): void {
  const { w, h } = manifest.page;
  const rectsIntersect = (a: RectUm, b: RectUm, pad = 0): boolean =>
    !(a[0] + a[2] + pad <= b[0] || b[0] + b[2] + pad <= a[0] ||
      a[1] + a[3] + pad <= b[1] || b[1] + b[3] + pad <= a[1]);

  const markerRects = manifest.markers.map(
    (m) => [m.center[0] - m.side / 2, m.center[1] - m.side / 2, m.side, m.side] as RectUm,
  );
  const QUIET = 4000;

  const fail = (msg: string): never => {
    throw new Error(`layout contract violation: ${msg}`);
  };

  // 1. page fit with >= 6 mm printer margin
  const inPage = (r: RectUm, what: string, margin = PAGE_MARGIN_UM): void => {
    if (r[0] < margin || r[1] < margin || r[0] + r[2] > w - margin || r[1] + r[3] > h - margin) {
      fail(`${what} outside printer margins: ${JSON.stringify(r)}`);
    }
  };
  for (const t of manifest.textBlocks) inPage(t.rect, `text ${t.id}`);
  for (const t of manifest.textBoxes) inPage(t.rect, `textBox ${t.index}`);
  for (const b of manifest.digitWriteBoxes) inPage(b.rect, `writeBox ${b.grid}/${b.col}`);
  for (const lb of manifest.labelBoxes) inPage(lb.rect, `label ${lb.text}`);
  for (const band of manifest.sectionBands ?? []) inPage(band.rect, `section band ${band.sectionId}`);
  for (const hb of [manifest.header.nameBox.rect, manifest.header.collegeBox.rect]) {
    inPage(hb, "header box");
  }
  inPage(manifest.qr.rect, "qr");
  for (const r of manifest.rules) inPage(r.rect, "rule");
  for (const b of manifest.bubbles) {
    const win = [b.cx - WINDOW_UM, b.cy - WINDOW_UM, 2 * WINDOW_UM, 2 * WINDOW_UM] as RectUm;
    if (win[0] < BUBBLE_MARGIN_UM || win[1] < BUBBLE_MARGIN_UM ||
        win[0] + win[2] > w - BUBBLE_MARGIN_UM || win[1] + win[3] > h - BUBBLE_MARGIN_UM) {
      fail(`bubble window outside margins: ${JSON.stringify(b)}`);
    }
  }

  // 2. fiducial quiet zones: all non-bubble ink keeps >= 4 mm. The bubble
  //    grids sit 1.9 mm from the marker edge on purpose (measured safe,
  //    spikes 0.2/0.4; real-photo confirmation is a Stage B gate).
  const quietInk = [
    ...manifest.textBoxes.map((x) => x.rect),
    ...manifest.digitWriteBoxes.map((x) => x.rect),
    manifest.header.nameBox.rect,
    manifest.header.collegeBox.rect,
    manifest.qr.rect,
    ...manifest.labelBoxes.map((x) => x.rect),
    ...manifest.textBlocks.map((x) => x.rect),
    ...(manifest.sectionBands ?? []).map((x) => x.rect),
    ...manifest.rules.map((x) => x.rect),
  ];
  for (const t of quietInk) {
    for (const mr of markerRects) {
      if (rectsIntersect(t, mr, QUIET)) fail(`quiet-zone violation: ${JSON.stringify(t)}`);
    }
  }

  // 3. no other ink inside a bubble measurement window (audit review pass 2)
  const inkRects: Array<[string, RectUm]> = [
    ...manifest.digitWriteBoxes.map((x) => [`writeBox ${x.grid}/${x.col}`, x.rect] as [string, RectUm]),
    ...manifest.textBoxes.map((x) => [`textBox ${x.index}`, x.rect] as [string, RectUm]),
    ...manifest.labelBoxes.map((x) => [`label ${x.text}`, x.rect] as [string, RectUm]),
    ...manifest.textBlocks.map((x) => [`text ${x.id}`, x.rect] as [string, RectUm]),
    ...(manifest.sectionBands ?? []).map((x) => [`section band ${x.sectionId}`, x.rect] as [string, RectUm]),
    ...manifest.rules.map((x) => ["rule", x.rect] as [string, RectUm]),
    ["qr", manifest.qr.rect],
    ["nameBox", manifest.header.nameBox.rect],
    ["collegeBox", manifest.header.collegeBox.rect],
  ];
  for (const b of manifest.bubbles) {
    const win = [b.cx - WINDOW_UM, b.cy - WINDOW_UM, 2 * WINDOW_UM, 2 * WINDOW_UM] as RectUm;
    for (const [name, r] of inkRects) {
      if (rectsIntersect(r, win)) fail(`${name} enters bubble window ${JSON.stringify(b)}`);
    }
  }

  // 4. bubble ink stays >= 1.5 mm clear of marker ink (measured rule)
  for (const b of manifest.bubbles) {
    const ink = [b.cx - b.r, b.cy - b.r, 2 * b.r, 2 * b.r] as RectUm;
    for (const mr of markerRects) {
      if (rectsIntersect(ink, mr, 1500)) fail(`bubble too close to marker: ${JSON.stringify(b)}`);
    }
  }

  // 5. pairwise: boxes / QR / write boxes / section bands must not collide
  const boxes: Array<[string, RectUm]> = [
    ["qr", manifest.qr.rect],
    ["nameBox", manifest.header.nameBox.rect],
    ["collegeBox", manifest.header.collegeBox.rect],
    ...manifest.textBoxes.map((x) => [`textBox ${x.index}`, x.rect] as [string, RectUm]),
    ...manifest.digitWriteBoxes.map((x) => [`writeBox ${x.grid}/${x.col}`, x.rect] as [string, RectUm]),
    ...(manifest.sectionBands ?? []).map((x) => [`section band ${x.sectionId}`, x.rect] as [string, RectUm]),
  ];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (rectsIntersect(boxes[i][1], boxes[j][1], 0)) {
        fail(`${boxes[i][0]} collides with ${boxes[j][0]}`);
      }
    }
  }
}

/** Canonical JSON (RFC 8785) of the manifest WITHOUT the hash field. */
export function canonicalManifest(manifest: ManifestBase): string {
  return canonicalize(manifest);
}

/** SHA-256 over the canonical manifest — attach as layoutHash. */
export async function layoutHashOf(manifest: ManifestBase): Promise<string> {
  const { canonicalHash } = await import("./canonical-json.js");
  return canonicalHash(manifest);
}

/** Full manifest including hash. */
export async function finalizeManifest(manifest: ManifestBase): Promise<SheetManifest> {
  return { ...manifest, layoutHash: await layoutHashOf(manifest) };
}

// ---------------------------------------------------------------------------
// Two-up layout (v7): two half-page sheets stacked on one portrait page.
// Each half is a complete sheet with its own four corner markers (ids 0-3
// top, 4-7 bottom) so an uncut page is read as two sheets and a cut half
// is still scannable. Bubble diameter (4.2 mm) and all pitches are kept.
// ---------------------------------------------------------------------------

interface HalfGeom {
  /** full-page y of the half's top edge */
  originY: number;
  /** half height */
  hHalf: number;
  /** question row pitch */
  qPitchY: number;
  markerIds: readonly number[];
}

/**
 * Two-up manifest. Requires mcqCount ≤ 20 (two columns of 10 on the right
 * of each half); named parts (sections) do not fit a half page and throw a
 * teacher-readable error. Everything that does not fit is caught by the
 * layout-contract linter (checkLayout runs before returning).
 */
export function computeTwoUpLayout(spec: AssessmentSpec): ManifestBase {
  if (spec.mcqCount > 20) {
    throw new Error("Two-up sheets hold at most 20 multiple-choice questions (two columns of 10 per half). Choose one sheet per page for longer tests.");
  }
  if (spec.sections?.length) {
    throw new Error("Named test parts (section header bands) do not fit on two-up sheets. Use one sheet per page to print parts.");
  }
  if (spec.shortAnswerCount > 2) {
    throw new Error("Two-up sheets fit at most 2 written-answer boxes per half (one row of 2). Reduce the written answers or use one sheet per page.");
  }

  const p = PAPERS[spec.paper];
  const hHalf = Math.floor(p.h / 2);
  const qPitchY = spec.paper === "A4" ? TU_Q_PITCH_A4_UM : TU_Q_PITCH_LETTER_UM;
  const halves: HalfGeom[] = [
    { originY: 0, hHalf, qPitchY, markerIds: TWO_UP_MARKER_IDS[0] },
    { originY: hHalf, hHalf, qPitchY, markerIds: TWO_UP_MARKER_IDS[1] },
  ];

  const options = spec.optionsPerQuestion;
  const letters = optionLetters.slice(0, options) as OptionLetter[];
  const cols = questionColumns(spec.mcqCount); // ≤ 10 → 1 col, 11-20 → 2 cols of ≤ 10

  const markers: ManifestBase["markers"] = [];
  const bubbles: ManifestBase["bubbles"] = [];
  const digitWriteBoxes: ManifestBase["digitWriteBoxes"] = [];
  const textBoxes: ManifestBase["textBoxes"] = [];
  const labels: ManifestBase["labelBoxes"] = [];
  const textBlocks: ManifestBase["textBlocks"] = [];
  const qrs: NonNullable<ManifestBase["qrs"]> = [];

  const title = safeTitle(spec.title);
  const instr1 =
    "Use an HB pencil only. Write your name and college in BLOCK CAPITALS. To change an answer, erase it completely.";
  const instr2 = `Questions 1-${spec.mcqCount}: shade ONE bubble completely per question.`;

  for (const half of halves) {
    const oy = half.originY;
    const y = (local: number): number => oy + local;

    // --- markers (half-local inset identical to the full-page rule) ---
    const centers = markerCenters({ ...p, h: half.hHalf } as PaperGeom);
    half.markerIds.forEach((id, i) => {
      markers.push({
        id,
        center: [centers[i][0], y(centers[i][1])],
        side: MARKER_SIDE_UM,
      });
    });

    // --- digit grids (identity grids on the LEFT) ---
    for (const [grid, originX, nCols] of [
      ["id", ID_ORIGIN_X_UM, ID_COLS],
      ["section", SECTION_ORIGIN_X_UM, SECTION_COLS],
    ] as const) {
      for (let col = 0; col < nCols; col++) {
        digitWriteBoxes.push({
          grid,
          col,
          rect: [
            originX + col * PITCH_X_UM - Math.round(DIGIT_WRITE_BOX_UM / 2),
            y(WRITE_BOX_Y_UM),
            DIGIT_WRITE_BOX_UM,
            DIGIT_WRITE_BOX_UM,
          ],
        });
        for (let row = 0; row < GRID_ROWS; row++) {
          bubbles.push({
            kind: "digit",
            grid,
            col,
            row,
            value: row,
            cx: originX + col * PITCH_X_UM,
            cy: y(TU_GRID_Y0_UM + row * TU_GRID_PITCH_UM),
            r: BUBBLE_R_UM,
          });
        }
      }
    }

    // --- questions (two columns of 10 on the RIGHT) ---
    for (let qi = 0; qi < spec.mcqCount; qi++) {
      const col = cols.count === 1 ? 0 : Math.floor(qi / cols.rowsPerColumn);
      const row = cols.count === 1 ? qi : qi % cols.rowsPerColumn;
      const x0 = TU_Q_COL_X_UM[col];
      const cy = y(TU_Q_Y0_UM + row * half.qPitchY);
      for (let k = 0; k < options; k++) {
        bubbles.push({
          kind: "question",
          q: qi + 1,
          option: optionLetters[k],
          cx: x0 + k * PITCH_X_UM,
          cy,
          r: BUBBLE_R_UM,
        });
      }
      if (bubbles.length && optionLetters[0]) {
        // first column: the number sits between the section-grid window and
        // the first option window (5 mm gap); second column has room to spare
        const numX = col === 0 ? 97400 : x0 - 9000;
        labels.push(labelBox(`${qi + 1}.`, numX, cy - 1600, 5000, 2900, 7));
      }
    }
    // column range labels + option letter headers
    for (let c = 0; c < cols.count; c++) {
      const from = c * cols.rowsPerColumn + 1;
      const to = Math.min((c + 1) * cols.rowsPerColumn, spec.mcqCount);
      const x0 = TU_Q_COL_X_UM[c];
      const headY = y(TU_Q_Y0_UM - 1200);
      labels.push(labelBox(`${from}-${to}`, x0 - 12000, headY - 1200, 8000, 2400));
      for (let k = 0; k < options; k++) {
        labels.push(labelBox(optionLetters[k], x0 + k * PITCH_X_UM - 3500, headY - 6100 + 6100 - 6100, 7000, 2400));
      }
      // fix option-letter label y (above the first bubble row, clear of the
      // range label): place at headY - 4900
      labels.splice(labels.length - options, options);
      for (let k = 0; k < options; k++) {
        labels.push(labelBox(optionLetters[k], x0 + k * PITCH_X_UM - 3500, headY - 4900, 7000, 2400));
      }
      void headY;
    }

    // digit row labels (0-9) left of each grid
    for (const originX of [ID_ORIGIN_X_UM, SECTION_ORIGIN_X_UM]) {
      for (let row = 0; row < GRID_ROWS; row++) {
        labels.push(
          labelBox(String(row), originX - 7800, y(TU_GRID_Y0_UM + row * TU_GRID_PITCH_UM - 1600), 4000, 3200),
        );
      }
    }

    // --- header text blocks ---
    const titleLine = `${title} - Answer Sheet`;
    const titleFit = titleBlockTwoUp(titleLine, p.w);
    textBlocks.push({ id: `title-${halves.indexOf(half)}`, text: titleFit.text, sizePt: titleFit.sizePt, font: "serif", bold: true, rect: [titleFit.rect[0], y(titleFit.rect[1]), titleFit.rect[2], titleFit.rect[3]] });
    textBlocks.push({ id: `instr1-${halves.indexOf(half)}`, text: instr1, sizePt: 7, font: "sans", rect: textRect(34000, y(TU_INSTR1_Y_UM), 7, instr1) });
    textBlocks.push({ id: `instr2-${halves.indexOf(half)}`, text: instr2, sizePt: 7, font: "sans", rect: textRect(34000, y(TU_INSTR2_Y_UM), 7, instr2) });
    textBlocks.push({ id: `nameLabel-${halves.indexOf(half)}`, text: "Student name (block capitals):", sizePt: 7, font: "sans", gray: true, rect: textRect(106000, y(TU_NAME_LABEL_Y_UM), 7, "Student name (block capitals):") });
    textBlocks.push({ id: `collegeLabel-${halves.indexOf(half)}`, text: "College:", sizePt: 7, font: "sans", gray: true, rect: textRect(106000, y(TU_COLLEGE_LABEL_Y_UM), 7, "College:") });
    textBlocks.push({ id: `idLabel-${halves.indexOf(half)}`, text: `Student ID (${ID_COLS} digits):`, sizePt: 7, font: "sans", gray: true, rect: textRect(20000, y(TU_ID_LABEL_Y_UM), 7, `Student ID (${ID_COLS} digits):`) });
    textBlocks.push({ id: `sectionLabel-${halves.indexOf(half)}`, text: "Section:", sizePt: 7, font: "sans", gray: true, rect: textRect(mm(72), y(TU_ID_LABEL_Y_UM), 7, "Section:") });

    // header write-in boxes (full-page rects)
    const nameRect: RectUm = [TU_NAME_BOX_UM[0], y(TU_NAME_BOX_UM[1]), TU_NAME_BOX_UM[2], TU_NAME_BOX_UM[3]];
    const collegeRect: RectUm = [TU_COLLEGE_BOX_UM[0], y(TU_COLLEGE_BOX_UM[1]), TU_COLLEGE_BOX_UM[2], TU_COLLEGE_BOX_UM[3]];
    if (halves.indexOf(half) === 0) {
      // stored once in the header (both halves use the same local geometry;
      // the scanner reads them per half via the y range)
      void nameRect;
      void collegeRect;
    }

    // --- template QR per half ---
    qrs.push({ rect: [TU_QR_RECT_UM[0], y(TU_QR_RECT_UM[1]), TU_QR_RECT_UM[2], TU_QR_RECT_UM[3]], sheetIndex: halves.indexOf(half) });

    // --- written answers (one row of up to 2 boxes below the questions) ---
    const nShort = spec.shortAnswerCount;
    if (nShort > 0) {
      for (let j = 0; j < nShort; j++) {
        const colIdx = j % 2;
        const x = SHORT_BOX_X_HALF_UM[colIdx];
        const w = SHORT_BOX_W_HALF_UM;
        const ty = y(TU_TEXT_BOX_Y0_UM);
        textBoxes.push({
          index: halves.indexOf(half) * 4 + j,
          q: spec.mcqCount + j + 1,
          rect: [x, ty, w, SHORT_BOX_H_UM],
          baselineY: ty + 6500,
        });
        labels.push(labelBox(`${spec.mcqCount + j + 1}.`, x + 800, ty + 300, 5000, 2400, 6));
      }
    }

    // --- attribution line (single line, centred, clear of all markers) ---
    const attribution = `${APP.footerAttribution} ${APP.footerNotice}`;
    const attrW = attribution.length * Math.round(5.5 * PT_UM * 0.52);
    const attrY = spec.paper === "A4" ? TU_ATTRIBUTION_Y_UM : TU_ATTRIBUTION_Y_LETTER_UM;
    textBlocks.push({
      id: `footer-${halves.indexOf(half)}`,
      text: attribution,
      sizePt: 5.5,
      font: "sans",
      gray: true,
      rect: [Math.max(PAGE_MARGIN_UM, Math.round((p.w - attrW) / 2)), y(attrY), attrW, Math.round(5.5 * PT_UM * 1.2)],
    });
  }

  // header (schema requires one studentIdGrid/sectionGrid + name/college
  // boxes; both halves share the same local geometry — the scanner reads
  // each half through its y range)
  const manifest: ManifestBase = {
    layoutVersion: 7,
    app: APP.name,
    spec: { ...spec, title, sheetsPerPage: 2 },
    page: { w: p.w, h: p.h, paper: spec.paper },
    dictionary: DICT_NAME,
    dictionaryCode: DICT_CODE_ARUCO_MIP_36H12,
    markers,
    header: {
      nameBox: { rect: [TU_NAME_BOX_UM[0], TU_NAME_BOX_UM[1], TU_NAME_BOX_UM[2], TU_NAME_BOX_UM[3]] as RectUm, machineRead: false },
      collegeBox: { rect: [TU_COLLEGE_BOX_UM[0], TU_COLLEGE_BOX_UM[1], TU_COLLEGE_BOX_UM[2], TU_COLLEGE_BOX_UM[3]] as RectUm, machineRead: false },
      studentIdGrid: {
        origin: [ID_ORIGIN_X_UM, TU_GRID_Y0_UM],
        cols: ID_COLS,
        rows: GRID_ROWS,
        machineRead: true,
        expectedDigits: ID_COLS,
      },
      sectionGrid: {
        origin: [SECTION_ORIGIN_X_UM, TU_GRID_Y0_UM],
        cols: SECTION_COLS,
        rows: GRID_ROWS,
        machineRead: true,
        expectedDigits: SECTION_COLS,
      },
    },
    digitWriteBoxes,
    bubbles,
    textBoxes,
    qr: { rect: [TU_QR_RECT_UM[0], TU_QR_RECT_UM[1], TU_QR_RECT_UM[2], TU_QR_RECT_UM[3]] },
    qrs,
    cutLine: { y: hHalf },
    sheets: halves.map((half) => ({ markerIds: [...half.markerIds], origin: [0, half.originY] })),
    labelBoxes: labels,
    textBlocks,
    rules: [],
    footerY: TU_ATTRIBUTION_Y_UM,
  };
  checkLayout(manifest);
  return manifest;
}

/** Title block for half-width sheets (12 pt floor, centred). */
function titleBlockTwoUp(text: string, pageW: number): { text: string; sizePt: number; rect: RectUm } {
  const maxW = pageW - 2 * PAGE_MARGIN_UM - mm(12);
  let sizePt = 12;
  const estW = (s: number): number => Math.round(text.length * s * PT_UM * 0.52);
  while (sizePt > 9 && estW(sizePt) > maxW) sizePt -= 1;
  const w = Math.min(estW(sizePt), maxW);
  const centered = Math.round((pageW - w) / 2);
  const x = Math.max(mm(34), Math.min(centered, pageW - PAGE_MARGIN_UM - w));
  const h = Math.round(sizePt * PT_UM * 1.15);
  return { text, sizePt, rect: [x, TU_TITLE_Y_UM, w, h] };
}
