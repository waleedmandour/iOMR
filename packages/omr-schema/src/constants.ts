/**
 * iOMR global constants — D-20: the product name lives HERE and changes in
 * one place. Geometry constants are integers in MICROMETRES (µm) per the
 * Phase 1 decision (audit H-01.5: cross-language float hashing diverges).
 * 1 mm = 1000 µm. 1 pt = 352.777… µm (1 pt = 1/72 in, 1 in = 25.4 mm).
 */

/** Millimetres → integer micrometres. */
export const mm = (x: number): number => Math.round(x * 1000);

export const APP = {
  name: "iOMR",
  titleLine: "iOMR Practice Test: Answer Sheet",
  creator: "Dr. Waleed Mandour",
  year: 2026,
  /** D-22 attribution footer, line order is normative. */
  footerAttribution: "Created by Dr. Waleed Mandour, 2026.",
  footerNotice:
    "Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge.",
} as const;

/** ArUco dictionary pinned by S-14 / LAYOUT-CONTRACT §2. */
export const DICT_NAME = "ARUCO_MIP_36h12" as const;
/** dictionaryCode registry (LAYOUT-CONTRACT §5): 1 = ARUCO_MIP_36h12. */
export const DICT_CODE_ARUCO_MIP_36H12 = 1;
export const DICTIONARY_CODES = { [DICT_NAME]: DICT_CODE_ARUCO_MIP_36H12 } as const;

/** Corner marker ids: TL, TR, BR, BL (LAYOUT-CONTRACT §2). */
export const CORNER_IDS = [0, 1, 2, 3] as const;
export const MARKER_SIDE_UM = mm(16.0);
export const MARKER_INSET_UM = mm(12.0);

/** Bubble geometry (LAYOUT-CONTRACT §3). */
export const BUBBLE_R_UM = mm(2.1);
export const PITCH_X_UM = mm(7.0);
/** Measurement window half-width = 1.6 r (LAYOUT-CONTRACT §3). */
export const WINDOW_UM = Math.round(BUBBLE_R_UM * 1.6);
/** Inner fill disc sampled by the grader = 0.7 r. */
export const FILL_DISC_FACTOR = 0.7;

/**
 * Personal-details zone (IELTS-inspired compact header, layout v5).
 * Left: Student ID and Section digit grids. Right: name and college write-in
 * boxes stacked on top of each other, with the template QR beneath them.
 */
export const ID_COLS = 7;
export const SECTION_COLS = 3;
export const GRID_ROWS = 10;
export const ID_ORIGIN_X_UM = mm(20.0);
export const SECTION_ORIGIN_X_UM = mm(80.0);
export const DIGIT_WRITE_BOX_UM = mm(5.0);
/** Gray field labels above the personal-details zone. */
export const PERSONAL_LABEL_Y_UM = mm(44.0);
/** Digit write boxes sit directly above each grid. */
export const WRITE_BOX_Y_UM = mm(47.5);
/** Digit bubble grid vertical origin and row pitch (compact, IELTS-like). */
export const GRID_Y0_UM = mm(56.5);
export const GRID_PITCH_UM = mm(5.0);
/** Right-hand column: stacked name/college boxes, x 112..172 mm. */
export const NAME_BOX_UM = [mm(112.0), mm(47.5), mm(60.0), mm(10.5)] as const;
export const COLLEGE_LABEL_Y_UM = mm(60.5);
export const COLLEGE_BOX_UM = [mm(112.0), mm(64.0), mm(60.0), mm(10.5)] as const;

/** Sheet QR position: right side of the personal-details zone (symbol bounds;
 * quiet zone is page whitespace). */
export const QR_X_UM = mm(154.0);
export const QR_Y_UM = mm(77.5);

/** Horizontal rule that separates the personal details from the test items. */
export const RULE_X_UM = mm(20.0);
export const RULE_W_UM = mm(170.0);
export const RULE_H_UM = 500; // 0.5 mm ink band

/** Question block column origins (fixture v3: two columns). */
export const QUESTION_COL_X_UM = [mm(32.0), mm(32.0 + 92.0)] as const;

/** Short-answer write boxes. */
export const SHORT_BOX_W_FULL_UM = mm(134.0);
export const SHORT_BOX_W_HALF_UM = mm(66.0);
export const SHORT_BOX_H_UM = mm(8.0);
export const SHORT_BOX_GAP_UM = mm(2.0);
export const SHORT_BOX_X_FULL_UM = mm(34.0);
export const SHORT_BOX_X_HALF_UM = [mm(34.0), mm(102.0)] as const;

/** Printer-margin floor (LAYOUT-CONTRACT §4: ≥ 6 mm for every element). */
export const PAGE_MARGIN_UM = mm(6.0);
/** Bubble-window page-margin floor used by the fixture linter. */
export const BUBBLE_MARGIN_UM = mm(10.0);

/** QR payload schema versions (LAYOUT-CONTRACT §5). */
export const TEMPLATE_QR_SCHEMA_VERSION = 2;
export const TEMPLATE_QR_BYTES = 24;
export const UNLOCK_QR_SCHEMA_VERSION = 1;
/** D-27: Unlock QR ≤ 50 B byte-mode (32 B key + ids). */
export const UNLOCK_QR_BYTES = 36;
export const UNLOCK_QR_MAX_BYTES = 50;

export const APP_MAX_MCQ = 40;
export const APP_MAX_SHORT_ANSWERS = 4;
export const APP_MAX_OPTIONS = 5;
/** Design limit on named test parts (Reading / Listening / …) per sheet. */
export const APP_MAX_SECTIONS = 6;

/**
 * Section header bands (printed parts). A band is inserted above the first
 * row of its part; rows below shift down so the band never enters a bubble
 * measurement window (window half-height 1.6 r ≈ 3.36 mm — audit pass 2):
 *  - part starts at a column's first row: the column shifts down 5 mm and
 *    the band sits between the digit grid and the shifted column headers;
 *  - part starts further down: rows below shift 5 mm and the band is
 *    centred in the ink-free zone between the two bubble windows.
 * Sectioned specs use a slightly tighter question pitch (−0.5 mm) so the
 * extra shifts still fit above the short-answer block on both papers.
 * Section-less specs keep the original pitch and geometry byte-for-byte.
 */
export const SECTION_BAND_H_UM = mm(3.0);
export const SECTION_TOP_SHIFT_UM = mm(5.0);
export const SECTION_ROW_SHIFT_UM = mm(5.0);
/** Question-pitch reduction applied to sectioned specs only. */
export const SECTION_PITCH_REDUCTION_UM = mm(0.5);
/** Band [x, w] per question column (clear of markers and the other column). */
export const SECTION_BAND_X_UM: ReadonlyArray<readonly [number, number]> = [
  [mm(20.0), mm(78.0)],
  [mm(112.0), mm(65.0)],
];
/** Band top offset below the digit grid for a part starting at row 0
 * (relative to qY0; the digit-grid window bottom is ≥ 6.6 mm above qY0). */
export const SECTION_BAND_TOP_ABOVE_QY0_UM = mm(5.2);

// ---------------------------------------------------------------------------
// Two-up layout (v7): two half-page sheets stacked on one portrait page
// (A5-landscape halves on A4; half-Letter on US Letter), separated by a
// dashed cut line. Each half is a COMPLETE sheet: title + HB instruction,
// name/college across the top, identity grids on the left, questions in
// two columns of 10 on the right, template QR and attribution line.
// Marker ids 0-3 belong to the TOP half, 4-7 to the BOTTOM half, so an
// uncut page is read as two independent sheets and a cut half is still
// scannable. Written answers: up to 2 rows fit below the question block
// (checked by the layout linter — anything that does not fit is blocked
// with a teacher-readable message). Named parts (sections) do not fit a
// half and are rejected with a clear error.
// ---------------------------------------------------------------------------
export const TWO_UP_MARKER_IDS: ReadonlyArray<ReadonlyArray<number>> = [
  [0, 1, 2, 3],
  [4, 5, 6, 7],
];
/** Half-local geometry (y measured from the half's top edge). */
export const TU_TITLE_Y_UM = mm(8.0);
export const TU_INSTR1_Y_UM = mm(13.6);
export const TU_INSTR2_Y_UM = mm(17.2);
export const TU_NAME_LABEL_Y_UM = mm(19.2);
export const TU_NAME_BOX_UM: ReadonlyArray<number> = [mm(106.0), mm(21.6), mm(48.0), mm(10.0)];
export const TU_COLLEGE_LABEL_Y_UM = mm(32.6);
export const TU_COLLEGE_BOX_UM: ReadonlyArray<number> = [mm(106.0), mm(35.0), mm(48.0), mm(10.0)];
export const TU_ID_LABEL_Y_UM = PERSONAL_LABEL_Y_UM; // 44 mm
export const TU_GRID_Y0_UM = mm(56.5); // same as the full-page grid: write boxes (47.5-52.5) clear the row-0 window
export const TU_GRID_PITCH_UM = mm(5.0);
export const TU_Q_COL_X_UM: ReadonlyArray<number> = [mm(106.0), mm(152.0)];
export const TU_Q_Y0_UM = mm(52.0);
export const TU_Q_PITCH_A4_UM = mm(6.0);
export const TU_Q_PITCH_LETTER_UM = mm(5.8);
export const TU_QR_RECT_UM: ReadonlyArray<number> = [mm(158.0), mm(20.0), mm(12.0), mm(12.0)];
/** Attribution line sits centred between the bottom markers' quiet zones.
 * Letter's half is 12 mm shorter — the bottom half's attribution must end
 * ≥ 6 mm above the PAGE bottom edge. */
export const TU_ATTRIBUTION_Y_UM = mm(133.0);
export const TU_ATTRIBUTION_Y_LETTER_UM = mm(130.8);
/** Written-answer boxes start below the question block (both papers). */
export const TU_TEXT_BOX_Y0_UM = mm(113.0);

export const PT_UM = 352.777; // 1 pt in µm (25.4 mm / 72 in * 1000)
