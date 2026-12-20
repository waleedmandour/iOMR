/**
 * RFC 8785 (JSON Canonicalization Scheme) serialization for iOMR data.
 *
 * Phase 1 decision (audit H-01.5): the manifest contains only strings,
 * integers, booleans, arrays and objects — no floats — so JCS reduces to:
 *   - object keys sorted by UTF-16 code unit order,
 *   - ECMAScript JSON.stringify number/string escaping (integers are exact),
 *   - no whitespace.
 * This keeps the layout hash byte-identical across Python/JS/Rust producers.
 */

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

/** Structural check for JSON-compatible plain data. */
function asJson(value: unknown): Json {
  if (
    typeof value === "string" || typeof value === "boolean" || typeof value === "number" ||
    value === null || Array.isArray(value) ||
    (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype)
  ) {
    return value as Json;
  }
  throw new TypeError("canonicalize: value is not JSON-compatible");
}

function isObject(v: Json): v is { [k: string]: Json } {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Recursively sort object keys, then serialize with JSON.stringify. */
export function canonicalize(value: unknown): string {
  return canon(asJson(value));
}

function canon(value: Json): string {
  if (isObject(value)) {
    const keys = Object.keys(value).sort();
    const parts: string[] = [];
    for (const k of keys) {
      parts.push(`${JSON.stringify(k)}:${canon(value[k])}`);
    }
    return `{${parts.join(",")}}`;
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canon(v)).join(",")}]`;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("canonicalize: non-finite number");
    }
    // Integers up to 2^53 serialize exactly like JCS requires.
    return JSON.stringify(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return JSON.stringify(value);
  return JSON.stringify(null);
}

/** SHA-256 over the canonical form; returns lowercase hex. */
export async function canonicalHash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalize(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return toHex(new Uint8Array(digest));
}

export function toHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error("hex length must be even");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(out[i])) throw new Error("invalid hex");
  }
  return out;
}

/** Isomorphic base64 (no Buffer dependency). */
export function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  if (typeof btoa === "function") return btoa(bin);
  // Node fallback without importing Buffer types.
  return Buffer.from(bytes).toString("base64");
}

export function fromBase64(b64: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, "base64"));
}
