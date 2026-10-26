import {
  CONFIG_MAX_BYTES,
  DEFAULT_REMOTE_CONFIG,
  RemoteConfigSchema,
  type RemoteConfig,
} from '@airtruth/aqi';
import fc from 'fast-check';

import appConfig from '../app.config';
import {
  CONFIG_PUBLIC_KEY,
  CONFIG_REFRESH_MS,
  initialConfig,
  isRefreshDue,
  loadRemoteConfig,
  readCachedConfig,
  readCachedRecord,
  REMOTE_CONFIG_KEY,
  SHORT_REFRESH_MS,
  type ConfigDeps,
  type ConfigFailure,
} from '../src/config/remote';
import type { KeyValueStore } from '../src/store/storage';
import { newConfigKeyPair, SEEDED_BODY, type ConfigKeyPair } from '../test/configFakes';
import { calledUrls, json, makeDeps, NOW, status, WORKER, type Answer } from '../test/apiFakes';

/** `text` (a JSON object) with `insert` just after its opening brace. */
function afterBrace(text: string, insert: string): string {
  if (!text.startsWith('{')) throw new Error('afterBrace: not a JSON object');
  return `{${insert}${text.slice(1)}`;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const CONFIG_URL = `${WORKER}/v1/config?t=${NOW}`;

let key: ConfigKeyPair;
let other: ConfigKeyPair;
beforeAll(async () => {
  key = await newConfigKeyPair();
  other = await newConfigKeyPair();
});

const body = (c: Partial<RemoteConfig>) => JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, ...c });
const PROXY = body({ dataPath: 'proxy' });
const BLOCKING = body({ minAppVersion: '9.0.0' });
// An unknown key of 'é' (2 bytes each in UTF-8): under CONFIG_MAX_BYTES in UTF-16
// units, over it in bytes (second code review, M6).
const WIDE = afterBrace(PROXY, `"pad":"${'é'.repeat(4100)}",`);

/** A 200 with the signature of `signedText` (by `by`) over the actual `text`. */
async function signed(
  text: string,
  { by = key, signedText = text }: { by?: ConfigKeyPair; signedText?: string } = {},
): Promise<Response> {
  return new Response(text, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'X-Config-Signature': await by.sign(signedText),
    },
  });
}

function deps(answer: (url: string) => Answer | Promise<Answer>, o: Partial<ConfigDeps> = {}) {
  const d = makeDeps(answer, o);
  return { ...d, publicKey: o.publicKey === undefined ? key.publicKey : o.publicKey };
}

const blob = (b: string | null, checkedAt: number, failure: ConfigFailure | null = null) =>
  JSON.stringify({ body: b, checkedAt, failure });
const stored = (store: KeyValueStore) => JSON.parse(store.getString(REMOTE_CONFIG_KEY) ?? 'null');

describe('the bundled public key', () => {
  test('CONFIG_PUBLIC_KEY is app.config.ts extra.configPublicKey', () => {
    expect(CONFIG_PUBLIC_KEY).toBe(appConfig.extra?.configPublicKey);
  });
});

describe('loadRemoteConfig with no worker URL (D5)', () => {
  test('→ the bundled default, no fetch, nothing written', async () => {
    const d = deps(() => 'network', { workerUrl: null });
    await expect(loadRemoteConfig(d)).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
    expect(d.fetch).not.toHaveBeenCalled();
    expect(d.store.getString(REMOTE_CONFIG_KEY)).toBeUndefined();
  });

  test('a cached minAppVersion 9.0.0 is ignored, so a block cannot stick (R11)', async () => {
    const d = deps(() => 'network', { workerUrl: null });
    d.store.set(REMOTE_CONFIG_KEY, blob(BLOCKING, NOW));
    await expect(loadRemoteConfig(d)).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
    expect(initialConfig(d)).toEqual(DEFAULT_REMOTE_CONFIG);
    expect(d.fetch).not.toHaveBeenCalled();
    expect(stored(d.store)).toEqual({ body: BLOCKING, checkedAt: NOW, failure: null });
  });
});

describe('loadRemoteConfig with a worker (D5, D6)', () => {
  test('a signed valid config is returned and cached; the URL carries ?t= and no cache option', async () => {
    const d = deps(() => signed(PROXY));
    await expect(loadRemoteConfig(d)).resolves.toEqual({
      ...DEFAULT_REMOTE_CONFIG,
      dataPath: 'proxy',
    });
    expect(calledUrls(d.fetch)).toEqual([CONFIG_URL]);
    const init = d.fetch.mock.calls[0]?.[1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.cache).toBeUndefined();
    expect(stored(d.store)).toEqual({ body: PROXY, checkedAt: NOW, failure: null });
    expect(readCachedConfig(d.store)?.config).toEqual({
      ...DEFAULT_REMOTE_CONFIG,
      dataPath: 'proxy',
    });
    expect(initialConfig(d).dataPath).toBe('proxy');
  });

  test('worker down with no cache → bundled default, failure network', async () => {
    const d = deps(() => 'network');
    await expect(loadRemoteConfig(d)).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
    expect(stored(d.store)).toEqual({ body: null, checkedAt: NOW, failure: 'network' });
  });

  test('worker down with a cache → the cached config, its body kept', async () => {
    const d = deps(() => 'network');
    d.store.set(REMOTE_CONFIG_KEY, blob(PROXY, NOW - 2 * HOUR));
    await expect(loadRemoteConfig(d)).resolves.toMatchObject({ dataPath: 'proxy' });
    expect(stored(d.store)).toEqual({ body: PROXY, checkedAt: NOW, failure: 'network' });
  });

  test('a hang is aborted at 10 s and falls back, failure network', async () => {
    jest.useFakeTimers();
    try {
      const d = deps(() => 'hang');
      const p = loadRemoteConfig(d);
      await jest.advanceTimersByTimeAsync(9_999);
      expect(stored(d.store)).toBeNull();
      await jest.advanceTimersByTimeAsync(1);
      await expect(p).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
      expect(stored(d.store)).toMatchObject({ failure: 'network' });
    } finally {
      jest.useRealTimers();
    }
  });

  // Review Focus 1: nothing but exactly what the key signed is applied or cached.
  test.each<[string, () => Promise<Answer>, Partial<ConfigDeps>?]>([
    ['a signature by another key', () => signed(PROXY, { by: other })],
    [
      'a body with one byte changed',
      () => signed(PROXY.replace('proxy', 'proxx'), { signedText: PROXY }),
    ],
    ['a signature over a different body', () => signed(PROXY, { signedText: BLOCKING })],
    ['no signature header', async () => json(JSON.parse(PROXY))],
    ['a null public key', () => signed(PROXY), { publicKey: null }],
    ['a malformed public key', () => signed(PROXY), { publicKey: 'not a key' }],
    [
      'two signature headers (R15)',
      async () => {
        const sig = await key.sign(PROXY);
        const h = new Headers({ 'X-Config-Signature': sig });
        h.append('X-Config-Signature', sig);
        return new Response(PROXY, { status: 200, headers: h });
      },
    ],
    ['signed but off-schema', () => signed(body({ dataPath: 'cdn' as 'proxy' }))],
    ['signed but not JSON', () => signed('{"version":1,')],
    [
      'signed with 33 flags',
      () =>
        signed(
          body({
            flags: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`f${i}`, true])),
          }),
        ),
    ],
    [
      'signed but over CONFIG_MAX_BYTES',
      () => signed(afterBrace(PROXY, ' '.repeat(CONFIG_MAX_BYTES))),
    ],
    ['HTTP 503', async () => status(503)],
    ['HTTP 404', async () => status(404)],
    ['HTTP 429', async () => status(429, { 'Retry-After': '60' })],
    ['HTTP 204', async () => new Response(null, { status: 204 })],
    // Second code review, M5: a correctly signed body is refused unless it is a 200.
    [
      'a signed body with HTTP 500',
      async () => {
        const r = await signed(PROXY);
        return new Response(PROXY, { status: 500, headers: r.headers });
      },
    ],
    [
      'a signed body with HTTP 206',
      async () => {
        const r = await signed(PROXY);
        return new Response(PROXY, { status: 206, headers: r.headers });
      },
    ],
    // M6: within CONFIG_MAX_BYTES UTF-16 units but over it in UTF-8 bytes.
    ['signed but over CONFIG_MAX_BYTES in UTF-8 bytes only', () => signed(WIDE)],
  ])('%s → the cached config; cache body unchanged, failure response', async (...row) => {
    // Rest args: a third named parameter would make Jest pass a done callback.
    const [, answer, o] = row;
    const d = deps(answer, o);
    d.store.set(REMOTE_CONFIG_KEY, blob(BLOCKING, NOW - 2 * HOUR));
    await expect(loadRemoteConfig(d)).resolves.toMatchObject({ minAppVersion: '9.0.0' });
    expect(stored(d.store)).toEqual({ body: BLOCKING, checkedAt: NOW, failure: 'response' });
  });

  test('a body of exactly CONFIG_MAX_BYTES with a valid signature is accepted', async () => {
    const exact = afterBrace(PROXY, ' '.repeat(CONFIG_MAX_BYTES - PROXY.length));
    const d = deps(() => signed(exact));
    await expect(loadRemoteConfig(d)).resolves.toMatchObject({ dataPath: 'proxy' });
  });

  test('unknown keys in a signed config are stripped, and the cache keeps the signed text', async () => {
    const text = afterBrace(body({ dataPath: 'proxy' }), '"future":1,');
    const d = deps(() => signed(text));
    const config = await loadRemoteConfig(d);
    expect(config).toEqual({ ...DEFAULT_REMOTE_CONFIG, dataPath: 'proxy' });
    expect(stored(d.store).body).toBe(text);
  });

  test('the seeded worker body verifies and parses to the default', async () => {
    const d = deps(() => signed(SEEDED_BODY));
    await expect(loadRemoteConfig(d)).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
    expect(stored(d.store)).toMatchObject({ failure: null });
  });

  test('a store whose set throws still resolves', async () => {
    const d = deps(() => signed(PROXY));
    const store: KeyValueStore = {
      getString: () => undefined,
      set: () => {
        throw new Error('disk full');
      },
      remove: () => true,
    };
    await expect(loadRemoteConfig({ ...d, store })).resolves.toMatchObject({ dataPath: 'proxy' });
  });

  test('a store whose getString throws still resolves', async () => {
    const d = deps(() => 'network');
    const store: KeyValueStore = {
      getString: () => {
        throw new Error('io');
      },
      set: () => undefined,
      remove: () => true,
    };
    await expect(loadRemoteConfig({ ...d, store })).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
    expect(initialConfig({ ...d, store })).toEqual(DEFAULT_REMOTE_CONFIG);
  });
});

describe('readCachedConfig (D6)', () => {
  test.each([
    ['not JSON', 'not json'],
    ['a wrong shape', JSON.stringify({ body: 1, checkedAt: 'x' })],
    ['an unknown failure kind', blob(PROXY, NOW).replace('null}', '"boom"}')],
    ['null', 'null'],
  ])('a stored blob that is %s is removed and reads as null', (_, raw) => {
    const d = deps(() => 'network');
    d.store.set(REMOTE_CONFIG_KEY, raw);
    expect(readCachedConfig(d.store)).toBeNull();
    expect(d.store.getString(REMOTE_CONFIG_KEY)).toBeUndefined();
  });

  test('a stored body the schema rejects reads as config null, with checkedAt and failure kept', () => {
    const d = deps(() => 'network');
    d.store.set(REMOTE_CONFIG_KEY, blob('{"version":2}', NOW - MIN, 'network'));
    expect(readCachedConfig(d.store)).toEqual({
      config: null,
      body: '{"version":2}',
      checkedAt: NOW - MIN,
      failure: 'network',
    });
    expect(initialConfig(d)).toEqual(DEFAULT_REMOTE_CONFIG);
  });
});

describe('loadRemoteConfig never rejects (Review Focus 2)', () => {
  test('any fetch outcome × any stored blob resolves to a valid config', async () => {
    const signedPair = { text: PROXY, sig: await key.sign(PROXY) };
    const header = fc.oneof(
      fc.constant(undefined),
      fc.constant(signedPair.sig),
      fc.string({ maxLength: 100 }),
      fc.stringMatching(/^[A-Za-z0-9_-]{86}$/),
    );
    const text = fc.oneof(
      fc.constant(signedPair.text),
      fc.string({ maxLength: 200 }),
      fc.string({ minLength: 8000, maxLength: 20_000 }),
      fc.constant(BLOCKING),
    );
    const outcome = fc.oneof(
      fc.constant<'network' | 'hang'>('network'),
      fc.constant<'network' | 'hang'>('hang'),
      fc.record({ code: fc.integer({ min: 200, max: 599 }), header, text }),
    );
    const blobArb = fc.oneof(
      fc.constant(undefined),
      fc.constant('not json'),
      fc.string({ maxLength: 50 }),
      fc.constant(blob(BLOCKING, NOW - HOUR)),
      fc.constant(blob('{"version":2}', NOW)),
      fc.constant(JSON.stringify({ body: 5 })),
    );
    jest.useFakeTimers();
    try {
      await fc.assert(
        fc.asyncProperty(outcome, blobArb, async (o, raw) => {
          const d = deps(() => {
            if (typeof o === 'string') return o;
            const headers: Record<string, string> = {};
            if (o.header !== undefined) headers['X-Config-Signature'] = o.header;
            const noBody = o.code === 204 || o.code === 205 || o.code === 304;
            return new Response(noBody ? null : o.text, { status: o.code, headers });
          });
          if (raw !== undefined) d.store.set(REMOTE_CONFIG_KEY, raw);
          const p = loadRemoteConfig(d);
          await jest.advanceTimersByTimeAsync(10_000);
          const config = await p;
          expect(RemoteConfigSchema.safeParse(config).success).toBe(true);
        }),
        { numRuns: 150 },
      );
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('isRefreshDue (D8)', () => {
  const rec = (checkedAt: number, failure: ConfigFailure | null = null) => ({ checkedAt, failure });

  test('the intervals are an hour and 5 minutes', () => {
    expect(CONFIG_REFRESH_MS).toBe(HOUR);
    expect(SHORT_REFRESH_MS).toBe(5 * MIN);
  });

  test.each([
    [null, false, true],
    [rec(NOW - HOUR + 1), false, false],
    [rec(NOW - HOUR), false, true],
    [rec(NOW + 1), false, true], // the clock moved back
    [rec(NOW), false, false],
    [rec(NOW - 5 * MIN), true, true], // blocked
    [rec(NOW - 5 * MIN + 1), true, false],
    [rec(NOW - 5 * MIN, 'network'), false, true], // R7
    [rec(NOW - 5 * MIN + 1, 'network'), false, false],
    [rec(NOW - 5 * MIN, 'response'), false, false],
    [rec(NOW - HOUR + 1, 'response'), false, false],
    [rec(NOW - HOUR, 'response'), false, true],
  ])('isRefreshDue(%j, blocked %p) at NOW is %p', (record, blocked, want) => {
    expect(isRefreshDue(record, NOW, blocked)).toBe(want);
  });
});

describe('first code review fixes', () => {
  // M3: a response without a signature is refused before its body is read.
  test('no X-Config-Signature: the body is cancelled, never read, failure response', async () => {
    const text = jest.fn(() => Promise.resolve(PROXY));
    const cancel = jest.fn(() => Promise.resolve());
    const res = {
      status: 200,
      headers: new Headers(),
      text,
      body: { cancel },
    } as unknown as Response;
    const d = deps(() => res);
    await expect(loadRemoteConfig(d)).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
    expect(text).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stored(d.store)).toMatchObject({ failure: 'response' });
  });

  // M8: a body cut off mid-stream is a network failure (retried in 5 minutes).
  test('a body that errors mid-stream is failure network, and the cache is kept', async () => {
    const sig = await key.sign(PROXY);
    const d = deps(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"vers'));
              controller.error(new Error('connection reset'));
            },
          }),
          { status: 200, headers: { 'X-Config-Signature': sig } },
        ),
    );
    d.store.set(REMOTE_CONFIG_KEY, blob(BLOCKING, NOW - 2 * HOUR));
    await expect(loadRemoteConfig(d)).resolves.toMatchObject({ minAppVersion: '9.0.0' });
    expect(stored(d.store)).toEqual({ body: BLOCKING, checkedAt: NOW, failure: 'network' });
  });

  // M5: the refresh rule reads the record without parsing the body.
  test('readCachedRecord returns checkedAt and failure even when the body no longer parses', () => {
    const d = deps(() => 'network');
    d.store.set(REMOTE_CONFIG_KEY, blob('{"version":2}', NOW - MIN, 'network'));
    expect(readCachedRecord(d.store)).toEqual({ checkedAt: NOW - MIN, failure: 'network' });
  });

  test('readCachedRecord is null with no blob or a bad one, which it removes', () => {
    const d = deps(() => 'network');
    expect(readCachedRecord(d.store)).toBeNull();
    d.store.set(REMOTE_CONFIG_KEY, 'not json');
    expect(readCachedRecord(d.store)).toBeNull();
    expect(d.store.getString(REMOTE_CONFIG_KEY)).toBeUndefined();
  });
});

describe('second code review fixes', () => {
  test('WIDE is within CONFIG_MAX_BYTES UTF-16 units but over it in bytes (M6)', () => {
    expect(WIDE.length).toBeLessThanOrEqual(CONFIG_MAX_BYTES);
    expect(new TextEncoder().encode(WIDE).length).toBeGreaterThan(CONFIG_MAX_BYTES);
  });

  // N14 (coordinator ruling): a declared Content-Length over the limit is
  // refused before the body is downloaded.
  test('Content-Length over CONFIG_MAX_BYTES: refused, the body never read', async () => {
    const text = jest.fn(() => Promise.resolve(PROXY));
    const cancel = jest.fn(() => Promise.resolve());
    const res = {
      status: 200,
      headers: new Headers({
        'X-Config-Signature': await key.sign(PROXY),
        'Content-Length': String(CONFIG_MAX_BYTES + 1),
      }),
      text,
      body: { cancel },
    } as unknown as Response;
    const d = deps(() => res);
    await expect(loadRemoteConfig(d)).resolves.toEqual(DEFAULT_REMOTE_CONFIG);
    expect(text).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stored(d.store)).toMatchObject({ failure: 'response' });
  });

  test('a Content-Length at the limit, or a malformed one, is read as usual', async () => {
    for (const length of [String(CONFIG_MAX_BYTES), 'abc']) {
      const r = await signed(PROXY);
      const headers = new Headers(r.headers);
      headers.set('Content-Length', length);
      const d = deps(() => new Response(PROXY, { status: 200, headers }));
      await expect(loadRemoteConfig(d)).resolves.toMatchObject({ dataPath: 'proxy' });
    }
  });
});
