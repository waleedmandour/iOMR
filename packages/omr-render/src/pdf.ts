/**
 * Vector print renderer: manifest → deterministic print-ready PDF (pdf-lib).
 * The renderer NEVER recomputes geometry (D3): every dx/dy is a literal
 * manifest value. All bytes are deterministic (fixed timestamps, vendored
 * OFL fonts embedded unsubset — S-12).
 *
 * Fonts arrive as bytes so the same code runs in Node tests, the browser,
 * and the Tauri webview. The owner's Typst/Rust path (typst-as-lib) can
 * later replace this renderer while consuming the identical manifest.
 */
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { APP, BUBBLE_R_UM, PT_UM } from "@iomr/schema";
import type { SheetManifest } from "@iomr/schema";
import { markerBitsFor } from "./dicts.js";
import { qrMatrixFor } from "./qr.js";
import { packTemplateQr } from "@iomr/schema";

/** Fixed creation date for byte-deterministic output (S-12). */
const FIXED_TIMESTAMP = 1734651600000; // same epoch second as fixture v3

export interface RenderFonts {
  sans: Uint8Array;
  serifBold: Uint8Array;
}

export interface PdfMeta {
  title: string;
  author?: string;
}

const um2pt = (um: number): number => (um * 72) / 25400;
const um2ptY = (um: number, pageHpt: number): number => pageHpt - um2pt(um);

const INK = rgb(0, 0, 0);
const GRAY = rgb(0.35, 0.35, 0.35);
const PAPER = rgb(1, 1, 1);
/** Section band fill/line — very light grey keeps scans clean (D-20 audit). */
const BAND_BG = rgb(0.906, 0.929, 0.945);
const BAND_LINE = rgb(0.72, 0.78, 0.83);

function drawMarker(page: PDFPage, pageHpt: number, m: { center: [number, number]; side: number }, bits: { n: number; bits: Uint8Array }): void {
  const side = um2pt(m.side);
  const x0 = um2pt(m.center[0] - m.side / 2);
  const y0 = um2ptY(m.center[1] + m.side / 2, pageHpt);
  page.drawRectangle({ x: x0, y: y0, width: side, height: side, color: INK });
  const cell = side / bits.n;
  for (let r = 0; r < bits.n; r++) {
    for (let c = 0; c < bits.n; c++) {
      if (bits.bits[r * bits.n + c] === 1) {
        page.drawRectangle({ x: x0 + c * cell, y: y0 + (bits.n - 1 - r) * cell, width: cell, height: cell, color: PAPER });
      }
    }
  }
}

function drawQr(page: PDFPage, pageHpt: number, rect: [number, number, number, number], modules: Uint8Array, n: number): void {
  const mod = um2pt(rect[2]) / n;
  const x0 = um2pt(rect[0]);
  const y0 = um2ptY(rect[1] + rect[3], pageHpt);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r * n + c] === 1) {
        page.drawRectangle({ x: x0 + c * mod, y: y0 + (n - 1 - r) * mod, width: mod + 0.05, height: mod + 0.05, color: INK });
      }
    }
  }
}

/** Render the answer sheet for a finalized manifest to PDF bytes. */
export async function renderSheetPdf(manifest: SheetManifest, fonts: RenderFonts, meta?: PdfMeta): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const sans = await doc.embedFont(fonts.sans, { subset: false });
  const serifBold = await doc.embedFont(fonts.serifBold, { subset: false });

  const wPt = um2pt(manifest.page.w);
  const hPt = um2pt(manifest.page.h);
  const page = doc.addPage([wPt, hPt]);
  doc.setTitle(meta?.title ?? `${manifest.spec.title}: Answer Sheet`);
  doc.setAuthor(meta?.author ?? APP.creator);
  doc.setProducer(APP.name);
  doc.setCreator(APP.name);
  doc.setLanguage("en");
  doc.setCreationDate(new Date(FIXED_TIMESTAMP));
  doc.setModificationDate(new Date(FIXED_TIMESTAMP));

  // fiducial markers from the shared dictionary matrices (S-9)
  const bits = markerBitsFor(manifest.markers.map((m) => m.id));
  for (const m of manifest.markers) {
    const b = bits.find((x) => x.id === m.id);
    if (!b) throw new Error(`no bit matrix for marker id ${m.id}`);
    drawMarker(page, hPt, m, b);
  }

  // template QR (24-byte binary payload, D-7 revised) — one per half-sheet
  // on two-up pages, one on the page for full sheets
  const qrPayload = packTemplateQr(manifest.spec.templateId, manifest.layoutHash);
  const qr = qrMatrixFor(qrPayload);
  const qrRects = manifest.qrs?.length ? manifest.qrs.map((q) => q.rect) : [manifest.qr.rect];
  for (const rect of qrRects) {
    drawQr(page, hPt, rect as [number, number, number, number], qr.modules, qr.n);
  }

  // dashed cut line between two-up halves (kept clear of every marker)
  if (manifest.cutLine) {
    const cy = um2ptY(manifest.cutLine.y, hPt);
    const x0 = um2pt(14000);
    const x1 = um2pt(manifest.page.w - 14000);
    const step = um2pt(6000);
    const seg = um2pt(3500);
    for (let x = x0; x < x1; x += step) {
      page.drawLine({
        start: { x, y: cy },
        end: { x: Math.min(x + seg, x1), y: cy },
        thickness: 0.5,
        color: INK,
      });
    }
  }

  // header write-in boxes (name/college — never machine-read, D-21)
  for (const key of ["nameBox", "collegeBox"] as const) {
    const r = manifest.header[key].rect;
    page.drawRectangle({
      x: um2pt(r[0]),
      y: um2ptY(r[1] + r[3], hPt),
      width: um2pt(r[2]),
      height: um2pt(r[3]),
      borderColor: INK,
      borderWidth: 0.4,
    });
  }

  // digit write boxes
  for (const wb of manifest.digitWriteBoxes) {
    page.drawRectangle({
      x: um2pt(wb.rect[0]),
      y: um2ptY(wb.rect[1] + wb.rect[3], hPt),
      width: um2pt(wb.rect[2]),
      height: um2pt(wb.rect[3]),
      borderColor: INK,
      borderWidth: 0.4,
    });
  }

  // bubbles: outline only on the pristine product sheet
  for (const b of manifest.bubbles) {
    const cx = um2pt(b.cx);
    const cy = um2ptY(b.cy, hPt);
    const r = um2pt(b.r);
    if (b.filled) {
      page.drawCircle({ x: cx, y: cy, size: r * 0.85, color: INK });
    } else {
      page.drawCircle({ x: cx, y: cy, size: r, borderColor: INK, borderWidth: 0.25 });
    }
  }

  // short-answer boxes with ruled baseline
  for (const t of manifest.textBoxes) {
    const [x, y, w, h] = t.rect;
    page.drawRectangle({
      x: um2pt(x),
      y: um2ptY(y + h, hPt),
      width: um2pt(w),
      height: um2pt(h),
      borderColor: INK,
      borderWidth: 0.4,
    });
    page.drawLine({
      start: { x: um2pt(x + 1000), y: um2ptY(t.baselineY, hPt) },
      end: { x: um2pt(x + w - 1000), y: um2ptY(t.baselineY, hPt) },
      thickness: 0.3,
      color: GRAY,
    });
  }

  // section bands (shaded part headers) — drawn before label ink so the
  // band titles sit on top
  for (const band of manifest.sectionBands ?? []) {
    const [x, y, w, h] = band.rect;
    page.drawRectangle({
      x: um2pt(x),
      y: um2ptY(y + h, hPt),
      width: um2pt(w),
      height: um2pt(h),
      color: BAND_BG,
      borderColor: BAND_LINE,
      borderWidth: 0.4,
    });
  }

  // solid rules (separator between the personal details and the test items)
  for (const r of manifest.rules) {
    const [x, y, w, h] = r.rect;
    page.drawRectangle({
      x: um2pt(x),
      y: um2ptY(y + h, hPt),
      width: um2pt(w),
      height: um2pt(h),
      color: INK,
    });
  }

  // label ink (rendered FROM the manifest — linter and renderer share one geometry)
  drawLabels(page, hPt, manifest, sans);

  // free text blocks
  for (const t of manifest.textBlocks) {
    const font: PDFFont = t.font === "serif" ? serifBold : sans;
    const size = t.sizePt;
    const color = t.gray ? GRAY : INK;
    // baseline ≈ box top + 0.85 em
    const baselineY = um2ptY(t.rect[1], hPt) - size * 0.85;
    page.drawText(t.text, { x: um2pt(t.rect[0]), y: baselineY, size, font, color });
  }

  return doc.save({ useObjectStreams: false });
}

function drawLabels(page: PDFPage, hPt: number, manifest: SheetManifest, font: PDFFont): void {
  for (const lb of manifest.labelBoxes) {
    const [x, y, w, h] = lb.rect;
    const size = lb.sizePt;
    const tw = font.widthOfTextAtSize(lb.text, size);
    const cx = um2pt(x + w / 2);
    const cy = um2ptY(y + h / 2, hPt);
    page.drawText(lb.text, {
      x: cx - tw / 2,
      y: cy - size * 0.35,
      size,
      font,
      color: lb.fill === "gray" ? GRAY : INK,
    });
  }
}

export interface UnlockPageMeta {
  assessmentTitle: string;
  templateId: number;
  layoutHash: string;
  bundleFingerprint: string;
  keyId: number;
}

/** Render the Unlock QR page (D-8/D-27): key travels as a 36 B QR. */
export async function renderUnlockPagePdf(
  unlockKey: Uint8Array,
  meta: UnlockPageMeta,
  fonts: RenderFonts,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const sans = await doc.embedFont(fonts.sans, { subset: false });
  const serifBold = await doc.embedFont(fonts.serifBold, { subset: false });
  const page = doc.addPage([um2pt(210000), um2pt(297000)]);
  const hPt = um2pt(297000);
  doc.setTitle(`${APP.name}: Unlock QR (${meta.assessmentTitle})`);
  doc.setAuthor(APP.creator);
  doc.setProducer(APP.name);
  doc.setCreator(APP.name);
  doc.setLanguage("en");
  doc.setCreationDate(new Date(FIXED_TIMESTAMP));
  doc.setModificationDate(new Date(FIXED_TIMESTAMP));

  const { packUnlockQr } = await import("@iomr/schema");
  const payload = packUnlockQr({ templateId: meta.templateId, keyId: meta.keyId, key: unlockKey });
  const qr = qrMatrixFor(payload);
  // 36 mm symbol centered horizontally, upper third of the page
  const sizeUm = 36000;
  const rect: [number, number, number, number] = [(210000 - sizeUm) / 2, 180000, sizeUm, sizeUm];
  drawQr(page, hPt, rect, qr.modules, qr.n);

  page.drawText(`${APP.name}: Unlock QR`, { x: 60, y: hPt - 110, size: 20, font: serifBold, color: INK });
  page.drawText(meta.assessmentTitle, { x: 60, y: hPt - 140, size: 13, font: sans, color: INK });
  page.drawText(`Template ID ${meta.templateId} · Layout hash ${meta.layoutHash.slice(0, 16)}…`, {
    x: 60,
    y: hPt - 160,
    size: 9,
    font: sans,
    color: GRAY,
  });
  page.drawText(`Bundle fingerprint ${meta.bundleFingerprint}`, { x: 60, y: hPt - 176, size: 9, font: sans, color: GRAY });

  const lines = [
    "1. Keep this page with the assessment papers: it is the marking key.",
    "2. Students open the iOMR app, import the answer-key bundle (.omrkey),",
    "   then scan this QR once to unlock marking. No internet is used.",
    "3. Do not photograph, share or recycle this page; destroy it after marking.",
    `QR payload: ${payload.length} bytes byte-mode (D-27 ≤ 50 B).`,
  ];
  lines.forEach((line, i) => {
    page.drawText(line, { x: 60, y: hPt - 400 - i * 16, size: 10, font: sans, color: INK });
  });

  page.drawText(APP.footerAttribution, { x: 96, y: um2ptY(284600, hPt), size: 6.5, font: sans, color: INK });
  page.drawText(APP.footerNotice, { x: 96, y: um2ptY(288400, hPt), size: 6.5, font: sans, color: GRAY });

  void PT_UM;
  void BUBBLE_R_UM;
  return doc.save({ useObjectStreams: false });
}

export interface ScanQrPageMeta {
  assessmentTitle: string;
  templateId: number;
  releaseGrades: "auto" | "off";
  payloadBytes: number;
  qrVersion: number;
  qrModules: number;
  pwaUrl: string;
}

/**
 * Render the Scan QR page (learner-autonomy round, 2026-12): one
 * self-contained URL QR — phone camera opens the student app with the
 * encrypted answer-key bundle and unlock key pre-loaded, so students can
 * scan and mark their own sheet. The symbol is printed large (56 mm)
 * because the payload can reach QR v30+; ECC level L keeps module pitch
 * readable while GCM authentication still detects any corruption.
 */
export async function renderScanQrPagePdf(
  scanLink: string,
  meta: ScanQrPageMeta,
  fonts: RenderFonts,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const sans = await doc.embedFont(fonts.sans, { subset: false });
  const serifBold = await doc.embedFont(fonts.serifBold, { subset: false });
  const page = doc.addPage([um2pt(210000), um2pt(297000)]);
  const hPt = um2pt(297000);
  doc.setTitle(`${APP.name}: Scan QR (${meta.assessmentTitle})`);
  doc.setAuthor(APP.creator);
  doc.setProducer(APP.name);
  doc.setCreator(APP.name);
  doc.setLanguage("en");
  doc.setCreationDate(new Date(FIXED_TIMESTAMP));
  doc.setModificationDate(new Date(FIXED_TIMESTAMP));

  page.drawText(`${APP.name}: Scan to mark your sheet`, { x: 60, y: hPt - 110, size: 20, font: serifBold, color: INK });
  page.drawText(meta.assessmentTitle, { x: 60, y: hPt - 140, size: 13, font: sans, color: INK });
  page.drawText(`Template ID ${meta.templateId} · Results ${meta.releaseGrades === "auto" ? "shown to students immediately" : "kept for the teacher to release"}`, {
    x: 60,
    y: hPt - 160,
    size: 9,
    font: sans,
    color: GRAY,
  });

  // link bytes → QR (UTF-8, all-ASCII here) at ECC L for capacity
  const linkBytes = new TextEncoder().encode(scanLink);
  const qr = qrMatrixFor(linkBytes, "L");
  // 76 mm symbol centred between the header and the student instructions —
  // large payloads reach QR v31 (145 modules), so 76 mm keeps the module
  // pitch ≥ 0.52 mm for reliable phone capture at arm's length
  const sizeUm = 76000;
  const rect: [number, number, number, number] = [(210000 - sizeUm) / 2, 58000, sizeUm, sizeUm];
  drawQr(page, hPt, rect, qr.modules, qr.n);

  const steps = [
    "1. Point any phone camera at this code - it opens the iOMR marking app",
    "   with this assessment already unlocked (no file imports needed).",
    "2. Follow the app: photograph the filled answer sheet, check every",
    "   reading on the review screen, then confirm to mark it.",
    meta.releaseGrades === "auto"
      ? "3. The score appears on the phone right after confirming, and the"
      : "3. The marks stay with the teacher; the app records your answers",
  ];
  const steps2 = meta.releaseGrades === "auto"
    ? ["   result can be exported as a file for the teacher.", ""]
    : ["   and the teacher reviews and releases results later.", ""];
  [...steps, ...steps2].forEach((line, i) => {
    if (line) page.drawText(line, { x: 60, y: hPt - 430 - i * 16, size: 10, font: sans, color: INK });
  });

  const notes = [
    `Student app: ${meta.pwaUrl}`,
    `QR payload ${meta.payloadBytes} bytes (URL text, QR version ${meta.qrVersion} · ${meta.qrModules}x${meta.qrModules} modules, ECC L).`,
    "Teacher note: the code embeds the marking key - print only the copies you hand out,",
    "and keep it with the assessment papers like the Unlock QR page.",
  ];
  notes.forEach((line, i) => {
    page.drawText(line, { x: 60, y: hPt - 600 - i * 14, size: 8, font: sans, color: GRAY });
  });

  page.drawText(APP.footerAttribution, { x: 96, y: um2ptY(284600, hPt), size: 6.5, font: sans, color: INK });
  page.drawText(APP.footerNotice, { x: 96, y: um2ptY(288400, hPt), size: 6.5, font: sans, color: GRAY });
  return doc.save({ useObjectStreams: false });
}
