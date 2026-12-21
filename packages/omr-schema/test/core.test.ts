import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { parseCsv, sanitizeCell, safeFilename, toCsv } from "../src/csv.js";
import { canonicalize } from "../src/canonical-json.js";
import { homography4, homographyLS, invertH, applyH, quadIsPlausible, rmsResidual } from "../src/geometry.js";

describe("CSV hygiene (D-28)", () => {
  it("quotes per RFC 4180 and doubles embedded quotes", () => {
    const csv = toCsv([["a", 'say "hi"', "x,y\nz"]]);
    expect(csv).toBe('a,"say ""hi""","x,y\nz"\r\n');
    expect(parseCsv(csv)).toEqual([["a", 'say "hi"', "x,y\nz"]]);
  });

  it("sanitises formula injection", () => {
    for (const probe of ["=cmd()", "+2", "-1", "@SUM(A1)", "=1\r\nevil"]) {
      expect(sanitizeCell(probe).startsWith("'")).toBe(true);
    }
    expect(sanitizeCell("normal")).toBe("normal");
  });

  it("no sanitized cell can ever start with a formula trigger (property)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }).filter((s) => !s.startsWith("'")), (s) => {
        const safe = sanitizeCell(s);
        expect(/^['=+\-@\t\r]/.test(safe) && !safe.startsWith("'")).toBe(false);
        expect(safe.startsWith("=") || safe.startsWith("+") || safe.startsWith("@")).toBe(false);
        if (!s.startsWith("'")) expect(safe.startsWith("-")).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("BOM option for Excel", () => {
    expect(toCsv([["a"]], { bom: true }).charCodeAt(0)).toBe(0xfeff);
  });

  it("round-trips rows through parse", () => {
    const rows = [
      ["Student ID", "Section", "Score"],
      ["1234567", "101", "38/42"],
      ["7654321", "202", "40/42"],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe("canonical JSON (RFC 8785 subset)", () => {
  it("sorts keys recursively and collapses whitespace", () => {
    expect(canonicalize({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[3,{"y":2,"z":1}],"d":2},"b":1}',
    );
  });

  it("key order does not change the hash input (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.string({ minLength: 1, maxLength: 6 }), fc.integer({ min: -1000, max: 1000 })), {
          minLength: 1,
          maxLength: 8,
        }),
        (pairs) => {
          const obj: Record<string, number> = {};
          for (const [k, v] of pairs) obj[k] = v;
          const shuffled: Record<string, number> = {};
          for (const k of Object.keys(obj).sort(() => Math.random() - 0.5)) shuffled[k] = obj[k];
          expect(canonicalize(obj)).toBe(canonicalize(shuffled));
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("homography", () => {
  const page: Array<{ x: number; y: number }> = [
    { x: 0, y: 0 },
    { x: 210, y: 0 },
    { x: 210, y: 297 },
    { x: 0, y: 297 },
  ];

  it("exact 4-point fit maps the page quad onto a rotated image quad", () => {
    const theta = 0.3;
    const scale = 3.5;
    const img = page.map(({ x, y }) => ({
      x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 500,
      y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 200,
    }));
    const h = homography4(page, img);
    for (let i = 0; i < 4; i++) {
      const p = applyH(h, page[i].x, page[i].y);
      expect(p.x).toBeCloseTo(img[i].x, 6);
      expect(p.y).toBeCloseTo(img[i].y, 6);
    }
    expect(quadIsPlausible(h, 210, 297)).toBe(true);
  });

  it("handles perspective shear", () => {
    const shear = (p: { x: number; y: number }) => ({
      x: p.x * 3 + 40 * (p.y / 297),
      y: p.y * 3 + 60 * (p.x / 210),
    });
    const img = page.map(shear);
    const h = homography4(page, img);
    const p = applyH(h, 105, 148.5);
    const exp = shear({ x: 105, y: 148.5 });
    expect(p.x).toBeCloseTo(exp.x, 6);
    expect(p.y).toBeCloseTo(exp.y, 6);
  });

  it("least-squares fit absorbs small noise; residual stays tiny", () => {
    const theta = -0.2;
    const scale = 4;
    const img = page.map(({ x, y }) => ({
      x: (x * Math.cos(theta) - y * Math.sin(theta)) * scale + 10,
      y: (x * Math.sin(theta) + y * Math.cos(theta)) * scale + 5,
    }));
    const noisy = img.map((p) => ({ x: p.x + (Math.random() - 0.5) * 1.2, y: p.y + (Math.random() - 0.5) * 1.2 }));
    const h = homographyLS(page, noisy);
    expect(rmsResidual(h, page, noisy)).toBeLessThan(1.5);
  });

  it("invertH maps back and rejects degenerate quads", () => {
    const img = page.map(({ x, y }) => ({ x: x * 4 + 30, y: y * 4 + 70 }));
    const h = homography4(page, img);
    const inv = invertH(h);
    const p = applyH(inv, 500, 800);
    expect(p.x).toBeCloseTo((500 - 30) / 4, 6);
    expect(p.y).toBeCloseTo((800 - 70) / 4, 6);
    // collinear points are degenerate
    const collinear = page.map((pt) => ({ x: pt.x, y: 0 }));
    expect(() => homography4(collinear, collinear)).toThrow(/degenerate|singular/);
  });

  it("quadIsPlausible rejects a non-convex (wrong assignment) quad", () => {
    // Bow-tie mapping swaps two corners
    const img = [
      { x: 0, y: 0 },
      { x: 210 * 4, y: 297 * 4 },
      { x: 210 * 4, y: 0 },
      { x: 0, y: 297 * 4 },
    ];
    const h = homography4(page, img);
    expect(quadIsPlausible(h, 210, 297)).toBe(false);
  });
});
