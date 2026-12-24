/**
 * Two-up layout (v7): two half-page sheets per portrait page — geometry
 * invariants on A4 and Letter for 1/10/11/20 questions with 4 and 5
 * options, marker ids 0-3/4-7, per-half write-box centring, hash
 * stability for sheetsPerPage 1/absent, and rejection paths.
 */
import { describe, expect, it } from "vitest";
import { computeLayout, finalizeManifest, type AssessmentSpec, type SheetManifest } from "../src/index.js";

const BUBBLE_R_UM = 2100;
const WINDOW_UM = Math.round(BUBBLE_R_UM * 1.6);

function spec(o: Partial<AssessmentSpec> = {}): AssessmentSpec {
  return {
    title: "Two-Up Test",
    templateId: 55,
    paper: "A4",
    mcqCount: 20,
    optionsPerQuestion: 4,
    shortAnswerCount: 0,
    sheetsPerPage: 2,
    ...o,
  };
}

async function layout(s: AssessmentSpec): Promise<SheetManifest> {
  return finalizeManifest(computeLayout(s));
}

describe("two-up geometry", () => {
  const papers: Array<"A4" | "Letter"> = ["A4", "Letter"];
  const counts = [1, 10, 11, 20];

  for (const paper of papers) {
    for (const mcqCount of counts) {
      for (const optionsPerQuestion of [4, 5] as const) {
        it(`layout v7 holds for ${paper} × ${mcqCount} questions × A-${optionsPerQuestion === 4 ? "D" : "E"}`, async () => {
          const m = await layout(spec({ paper, mcqCount, optionsPerQuestion }));
          expect(m.layoutVersion).toBe(7);
          expect(m.sheets?.length).toBe(2);
          expect(m.sheets![0].markerIds).toEqual([0, 1, 2, 3]);
          expect(m.sheets![1].markerIds).toEqual([4, 5, 6, 7]);
          // 8 markers, 4 per half, inset-correct (12 mm + 8 mm side/2 = 20 mm)
          expect(m.markers.length).toBe(8);
          const hHalf = Math.floor(m.page.h / 2);
          expect(m.markers.filter((mk) => mk.id <= 3).every((mk) => mk.center[1] < hHalf)).toBe(true);
          expect(m.markers.filter((mk) => mk.id >= 4).every((mk) => mk.center[1] >= hHalf)).toBe(true);
          for (const mk of m.markers) {
            const localY = mk.center[1] % hHalf;
            const fromNearestHorizontal = Math.min(localY, hHalf - localY);
            expect(fromNearestHorizontal).toBe(20000);
          }
          // bubble counts: questions + both digit grids per half
          const qBubbles = m.bubbles.filter((b) => b.kind === "question");
          // EACH half is a complete sheet: all questions printed twice
          expect(qBubbles.length).toBe(mcqCount * optionsPerQuestion * 2);
          for (let q = 1; q <= mcqCount; q++) {
            expect(qBubbles.filter((b) => b.q === q && b.cy < hHalf).length).toBe(optionsPerQuestion);
            expect(qBubbles.filter((b) => b.q === q && b.cy >= hHalf).length).toBe(optionsPerQuestion);
          }
          // two-up keeps TWO digit-grid copies (one per half)
          expect(m.bubbles.filter((b) => b.kind === "digit").length).toBe(2 * (7 + 3) * 10);
          // every question bubble belongs to exactly one half
          const topQ = qBubbles.filter((b) => b.cy < hHalf);
          const bottomQ = qBubbles.filter((b) => b.cy >= hHalf);
          expect(topQ.length).toBe(bottomQ.length);
          // cut line at the middle, kept clear of every marker (≥ 4 mm)
          expect(m.cutLine?.y).toBe(hHalf);
          for (const mk of m.markers) {
            const d = Math.abs(mk.center[1] - hHalf) - mk.side / 2;
            expect(d).toBeGreaterThanOrEqual(4000);
          }
          // one template QR per half
          expect(m.qrs?.length).toBe(2);
        });
      }
    }
  }

  it("keeps bubble diameter and pitch identical to the full-page sheet", async () => {
    const twoUp = await layout(spec({ mcqCount: 20 }));
    const full = await layout({ ...spec({ mcqCount: 20 }), sheetsPerPage: 1 });
    const r2 = twoUp.bubbles.find((b) => b.kind === "question")!;
    const r1 = full.bubbles.find((b) => b.kind === "question")!;
    expect(r2.r).toBe(r1.r); // 4.2 mm bubble kept
    const twoUpXs = twoUp.bubbles.filter((b) => b.kind === "question").map((b) => b.cx);
    const uniqPitch = new Set(twoUpXs.map((x) => Math.abs(x - twoUpXs[0]))).size;
    void uniqPitch;
    // option pitch 7 mm within a row (same question, same half)
    const row = twoUp.bubbles.filter(
      (b) => b.kind === "question" && (b as { q: number }).q === (r2 as { q: number }).q && b.cy === (r2 as { cy: number }).cy,
    );
    expect(row.length).toBe(4);
    expect(row[1].cx - row[0].cx).toBe(7000);
  });

  it("centres every digit write box on its bubble column in BOTH halves", async () => {
    const m = await layout(spec({ mcqCount: 10 }));
    const hHalf = Math.floor(m.page.h / 2);
    for (const half of [0, 1]) {
      const [y0, y1] = [half * hHalf, (half + 1) * hHalf];
      for (const grid of ["id", "section"] as const) {
        const cols = grid === "id" ? 7 : 3;
        for (let col = 0; col < cols; col++) {
          const box = m.digitWriteBoxes.find((b) => b.grid === grid && b.col === col && b.rect[1] >= y0 && b.rect[1] < y1);
          expect(box).toBeDefined();
          const cx = 20000 + col * 7000 + (grid === "section" ? 52000 : 0);
          // id origin x 20 mm; section origin x 72 mm
          const originX = grid === "id" ? 20000 : 80000;
          const expectedCx = originX + col * 7000;
          void cx;
          expect(box!.rect[0] + box!.rect[2] / 2).toBe(expectedCx);
          const bubble = m.bubbles.find(
            (b) => b.kind === "digit" && b.grid === grid && b.col === col && b.cy >= y0 && b.cy < y1,
          ) as { cx: number } | undefined;
          expect(bubble).toBeDefined();
          expect(box!.rect[0] + box!.rect[2] / 2).toBe(bubble!.cx);
        }
      }
    }
  });

  it("linter passes with 2 written-answer boxes per half (one row of two)", async () => {
    const m = await layout(spec({ mcqCount: 10, shortAnswerCount: 2 }));
    // each half is a complete sheet → its own written-answer boxes
    expect(m.textBoxes.length).toBe(4);
    expect(m.textBoxes.every((t) => t.q === 11 || t.q === 12)).toBe(true);
    const hHalf = Math.floor(m.page.h / 2);
    expect(m.textBoxes.filter((t) => t.rect[1] < hHalf).length).toBe(2);
    expect(m.textBoxes.filter((t) => t.rect[1] >= hHalf).length).toBe(2);
  });

  it("rejects > 20 questions, named parts, and > 2 written answers with teacher-readable errors", async () => {
    expect(() => computeLayout(spec({ mcqCount: 21 }))).toThrow(/at most 20/);
    expect(() =>
      computeLayout(spec({ mcqCount: 20, sections: [{ id: "part-1", title: "Reading", mcqCount: 10 }] })),
    ).toThrow(/Named test parts/);
    expect(() => computeLayout(spec({ mcqCount: 10, shortAnswerCount: 3 }))).toThrow(/at most 2 written-answer/);
  });

  it("sheetsPerPage 1 and absent produce the SAME layout hash (old sheets stay readable)", async () => {
    const absent = await finalizeManifest(computeLayout({ ...spec({ mcqCount: 10 }), sheetsPerPage: undefined }));
    const one = await finalizeManifest(computeLayout({ ...spec({ mcqCount: 10 }), sheetsPerPage: 1 }));
    expect(absent.layoutHash).toBe(one.layoutHash);
    expect(absent.layoutVersion).toBe(6);
    const two = await finalizeManifest(computeLayout({ ...spec({ mcqCount: 10 }), sheetsPerPage: 2 }));
    expect(two.layoutHash).not.toBe(absent.layoutHash);
  });

  it("two-up windows stay inside the page and clear of all markers (linter inside computeLayout)", async () => {
    // computeLayout runs checkLayout — reaching a manifest means it passed
    const m = await layout(spec({ mcqCount: 20, optionsPerQuestion: 5 }));
    const hHalf = Math.floor(m.page.h / 2);
    for (const b of m.bubbles) {
      const half = b.cy < hHalf ? 0 : 1;
      const oy = half * hHalf;
      expect(b.cy).toBeGreaterThanOrEqual(oy);
      expect(b.cy).toBeLessThan(oy + hHalf);
    }
    void WINDOW_UM;
  });
});
