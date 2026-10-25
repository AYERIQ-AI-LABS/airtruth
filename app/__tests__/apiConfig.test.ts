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

// Task 11b D17 (#73): only the origin is kept, so a path cannot double /v1/.
test.each([
  ['https://w.example/v1/', 'https://w.example'],
  ['https://w.example:8443/x?y#z', 'https://w.example:8443'],
  ['https://W.Example', 'https://w.example'],
])('workerUrlFrom keeps only the origin of %s', (workerUrl, want) => {
  expect(workerUrlFrom({ workerUrl })).toBe(want);
});
