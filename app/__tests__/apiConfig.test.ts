import { ProviderId } from '@airtruth/aqi';

import { HANDSHAKE_URL, PROVIDERS, workerUrlFrom } from '../src/api/config';

test.each([
  [{}, null],
  [{ workerUrl: 'https://w.example/' }, 'https://w.example'],
  [{ workerUrl: 'https://w.example' }, 'https://w.example'],
  [{ workerUrl: 'http://w.example' }, null],
  [{ workerUrl: 'not a url' }, null],
  [{ workerUrl: 42 }, null],
])('workerUrlFrom(%j) is %p', (extra, want) => {
  expect(workerUrlFrom(extra)).toBe(want);
});

test('PROVIDERS is the aqi order', () => {
  expect(PROVIDERS).toEqual(ProviderId.options);
});

test('the handshake URL is keyless', () => {
  expect(HANDSHAKE_URL).not.toMatch(/token/i);
});
