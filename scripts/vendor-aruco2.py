#!/usr/bin/env python3
"""Vendor js-aruco2 2.0.0 (MIT) as plain ES modules.

The upstream files are classic scripts that mutate the top-level `this`
(cv.js: `this.CV = CV`, aruco.js: `var CV = this.CV || require('./cv').CV`,
`this.AR = AR`). That pattern breaks every bundler's CJS interop (rolldown
runs the module with `this` undefined). The conversion is mechanical and
limited to the module-scope lines; everything else is copied verbatim:

  cv.js    : `var CV = CV || {};` + `this.CV = CV;`  →  `const CV = {};` + final `export { CV };`
  aruco.js : `var CV = this.CV || require('./cv').CV;` → `import { CV } from "./cv.mjs";`
             `var AR = {};` → `const AR = {};`
             `this.AR = AR;`  →  removed; final `export { AR };`

Only the dictionary data already inlined in aruco.js is used (ids 0-3 are
present, matching S-9/s9_check). Run from the repo root:

    python3 scripts/vendor-aruco2.py
"""
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(
    HERE, "..", "node_modules", ".pnpm",
)
OUT = os.path.join(HERE, "..", "packages", "omr-render", "src", "vendor", "aruco2")


def find_pkg():
    for entry in os.listdir(SRC):
        if entry.startswith("js-aruco2@"):
            return os.path.join(SRC, entry, "node_modules", "js-aruco2", "src")
    raise SystemExit("js-aruco2 not found in pnpm store — run pnpm install first")


def main():
    src = find_pkg()
    os.makedirs(OUT, exist_ok=True)

    cv = open(os.path.join(src, "cv.js")).read()
    cv = cv.replace("var CV = CV || {};\nthis.CV = CV;", "const CV = {};", 1)
    assert "this.CV = CV" not in cv, "cv.js top-level this.CV not converted"
    cv = cv.rstrip() + "\n\nexport { CV };\n"
    open(os.path.join(OUT, "cv.mjs"), "w").write(cv)

    aruco = open(os.path.join(src, "aruco.js")).read()
    aruco = aruco.replace(
        "var AR = {};\nvar CV = this.CV || require('./cv').CV;\nthis.AR = AR;",
        "import { CV } from \"./cv.mjs\";\n\nconst AR = {};",
        1,
    )
    assert "this.AR = AR" not in aruco, "aruco.js top-level this.AR not converted"
    assert "require(" not in aruco, "aruco.js still has require()"
    # strip any residual top-level `this.` references (none expected)
    aruco = re.sub(r"^this\.", "// this.", aruco, flags=re.M)
    header = (
        "/**\n * Vendored from js-aruco2 2.0.0 (MIT, © 2020 Damiano Falcioni;\n"
        " * dictionary data BSD-2, © 2017 Rafael Muñoz Salinas) — mechanically\n"
        " * converted to ES modules by scripts/vendor-aruco2.py (top-level `this`\n"
        " * and require() replaced; all detector logic byte-identical).\n"
        " * Regenerate: python3 scripts/vendor-aruco2.py\n */\n\n"
    )
    aruco = aruco.rstrip() + "\n\nexport { AR };\n"
    open(os.path.join(OUT, "aruco.mjs"), "w").write(header + aruco)
    print(f"vendored: {OUT}/cv.mjs, {OUT}/aruco.mjs (from {src})")


if __name__ == "__main__":
    main()
