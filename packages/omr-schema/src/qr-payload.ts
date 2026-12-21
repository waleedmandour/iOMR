/**
 * Binary QR payloads (LAYOUT-CONTRACT §5, D-7 revised / D-27).
 * Template QR: 24 B  = u8 schema | u16 templateId BE | u8 dictionaryCode
 *                     | 16 B layoutHash prefix | u32 reserved
 * Unlock QR:   36 B  = u8 schema | u16 templateId BE | u8 keyId | 32 B key
 * Both are byte-mode QR (never hex strings) and decode to QR v2/v4-class
 * symbols small enough for phone capture.
 */
import {
  DICT_CODE_ARUCO_MIP_36H12,
  TEMPLATE_QR_BYTES,
  TEMPLATE_QR_SCHEMA_VERSION,
  UNLOCK_QR_BYTES,
  UNLOCK_QR_MAX_BYTES,
  UNLOCK_QR_SCHEMA_VERSION,
} from "./constants.js";

export interface TemplateQr {
  templateId: number;
  layoutHashPrefix: Uint8Array; // 16 bytes
}

export function packTemplateQr(templateId: number, layoutHashHex: string): Uint8Array {
  const prefix = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    prefix[i] = parseInt(layoutHashHex.slice(i * 2, i * 2 + 2), 16);
  }
  const out = new Uint8Array(TEMPLATE_QR_BYTES);
  const dv = new DataView(out.buffer);
  dv.setUint8(0, TEMPLATE_QR_SCHEMA_VERSION);
  dv.setUint16(1, templateId, false); // big-endian
  dv.setUint8(3, DICT_CODE_ARUCO_MIP_36H12);
  out.set(prefix, 4);
  dv.setUint32(20, 0); // reserved
  return out;
}

export function unpackTemplateQr(bytes: Uint8Array): TemplateQr & { schemaVersion: number; dictionaryCode: number; reserved: number } {
  if (bytes.length !== TEMPLATE_QR_BYTES) {
    throw new Error(`template QR payload must be ${TEMPLATE_QR_BYTES} bytes, got ${bytes.length}`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const schemaVersion = dv.getUint8(0);
  if (schemaVersion !== TEMPLATE_QR_SCHEMA_VERSION) {
    throw new Error(`template QR schema version ${schemaVersion} unsupported`);
  }
  const dictionaryCode = dv.getUint8(3);
  if (dictionaryCode !== DICT_CODE_ARUCO_MIP_36H12) {
    throw new Error(`dictionary code ${dictionaryCode} not supported by this scanner`);
  }
  return {
    schemaVersion,
    templateId: dv.getUint16(1, false),
    dictionaryCode,
    layoutHashPrefix: bytes.slice(4, 20),
    reserved: dv.getUint32(20, false),
  };
}

export interface UnlockQr {
  templateId: number;
  keyId: number;
  key: Uint8Array; // 32 bytes AES-256 key
}

export function packUnlockQr(u: UnlockQr): Uint8Array {
  if (u.key.length !== 32) throw new Error("unlock key must be 32 bytes");
  const out = new Uint8Array(UNLOCK_QR_BYTES);
  const dv = new DataView(out.buffer);
  dv.setUint8(0, UNLOCK_QR_SCHEMA_VERSION);
  dv.setUint16(1, u.templateId, false);
  dv.setUint8(3, u.keyId & 0xff);
  out.set(u.key, 4);
  return out;
}

export function unpackUnlockQr(bytes: Uint8Array): UnlockQr & { schemaVersion: number } {
  if (bytes.length > UNLOCK_QR_MAX_BYTES) {
    throw new Error(`unlock payload exceeds ${UNLOCK_QR_MAX_BYTES} bytes (D-27)`);
  }
  if (bytes.length < UNLOCK_QR_BYTES) {
    throw new Error(`unlock payload must be ${UNLOCK_QR_BYTES} bytes, got ${bytes.length}`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const schemaVersion = dv.getUint8(0);
  if (schemaVersion !== UNLOCK_QR_SCHEMA_VERSION) {
    throw new Error(`unlock QR schema version ${schemaVersion} unsupported`);
  }
  return {
    schemaVersion,
    templateId: dv.getUint16(1, false),
    keyId: dv.getUint8(3),
    key: bytes.slice(4, 36),
  };
}

/** True when the scanned sheet QR matches a manifest (128-bit prefix). */
export function layoutHashMatches(layoutHashHex: string, prefix: Uint8Array): boolean {
  for (let i = 0; i < prefix.length; i++) {
    const byte = parseInt(layoutHashHex.slice(i * 2, i * 2 + 2), 16);
    if (byte !== prefix[i]) return false;
  }
  return true;
}
