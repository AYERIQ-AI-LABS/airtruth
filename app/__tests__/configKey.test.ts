import appConfig from '../app.config';

// The remote config public key (Task 9b, A3): 32 raw Ed25519 bytes in
// base64url. Never the private key, which is 64 standard-base64 characters.
test('app.config.ts carries the config public key as 43 base64url characters', () => {
  const extra = (appConfig as { extra?: { configPublicKey?: unknown } }).extra;
  expect(extra?.configPublicKey).toEqual(expect.stringMatching(/^[A-Za-z0-9_-]{43}$/));
});
