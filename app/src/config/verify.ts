// The remote config signature check (A3, Task 11b D1, D2, D4). Hermes has no
// crypto.subtle, so the app verifies with noble everywhere, tests included:
// the worker signs with WebCrypto Ed25519, and the tests sign the same way.
import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';

// noble's synchronous API needs a SHA-512; verification draws no randomness,
// so no getRandomValues polyfill is needed.
ed.hashes.sha512 = sha512;

/** Unpadded base64url characters for a byte count: 32 → 43, 64 → 86. */
const encodedLength = (bytes: number): number => Math.ceil((bytes * 4) / 3);

/**
 * The bytes of an unpadded base64url string of exactly `bytes` bytes, or null.
 * It pads to a multiple of 4 before `atob`, which need not forgive missing
 * padding on Hermes (plan, R6).
 */
export function base64UrlBytes(text: string, bytes: number): Uint8Array | null {
  if (text.length !== encodedLength(bytes) || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const standard = text.replace(/-/g, '+').replace(/_/g, '/');
  let binary: string;
  try {
    binary = atob(standard + '='.repeat((4 - (standard.length % 4)) % 4));
  } catch {
    return null;
  }
  if (binary.length !== bytes) return null;
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/**
 * True only when `signature` (an `X-Config-Signature` value) is the Ed25519
 * signature of `body` (its bytes, or a string's UTF-8 bytes; pass the bytes
 * when the caller already has them) under `publicKey` (both base64url),
 * by strict RFC 8032 rules. Never throws: anything malformed is false. Two
 * headers joined by ", " fail the format check, by intent (plan, R15).
 */
export function verifyConfigSignature(
  body: Uint8Array | string,
  signature: string,
  publicKey: string | null,
): boolean {
  if (publicKey === null) return false;
  const sig = base64UrlBytes(signature, 64);
  const key = base64UrlBytes(publicKey, 32);
  if (sig === null || key === null) return false;
  try {
    const message = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    return ed.verify(sig, message, key, { zip215: false });
  } catch {
    // noble throws on a point that is not on the curve (plan, P3).
    return false;
  }
}
