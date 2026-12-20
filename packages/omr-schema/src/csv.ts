/**
 * CSV export hygiene per D-28: RFC 4180 quoting PLUS formula-injection
 * sanitisation. Cells starting with = + - @ (after control-character
 * stripping) are prefixed with an apostrophe; UTF-8 BOM offered for Excel.
 */

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Strip control characters (newlines are kept: RFC 4180 quoted fields may
 * span lines), then escape if the cell could execute as a spreadsheet
 * formula. The apostrophe prefix is the classic Excel-safe mitigation.
 */
export function sanitizeCell(value: string): string {
  const stripped = value.replace(CONTROL_CHARS, "");
  if (/^[=+\-@\t\r]/.test(stripped)) {
    return `'${stripped}`;
  }
  return stripped;
}

function quoteIfNeeded(field: string): string {
  if (/[",\n\r]/.test(field)) {
    return `"${field.replace(/"/g, '""')}"`;
  }
  return field;
}

export interface CsvOptions {
  /** Prepend a UTF-8 BOM (recommended for Excel compatibility). */
  bom?: boolean;
}

export function toCsv(rows: Array<Array<string | number | null | boolean>>, opts: CsvOptions = {}): string {
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        if (cell === null || cell === undefined) return "";
        const s = typeof cell === "string" ? cell : String(cell);
        return quoteIfNeeded(sanitizeCell(s));
      })
      .join(","),
  );
  const body = lines.join("\r\n") + "\r\n";
  return (opts.bom ? "\uFEFF" : "") + body;
}

/** Parse a CSV string back to rows (RFC 4180; used for round-trip tests). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let src = text;
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else if (c === "\r") {
      // skip; \n follows
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r, i) => !(r.length === 1 && r[0] === "" && i === rows.length - 1));
}

/** Escape a filename for Content-Disposition (no control characters). */
export function safeFilename(name: string): string {
  return name.replace(CONTROL_CHARS, "").replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 120) || "export";
}
