/**
 * computeLayout — the single source of sheet geometry (LAYOUT-CONTRACT §1,
 * D3). One function produces the whole manifest for an assessment spec; the
 * renderer and the scanner both consume the SAME manifest and never
 * recompute geometry. All coordinates are integers in micrometres.
 *
 * Ports fixture v3 (eval/spikes/0.4-layout/build_sheet.py) to a
 * configurable assessment spec (D-25 general tool), and extends the v3
 * linter to every manifest element including text ink.
 */
import {
  APP,
  APP_MAX_MCQ,
  APP_MAX_OPTIONS,
  APP_MAX_SHORT_ANSWERS,
  BUBBLE_MARGIN_UM,
  BUBBLE_R_UM,
  COLLEGE_BOX_UM,
  CORNER_IDS,
  DIGIT_WRITE_BOX_UM,
  DICT_CODE_ARUCO_MIP_36H12,
  DICT_NAME,
  GRID_ROWS,
  ID_COLS,
  ID_ORIGIN_X_UM,
  MARKER_INSET_UM,
  MARKER_SIDE_UM,
  NAME_BOX_UM,
  PAGE_MARGIN_UM,
  PITCH_X_UM,
  PT_UM,
  QR_X_UM,
  QR_Y_UM,
  QUESTION_COL_X_UM,
  SECTION_COLS,
  SECTION_ORIGIN_X_UM,
  SHORT_BOX_GAP_UM,
  SHORT_BOX_H_UM,
  SHORT_BOX_W_FULL_UM,
  SHORT_BOX_W_HALF_UM,
  SHORT_BOX_X_FULL_UM,
  SHORT_BOX_X_HALF_UM,
  WINDOW_UM,
  mm,
} from "./constants.js";
import { canonicalize } from "./canonical-json.js";
import { optionLetters } from "./types.js";
import type { AssessmentSpec, ManifestBase, OptionLetter, PaperFormat, RectUm, SheetManifest } from "./types.js";

interface PaperGeom {
  w: number;
  h: number;
  gridY0: number;
  gridPitchY: number;
  qY0: number;
  qPitchY: number;
  boxY: number;
  footerY: number;
  qrSize: number;
}

/** Per-paper layout parameters (fixture v3, integer µm; vertical positions
 * derive from page height so both papers fit — audit C-03). */
export const PAPERS: Record<PaperFormat, PaperGeom> = {
  A4: {
    w: mm(210.0),
    h: mm(297.0),
    gridY0: mm(68.5),
    gridPitchY: mm(6.5),
    qY0: mm(137.0),
    qPitchY: mm(6.5),
    boxY: mm(264.5),
    footerY: mm(284.6),
    qrSize: mm(25.0),
  },
  Letter: {
    w: mm(215.9),
    h: mm(279.4),
    gridY0: mm(67.5),
    gridPitchY: mm(5.8),
    qY0: mm(131.0),
    qPitchY: mm(5.9),
    boxY: mm(248.0),
    footerY: mm(266.5), // raised vs fixture so the footer keeps the 6 mm margin
    qrSize: mm(22.0),
  },
};

export interface LayoutColumns {
  count: 1 | 2;
  rowsPerColumn: number;
}

/** Question block column plan: 1-20 → single column, 21-40 → two. */
export function questionColumns(mcqCount: number): LayoutColumns {
  if (mcqCount <= 20) return { count: 1, rowsPerColumn: mcqCount };
  return { count: 2, rowsPerColumn: Math.ceil(mcqCount / 2) };
}

/** Estimated ink rect for a left-placed single-line text block. */
function textRect(x: number, y: number, sizePt: number, text: string): RectUm {
  // Conservative width estimate: avg glyph ≈ 0.52 em, line box ≈ 1.1 em.
  const charW = Math.round(sizePt * PT_UM * 0.52);
  const h = Math.round(sizePt * PT_UM * 1.1);
  return [x, y, text.length * charW, h];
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
  if (spec.shortAnswerCount > APP_MAX_SHORT_ANSWERS) {
    throw new Error(`shortAnswerCount out of range 0..${APP_MAX_SHORT_ANSWERS}`);
  }
  if (spec.optionsPerQuestion !== 4 && spec.optionsPerQuestion !== 5) {
    throw new Error("optionsPerQuestion must be 4 or 5");
  }
  const p = PAPERS[spec.paper];
  const options = spec.optionsPerQuestion;
  const letters = optionLetters.slice(0, options) as OptionLetter[];

  // --- markers ---------------------------------------------------------
  const centers = markerCenters(p);
  const markers = CORNER_IDS.map((id, i) => ({
    id,
    center: [centers[i][0], centers[i][1]] as [number, number],
    side: MARKER_SIDE_UM,
  }));

  // --- question bubbles ------------------------------------------------
  const bubbles: ManifestBase["bubbles"] = [];
  const cols = questionColumns(spec.mcqCount);
  for (let qi = 0; qi < spec.mcqCount; qi++) {
    const col = cols.count === 1 ? 0 : Math.floor(qi / cols.rowsPerColumn);
    const row = cols.count === 1 ? qi : qi % cols.rowsPerColumn;
    const x0 = QUESTION_COL_X_UM[col];
    const y = p.qY0 + row * p.qPitchY;
    for (let k = 0; k < options; k++) {
      bubbles.push({
        kind: "question",
        q: qi + 1,
        option: letters[k],
        cx: x0 + k * PITCH_X_UM,
        cy: y,
        r: BUBBLE_R_UM,
      });
    }
  }

  // --- identifier digit grids (D-21) ------------------------------------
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
          originX + col * PITCH_X_UM + 500,
          mm(58.5),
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

  // --- short-answer boxes -----------------------------------------------
  const textBoxes: ManifestBase["textBoxes"] = [];
  const nShort = spec.shortAnswerCount;
  if (nShort > 0) {
    const twoCol = nShort > 2;
    for (let j = 0; j < nShort; j++) {
      const rowIdx = twoCol ? Math.floor(j / 2) : j;
      const colIdx = twoCol ? j % 2 : 0;
      const x = twoCol ? SHORT_BOX_X_HALF_UM[colIdx] : SHORT_BOX_X_FULL_UM;
      const w = twoCol ? SHORT_BOX_W_HALF_UM : SHORT_BOX_W_FULL_UM;
      const y = p.boxY + rowIdx * (SHORT_BOX_H_UM + SHORT_BOX_GAP_UM);
      textBoxes.push({
        index: j,
        q: spec.mcqCount + j + 1,
        rect: [x, y, w, SHORT_BOX_H_UM],
        baselineY: y + 6500,
      });
    }
  }

  // --- label ink (single source for renderer AND linter) ----------------
  const labels: ManifestBase["labelBoxes"] = [];
  // question-range headers beside each column
  for (let c = 0; c < cols.count; c++) {
    const from = c * cols.rowsPerColumn + 1;
    const to = Math.min((c + 1) * cols.rowsPerColumn, spec.mcqCount);
    const x0 = QUESTION_COL_X_UM[c];
    labels.push(labelBox(`${from}-${to}`, x0 - 12000, p.qY0 - 1200, 8000, 2400));
  }
  // A-E option labels centered over every option column (audit C-03)
  for (let c = 0; c < cols.count; c++) {
    const x0 = QUESTION_COL_X_UM[c];
    for (let k = 0; k < options; k++) {
      labels.push(labelBox(letters[k], x0 + k * PITCH_X_UM - 3500, p.qY0 - 6100, 7000, 2400));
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

  // --- free text blocks --------------------------------------------------
  const title = safeTitle(spec.title);
  const sFirst = spec.mcqCount + 1;
  const sLast = spec.mcqCount + nShort;
  const instr1 = `Instructions: use a black or dark blue pen. Questions 1-${spec.mcqCount}: shade ONE bubble completely per question.`;
  const instr2 =
    nShort > 0
      ? `Questions ${sFirst}-${sLast}: write inside the boxes, NO MORE THAN TWO WORDS AND/OR A NUMBER. Write name and college in BLOCK CAPITALS.`
      : "Write name and college in BLOCK CAPITALS.";
  const titleText = `${title} — Answer Sheet`;
  const textBlocks: ManifestBase["textBlocks"] = [
    { id: "title", text: titleText, sizePt: 16, font: "serif", bold: true, rect: textRect(34000, 17500, 16, titleText) },
    { id: "instr1", text: instr1, sizePt: 8, font: "sans", rect: textRect(20000, 32500, 8, instr1) },
    { id: "instr2", text: instr2, sizePt: 8, font: "sans", rect: textRect(20000, 37500, 8, instr2) },
    { id: "nameLabel", text: "Student name (block capitals):", sizePt: 7, font: "sans", gray: true, rect: textRect(20000, 42500, 7, "Student name (block capitals):") },
    { id: "collegeLabel", text: "College:", sizePt: 7, font: "sans", gray: true, rect: textRect(95000, 42500, 7, "College:") },
    { id: "idLabel", text: `Student ID (${ID_COLS} digits):`, sizePt: 7, font: "sans", gray: true, rect: textRect(20000, 55400, 7, `Student ID (${ID_COLS} digits):`) },
    { id: "sectionLabel", text: "Section:", sizePt: 7, font: "sans", gray: true, rect: textRect(80000, 55400, 7, "Section:") },
    { id: "footer1", text: APP.footerAttribution, sizePt: 6.5, font: "sans", rect: textRect(34000, p.footerY, 6.5, APP.footerAttribution) },
    { id: "footer2", text: APP.footerNotice, sizePt: 6.5, font: "sans", gray: true, rect: textRect(34000, p.footerY + 3800, 6.5, APP.footerNotice) },
  ];

  const manifest: ManifestBase = {
    layoutVersion: 4,
    app: APP.name,
    spec: { ...spec, title },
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
    labelBoxes: labels,
    textBlocks,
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
  for (const hb of [manifest.header.nameBox.rect, manifest.header.collegeBox.rect]) {
    inPage(hb, "header box");
  }
  inPage(manifest.qr.rect, "qr");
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

  // 5. pairwise: boxes / QR / write boxes must not collide
  const boxes: Array<[string, RectUm]> = [
    ["qr", manifest.qr.rect],
    ["nameBox", manifest.header.nameBox.rect],
    ["collegeBox", manifest.header.collegeBox.rect],
    ...manifest.textBoxes.map((x) => [`textBox ${x.index}`, x.rect] as [string, RectUm]),
    ...manifest.digitWriteBoxes.map((x) => [`writeBox ${x.grid}/${x.col}`, x.rect] as [string, RectUm]),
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
