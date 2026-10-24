// Per-install bearer authentication for the alert routes (S1), and the
// hashed id tag that log lines carry instead of an install id.

// 32 random bytes, base64url without padding, exactly as the app makes it
// (Task 19). The scheme is matched case-sensitively on purpose: the only
// client is our app, which always sends "Bearer".
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

/** The install secret from an Authorization header, or null when it is not exactly one. */
export function bearerSecret(header: string | undefined): string | null {
  return header === undefined ? null : (BEARER.exec(header)?.[1] ?? null);
}

/** Constant-time equality of two hashes, so a wrong secret leaks no prefix. */
export function sameHash(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}

/** Lowercase hex SHA-256 of a UTF-8 string. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** What a log line may say about an install: 8 hex characters of its SHA-256. */
export async function idTag(installId: string): Promise<string> {
  return (await sha256Hex(installId)).slice(0, 8);
}
