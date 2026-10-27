import fc from 'fast-check';

import appConfig from '../app.config';
import { base64UrlBytes, verifyConfigSignature } from '../src/config/verify';
import {
  fromBase64Url,
  newConfigKeyPair,
  RFC8032_TEST1,
  SEEDED_BODY,
  toBase64,
  toBase64Url,
  type ConfigKeyPair,
} from '../test/configFakes';

let key: ConfigKeyPair;
let other: ConfigKeyPair;
let sig: string;
beforeAll(async () => {
  key = await newConfigKeyPair();
  other = await newConfigKeyPair();
  sig = await key.sign(SEEDED_BODY);
});

// The positive cases also pass against the Task 2 stub; they guard against an
// implementation that rejects everything (plan, Task 2 Step 2).
describe('verifyConfigSignature accepts what the key signed', () => {
  test('RFC 8032 §7.1 TEST 1 verifies', () => {
    const { message, signature, publicKey } = RFC8032_TEST1;
    expect(verifyConfigSignature(message, signature, publicKey)).toBe(true);
  });

  test('a WebCrypto signature over the seeded body verifies', () => {
    expect(verifyConfigSignature(SEEDED_BODY, sig, key.publicKey)).toBe(true);
  });

  test('a non-ASCII body signed as UTF-8 verifies (D4)', async () => {
    const body = SEEDED_BODY.replace('null', '"Café closed: ₹ and 😀 still fine"');
    expect(verifyConfigSignature(body, await key.sign(body), key.publicKey)).toBe(true);
  });
});

describe('verifyConfigSignature rejects everything else, never throwing', () => {
  const flip = (s: string, i: number) =>
    s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);

  test.each<[string, () => [string, string, string | null]]>([
    [
      'one byte changed in the body',
      () => [SEEDED_BODY.replace('1.0.0', '1.0.1'), sig, key.publicKey],
    ],
    ['a body with a trailing space', () => [`${SEEDED_BODY} `, sig, key.publicKey]],
    ['signed by another key', () => [SEEDED_BODY, sig, other.publicKey]],
    ['the signature with one character changed', () => [SEEDED_BODY, flip(sig, 10), key.publicKey]],
    ['the signature padded with ==', () => [SEEDED_BODY, `${sig}==`, key.publicKey]],
    ['the signature one character short', () => [SEEDED_BODY, sig.slice(0, 85), key.publicKey]],
    ['the signature in standard base64', () => [SEEDED_BODY, toBase64(sig), key.publicKey]],
    ['two signatures joined by ", " (R15)', () => [SEEDED_BODY, `${sig}, ${sig}`, key.publicKey]],
    ['an empty signature', () => [SEEDED_BODY, '', key.publicKey]],
    ['a null public key', () => [SEEDED_BODY, sig, null]],
    ['a public key one character short', () => [SEEDED_BODY, sig, key.publicKey.slice(0, 42)]],
    ['a public key in standard base64', () => [SEEDED_BODY, sig, toBase64(key.publicKey)]],
    ['the signature used as the key', () => [SEEDED_BODY, sig, sig]],
  ])('%s → false', (_, args) => {
    const [body, signature, publicKey] = args();
    expect(verifyConfigSignature(body, signature, publicKey)).toBe(false);
  });

  test('random body, signature and key strings never throw and never verify', () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.string({ maxLength: 100 }),
        fc.option(fc.string({ maxLength: 50 })),
        (b, s, k) => {
          expect(verifyConfigSignature(b, s, k)).toBe(false);
        },
      ),
    );
  });

  test('a signature of 86 url-safe characters that is not a valid point → false, not a throw', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_-]{86}$/), (s) => {
        expect(verifyConfigSignature(SEEDED_BODY, s, key.publicKey)).toBe(false);
      }),
      { numRuns: 50 },
    );
  });
});

describe('base64UrlBytes', () => {
  test('decodes the unpadded forms of 32 and 64 bytes', () => {
    expect(base64UrlBytes(key.publicKey, 32)).toEqual(fromBase64Url(key.publicKey));
    expect(base64UrlBytes(sig, 64)).toEqual(fromBase64Url(sig));
  });

  test.each([
    ['padding', (s: string) => `${s}=`],
    ['standard alphabet', (s: string) => s.replace(/./, '+')],
    ['one character short', (s: string) => s.slice(1)],
    ['one character long', (s: string) => `${s}A`],
    ['whitespace', (s: string) => ` ${s.slice(1)}`],
  ])('rejects %s', (_, change) => {
    expect(base64UrlBytes(change(key.publicKey), 32)).toBeNull();
  });

  test('app.config.ts configPublicKey decodes to 32 bytes', () => {
    expect(base64UrlBytes(appConfig.extra?.configPublicKey, 32)).not.toBeNull();
  });
});

// First code review, M4: the caller encodes the body once and passes the bytes.
describe('verifyConfigSignature over bytes', () => {
  test('the UTF-8 bytes of the signed body verify', () => {
    expect(verifyConfigSignature(new TextEncoder().encode(SEEDED_BODY), sig, key.publicKey)).toBe(
      true,
    );
  });

  test('bytes with one changed do not', () => {
    const bytes = new TextEncoder().encode(SEEDED_BODY);
    bytes[5] = (bytes[5] ?? 0) ^ 1;
    expect(verifyConfigSignature(bytes, sig, key.publicKey)).toBe(false);
  });
});

// Second code review, M7: strict RFC 8032 (zip215: false, D1). The identity
// point as the public key with R = identity and S = 0 verifies any message
// under ZIP-215 and must fail under strict rules.
test('a small-order (identity) key and signature never verify', () => {
  const identityKey = new Uint8Array(32);
  identityKey[0] = 1;
  const identitySig = new Uint8Array(64);
  identitySig[0] = 1;
  expect(
    verifyConfigSignature(SEEDED_BODY, toBase64Url(identitySig), toBase64Url(identityKey)),
  ).toBe(false);
  expect(verifyConfigSignature('', toBase64Url(identitySig), toBase64Url(identityKey))).toBe(false);
});
