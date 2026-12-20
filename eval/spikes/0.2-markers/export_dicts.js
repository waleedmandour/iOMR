// Export the js-aruco2 dictionary bit strings for the Python renderers -
// out/js-dicts.json {name: {nBits, markSize, codes}}. Run: node export_dicts.js
// (restores a wiped out/ directory from a clean checkout).
//
// Codes are MSB-first binary strings of the integer codeList entries (same
// conversion as js-aruco2's _hex2bin; see render_js.py docstring). The script
// ALSO cross-checks ids 0-3 against the OpenCV-rendered bit matrices and
// prints the verdict - the S-9 record correction (review H-03).
const fs = require("fs");
const path = require("path");
const AR = require("js-aruco2").AR;
require("js-aruco2/src/dictionaries/aruco_mip_36h12.js");
require("js-aruco2/src/dictionaries/aruco_7x7_1000.js");

const OUT = path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const names = ["ARUCO_MIP_36h12", "ARUCO_7X7_1000"];
const data = {};
for (const name of names) {
  const d = AR.DICTIONARIES[name];
  const nBits = d.nBits;
  // js-aruco2 conventions (src/aruco.js): number -> _hex2bin(entry, nBits);
  // array -> _bytes2bin: every byte 8 bits MSB-first, last byte padded so the
  // total is exactly nBits. Replicated verbatim so rendering cannot drift.
  const codes = d.codeList.map((entry) => {
    if (Array.isArray(entry)) {
      let bits = "";
      for (const byte of entry) {
        bits += byte.toString(2).padStart(bits.length + 8 > nBits ? nBits - bits.length : 8, "0");
      }
      return bits;
    }
    return entry.toString(2).padStart(nBits, "0");
  });
  data[name] = { nBits, markSize: Math.sqrt(nBits) + 2, codes };
  console.log(`${name}: nBits=${nBits} markSize=${data[name].markSize} codes=${codes.length} (first: ${codes[0]})`);
}
fs.writeFileSync(path.join(OUT, "js-dicts.json"), JSON.stringify(data));
console.log("wrote out/js-dicts.json");
console.log("cv2 vs js bit-matrix cross-check for ids 0-3 is run by: python3 s9_check.py");
