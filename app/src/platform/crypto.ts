import { getRandomValues } from 'expo-crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * `length` url-safe characters, 6 random bits each (256 is a multiple of 64,
 * so `b & 63` is uniform). getRandomValues, not getRandomBytes: the latter
 * falls back to Math.random in development builds (Task 12 plan, P4).
 */
export function randomId(length: number): string {
  const bytes = getRandomValues(new Uint8Array(length));
  let id = '';
  for (const b of bytes) id += ALPHABET[b & 63];
  return id;
}
