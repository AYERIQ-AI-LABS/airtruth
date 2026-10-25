import { InstallIdSchema } from '@airtruth/aqi';

import { randomId } from '../src/platform/crypto';

// Byte i is (i * 7) mod 256 unless a test overrides it.
let mockBytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7) % 256);

jest.mock('expo-crypto', () => ({
  getRandomValues: (a: Uint8Array) => {
    a.set(mockBytes(a.length));
    return a;
  },
}));

test('randomId maps each byte to the url-safe alphabet', () => {
  expect(randomId(4)).toBe('AHOV'); // mockBytes 0, 7, 14, 21
  expect(randomId(32)).toMatch(/^[A-Za-z0-9_-]{32}$/);
});

test('randomId uses the low six bits, so 64 is "A" and 255 is "_"', () => {
  mockBytes = () => Uint8Array.from([64, 255, 62, 191]);
  expect(randomId(4)).toBe('A_-_');
});

test('randomId(32) satisfies InstallIdSchema', () => {
  mockBytes = (n) => Uint8Array.from({ length: n }, (_, i) => i);
  expect(InstallIdSchema.safeParse(randomId(32)).success).toBe(true);
});
