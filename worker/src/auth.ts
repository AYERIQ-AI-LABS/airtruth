// Per-install bearer authentication for the alert routes (S1), and the
// hashed id tag that log lines carry instead of an install id.

/** Lowercase hex SHA-256 of a UTF-8 string. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** What a log line may say about an install: 8 hex characters of its SHA-256. */
export async function idTag(installId: string): Promise<string> {
  return (await sha256Hex(installId)).slice(0, 8);
}
