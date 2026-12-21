/**
 * Answer-key authenticity per D-27:
 *  - AES-256-GCM per bundle: fresh 96-bit nonce, AAD binds
 *    {version, templateId, layoutHash} so a bundle cannot be transplanted
 *    onto another template.
 *  - Ed25519 detached signature over the canonical bundle payload
 *    (@noble/curves — audited, universal; WebCrypto Ed25519 is still not
 *    universally available in browsers, D-27 fallback note).
 *  - Unlock QR carries the 32-byte key + ids, ≤ 50 B byte-mode.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { canonicalize, fromBase64, toBase64 } from "./canonical-json.js";
import { answerKeyPayloadSchema } from "./types.js";
import type { AnswerKeyBundle, AnswerKeyPayload } from "./types.js";

export const BUNDLE_FORMAT = "iOMR answer key bundle" as const;

export interface BundleAad {
  version: number;
  templateId: number;
  layoutHash: string;
}

function aadString(aad: BundleAad): string {
  return canonicalize({ layoutHash: aad.layoutHash, templateId: aad.templateId, version: aad.version });
}

export function randomKey(): Uint8Array {
  const k = new Uint8Array(32);
  crypto.getRandomValues(k);
  return k;
}

export async function encryptPayload(
  payload: AnswerKeyPayload,
  key: Uint8Array,
  aad: BundleAad,
): Promise<{ nonce: string; ciphertext: string }> {
  answerKeyPayloadSchema.parse(payload);
  const nonce = new Uint8Array(12);
  crypto.getRandomValues(nonce);
  const cryptoKey = await crypto.subtle.importKey("raw", key as BufferSource, "AES-GCM", false, [
    "encrypt",
  ]);
  const plaintext = new TextEncoder().encode(canonicalize(payload));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce as BufferSource, additionalData: new TextEncoder().encode(aadString(aad)) as BufferSource, tagLength: 128 },
    cryptoKey,
    plaintext as BufferSource,
  );
  return { nonce: toBase64(nonce), ciphertext: toBase64(new Uint8Array(ciphertext)) };
}

export async function decryptPayload(
  nonceB64: string,
  ciphertextB64: string,
  key: Uint8Array,
  aad: BundleAad,
): Promise<AnswerKeyPayload> {
  const cryptoKey = await crypto.subtle.importKey("raw", key as BufferSource, "AES-GCM", false, [
    "decrypt",
  ]);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(nonceB64) as BufferSource, additionalData: new TextEncoder().encode(aadString(aad)) as BufferSource, tagLength: 128 },
    cryptoKey,
    fromBase64(ciphertextB64) as BufferSource,
  );
  const parsed = answerKeyPayloadSchema.parse(JSON.parse(new TextDecoder().decode(plaintext)));
  return parsed;
}

// --- Ed25519 detached signature -------------------------------------------

export function generateKeypair(): { privateKey: Uint8Array; publicKey: Uint8Array } {
  const privateKey = ed25519.utils.randomPrivateKey();
  const publicKey = ed25519.getPublicKey(privateKey);
  return { privateKey, publicKey };
}

export function signMessage(message: Uint8Array, privateKey: Uint8Array): Uint8Array {
  return ed25519.sign(message, privateKey);
}

export function verifySignature(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  try {
    return ed25519.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

function signedBytes(bundle: Omit<AnswerKeyBundle, "signature">, aad: BundleAad): Uint8Array {
  // Signature covers the AAD binding + encrypted payload + teacher public key.
  const msg = canonicalize({
    ciphertext: bundle.ciphertext,
    layoutHash: aad.layoutHash,
    nonce: bundle.nonce,
    publicKey: bundle.publicKey,
    templateId: aad.templateId,
    version: aad.version,
  });
  return new TextEncoder().encode(msg);
}

export async function makeBundle(
  payload: AnswerKeyPayload,
  key: Uint8Array,
  signing: { privateKey: Uint8Array; publicKey: Uint8Array },
): Promise<AnswerKeyBundle> {
  const aad: BundleAad = {
    version: payload.version,
    templateId: payload.templateId,
    layoutHash: payload.layoutHash,
  };
  const { nonce, ciphertext } = await encryptPayload(payload, key, aad);
  const base: Omit<AnswerKeyBundle, "signature"> = {
    format: BUNDLE_FORMAT,
    version: 1,
    templateId: payload.templateId,
    layoutHash: payload.layoutHash,
    algorithm: "AES-256-GCM",
    signatureAlgorithm: "Ed25519",
    nonce,
    ciphertext,
    publicKey: toBase64(signing.publicKey),
    createdAt: new Date().toISOString(),
  };
  const signature = signMessage(signedBytes(base, aad), signing.privateKey);
  return { ...base, signature: toBase64(signature) };
}

export interface OpenedBundle {
  payload: AnswerKeyPayload;
  signatureValid: boolean;
}

/**
 * Decrypt a bundle with the unlock key. GCM authenticates the AAD binding
 * (a bundle moved to another template fails here); the Ed25519 signature
 * is verified against the embedded teacher public key and reported.
 */
export async function openBundle(bundle: AnswerKeyBundle, key: Uint8Array): Promise<OpenedBundle> {
  const aad: BundleAad = {
    version: bundle.version,
    templateId: bundle.templateId,
    layoutHash: bundle.layoutHash,
  };
  const payload = await decryptPayload(bundle.nonce, bundle.ciphertext, key, aad);
  const signatureValid = verifySignature(
    fromBase64(bundle.signature),
    signedBytes({ ...bundle, signature: "" } as Omit<AnswerKeyBundle, "signature">, aad),
    fromBase64(bundle.publicKey),
  );
  return { payload, signatureValid };
}

/** SHA-256 fingerprint of a public key, formatted for human verification. */
export async function keyFingerprint(publicKey: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", publicKey as BufferSource);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return (hex.match(/.{4}/g) ?? []).join(" ").toUpperCase();
}
