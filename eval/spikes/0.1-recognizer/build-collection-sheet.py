#!/usr/bin/env python3
"""Spike 0.1 - printable handwriting collection sheet.

20 numbered boxes with a word to copy above each (including deliberate
one-letter misspellings). The writer copies EXACTLY what is shown, so the
label is unambiguous. Generated through the same absolute-mm Typst path as
spike 0.4. Pages: sheet 1 (words 1-10), sheet 2 (words 11-20).

Review H-06/C-03: misspelling notes are NOT printed on the writer's sheet
any more - knowing which rows are misspelled primes writers and biases the
exact condition this collection studies. The notes stay in
collection-words.json (organiser-only data).
"""
import json
import os

import typst

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = HERE

# (shown word, organiser-only note) - notes are never printed on the sheet
WORDS = [
    ("receive", ""), ("recieve", "deliberate misspelling"), ("station", ""),
    ("village", ""), ("harbour", ""), ("museum", ""),
    ("colledge", "deliberate misspelling"), ("journey", ""), ("science", ""),
    ("necessary", ""), ("beleive", "deliberate misspelling"), ("government", ""),
    ("kitchen", ""), ("airprot", "deliberate misspelling"), ("package", ""),
    ("cottage", ""), ("calendar", ""), ("machne", "deliberate misspelling"),
    ("carriage", ""), ("afternoon", ""),
]


def gen_typst():
    L = []
    L.append('#set page(width: 210mm, height: 297mm, margin: 0mm)')
    L.append('#set document(title: "iOMR Handwriting Sample Sheet", author: "Dr. Waleed Mandour")')
    L.append('#set text(lang: "en", font: "Liberation Sans", size: 9pt)')
    for page_no, chunk in enumerate((WORDS[:10], WORDS[10:])):
        if page_no:
            L.append('#pagebreak()')
        base = page_no * 10
        L.append('#place(dx: 20mm, dy: 16mm, text(font: "Liberation Serif", size: 15pt, weight: "bold", [iOMR Handwriting sample sheet - copy each word]))')
        L.append('#place(dx: 20mm, dy: 26mm, [Write naturally, in your normal hand (print or cursive). Copy each word exactly as printed, including any spelling that looks odd.])')
        L.append('#place(dx: 20mm, dy: 33mm, [Writer code (never your name): ____________    Date: ____________    Hand:  [ ] print   [ ] cursive])')
        for k, (word, _note) in enumerate(chunk):
            y = 44.0 + k * 24.0
            idx = base + k + 1
            L.append(f'#place(dx: {20}mm, dy: {y:.1f}mm, text(size: 8pt, fill: luma(90), [{idx}. Copy this word:]))')
            L.append(f'#place(dx: {52}mm, dy: {y - 1.0:.1f}mm, text(font: "Liberation Serif", size: 14pt, [{word}]))')
            L.append(f'#place(dx: {20}mm, dy: {y + 4.0:.1f}mm, rect(width: 150mm, height: 14mm, stroke: 0.5pt + black))')
            L.append(f'#place(dx: {22}mm, dy: {y + 9.5:.1f}mm, line(start: (0pt, 0pt), end: (146mm, 0pt), stroke: 0.3pt + luma(150)))')
        L.append('#place(dx: 20mm, dy: 281mm, text(size: 7pt, fill: luma(90), [This sheet is collected under written consent - see the consent form. Samples are labelled with the writer code only.]))')
        L.append('#place(dx: 20mm, dy: 284.8mm, text(size: 6.5pt, [Created by Dr. Waleed Mandour, 2026.]))')
        L.append('#place(dx: 20mm, dy: 288.3mm, text(size: 6.5pt, fill: luma(90), [Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge.]))')
    return "\n".join(L)


def main():
    src_path = os.path.join(OUT, "collection-sheet.typ")
    with open(src_path, "w") as f:
        f.write(gen_typst())
    pdf = os.path.join(OUT, "collection-sheet.pdf")
    try:
        typst.compile(src_path, output=pdf, font_paths=["/usr/share/fonts/truetype/liberation"],
                      root=OUT, format="pdf", timestamp=1734651600, pdf_standards=["ua-1"])
        print("pdf standard: pdf/ua-1")
    except TypeError:
        typst.compile(src_path, output=pdf, font_paths=["/usr/share/fonts/truetype/liberation"],
                      root=OUT, format="pdf", timestamp=1734651600)
        print("pdf standard: pdf 1.7 tagged")
    with open(os.path.join(OUT, "collection-words.json"), "w") as f:
        json.dump([{"index": i + 1, "shown": w, "note": n} for i, (w, n) in enumerate(WORDS)], f, indent=1)
    print("wrote", pdf, os.path.getsize(pdf), "bytes")


if __name__ == "__main__":
    main()
