import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getMeta, setMeta } from '../src/db';
import type { Env } from '../src/env';
import {
  getSession,
  HANDSHAKE_TIMEOUT_MS,
  HANDSHAKE_URL,
  SessionUnavailableError,
} from '../src/session';
import {
  at,
  EXP,
  EXP2,
  failing,
  fetchMock,
  handshake,
  KEY,
  KEY_ENCODED,
  respond,
  signature,
  T0,
} from './fixtures';

const noKey: Env = { DB: env.DB };
const withKey: Env = { DB: env.DB, OAQ_API_KEY: KEY };
const BASE = 'https://oaq.notf.in/v1/';

// D1 storage is shared by the tests in one file, so each test starts empty.
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM meta').run();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('getSession performs handshake, stores it, and reuses it until 30 min before expiry', async () => {
  const f = fetchMock(handshake(EXP));
  const s1 = await getSession(noKey, f, at(T0));
  expect(s1.expiresAt).toBe(EXP);
  expect(await getSession(noKey, f, at(T0))).toEqual(s1);
  expect(f).toHaveBeenCalledTimes(1);
  f.mockImplementation(handshake(EXP2));
  const s3 = await getSession(noKey, f, at(EXP - 29 * 60));
  expect(f).toHaveBeenCalledTimes(2);
  expect(s3.expiresAt).toBe(EXP2);
});

test('refreshes at exactly T-30 min, not one second earlier', async () => {
  const f = fetchMock(handshake(EXP));
  await getSession(noKey, f, at(T0));
  f.mockImplementation(handshake(EXP2));
  expect((await getSession(noKey, f, at(EXP - 1801))).expiresAt).toBe(EXP);
  expect(f).toHaveBeenCalledTimes(1);
  expect((await getSession(noKey, f, at(EXP - 1800))).expiresAt).toBe(EXP2);
  expect(f).toHaveBeenCalledTimes(2);
});

describe('handshake URL carries token only when OAQ_API_KEY set, URL-encoded', () => {
  test.each([
    ['no key', noKey, HANDSHAKE_URL],
    ['empty key', { DB: env.DB, OAQ_API_KEY: '' }, HANDSHAKE_URL],
    ['key', withKey, `${HANDSHAKE_URL}&token=${KEY_ENCODED}`],
  ])('%s', async (_name, e: Env, url) => {
    const f = fetchMock(handshake(EXP));
    expect((await getSession(e, f, at(T0))).expiresAt).toBe(EXP);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0]?.[0])).toBe(url);
  });
});

test.each([
  ['500 with a valid body', respond({ baseUrl: BASE, signature: signature(EXP) }, 500)],
  ['200 html', respond('<html>error</html>')],
  ['200 {}', respond({})],
  ['no Expires', respond({ baseUrl: BASE, signature: 'URLPrefix=a&KeyName=k&Signature=s' })],
  ['Expires=abc', respond({ baseUrl: BASE, signature: 'URLPrefix=a&Expires=abc&Signature=s' })],
  ['http baseUrl', respond({ baseUrl: 'http://oaq.notf.in/v1/', signature: signature(EXP) })],
  [
    'Expires beyond a safe integer',
    respond({ baseUrl: BASE, signature: 'URLPrefix=a&Expires=99999999999999999999&Signature=s' }),
  ],
])('malformed handshake (%s) never yields a session', async (_name, impl) => {
  const f = fetchMock(impl);
  await expect(getSession(noKey, f, at(T0))).rejects.toBeInstanceOf(SessionUnavailableError);
  expect(f).toHaveBeenCalledTimes(1);
  expect(await getMeta(env.DB, 'session')).toBeNull();
});

test('a handshake expiring within 30 minutes is a failure', async () => {
  const f = fetchMock(handshake(T0 + 1800));
  await expect(getSession(noKey, f, at(T0))).rejects.toBeInstanceOf(SessionUnavailableError);
  expect(f).toHaveBeenCalledTimes(1);
  expect(await getMeta(env.DB, 'session_retry_at')).toBe(String(T0 + 60));
  expect(await getMeta(env.DB, 'session')).toBeNull();
});

test('after a failed handshake, no new attempt until session_retry_at, then exactly one', async () => {
  const f = fetchMock(failing);
  await expect(getSession(noKey, f, at(T0))).rejects.toBeInstanceOf(SessionUnavailableError);
  await expect(getSession(noKey, f, at(T0 + 59))).rejects.toBeInstanceOf(SessionUnavailableError);
  expect(f).toHaveBeenCalledTimes(1);
  f.mockImplementation(handshake(EXP));
  expect((await getSession(noKey, f, at(T0 + 60))).expiresAt).toBe(EXP);
  expect(f).toHaveBeenCalledTimes(2);
});

test('failed refresh returns the stored session while unexpired, throws once expired', async () => {
  const f = fetchMock(handshake(EXP));
  const stored = await getSession(noKey, f, at(T0));
  expect(stored.expiresAt).toBe(EXP);
  f.mockImplementation(failing);
  expect(await getSession(noKey, f, at(EXP - 600))).toEqual(stored);
  expect(f).toHaveBeenCalledTimes(2);
  // Inside the 60 s backoff: the stored session again, with no handshake.
  expect(await getSession(noKey, f, at(EXP - 570))).toEqual(stored);
  expect(f).toHaveBeenCalledTimes(2);
  await expect(getSession(noKey, f, at(EXP))).rejects.toBeInstanceOf(SessionUnavailableError);
  expect(f).toHaveBeenCalledTimes(3);
});

test('a handshake that hangs is aborted after HANDSHAKE_TIMEOUT_MS and backs off', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  // Never answers; rejects only when its signal aborts, as fetch does.
  const f = fetchMock(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }),
  );
  const pending = getSession(noKey, f, at(T0)).catch((e: unknown) => e);
  await vi.waitFor(() => {
    expect(f).toHaveBeenCalledTimes(1);
  });
  expect(f.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  await vi.advanceTimersByTimeAsync(HANDSHAKE_TIMEOUT_MS);
  expect(await pending).toBeInstanceOf(SessionUnavailableError);
  expect(await getMeta(env.DB, 'session_retry_at')).toBe(String(T0 + 60));
});

test('a failed response body is cancelled, not left open', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const f = fetchMock(() => Promise.resolve(new Response(body, { status: 503 })));
  await expect(getSession(noKey, f, at(T0))).rejects.toBeInstanceOf(SessionUnavailableError);
  expect(cancelled).toBe(true);
});

test('corrupt session_retry_at does not block the handshake', async () => {
  await setMeta(env.DB, 'session_retry_at', 'abc');
  const f = fetchMock(handshake(EXP));
  expect((await getSession(noKey, f, at(T0))).expiresAt).toBe(EXP);
  expect(f).toHaveBeenCalledTimes(1);
});

test('corrupt stored session is treated as missing', async () => {
  await setMeta(env.DB, 'session', '{oops');
  const f = fetchMock(handshake(EXP));
  expect((await getSession(noKey, f, at(T0))).expiresAt).toBe(EXP);
  expect(f).toHaveBeenCalledTimes(1);
  expect(JSON.parse((await getMeta(env.DB, 'session')) ?? 'null')).toMatchObject({
    expiresAt: EXP,
  });
});

test('OAQ_API_KEY never leaks into errors or logs', async () => {
  const spies = [
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
  ];
  const output = () => spies.flatMap((s) => s.mock.calls.flat().map(String)).join('\n');
  const leaks = (text: string) => text.includes(KEY) || text.includes(KEY_ENCODED);

  // A runtime fetch error whose message carries the whole URL, token included.
  const f = fetchMock(() =>
    Promise.reject(new TypeError(`connect failed: ${HANDSHAKE_URL}&token=${KEY_ENCODED}`)),
  );
  const error: unknown = await getSession(withKey, f, at(T0)).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SessionUnavailableError);
  expect(f).toHaveBeenCalledTimes(1);
  expect(leaks((error as Error).message)).toBe(false);
  expect(output()).toContain('session_handshake_failed');
  expect(leaks(output())).toBe(false);

  f.mockImplementation(handshake(EXP));
  expect((await getSession(withKey, f, at(T0 + 60))).expiresAt).toBe(EXP);
  expect(output()).toContain('session_refreshed');
  expect(leaks(output())).toBe(false);
  expect(leaks(String(await getMeta(env.DB, 'session')))).toBe(false);
});

test('logs are single-line JSON with an event field', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const f = fetchMock(handshake(EXP));
  await getSession(noKey, f, at(T0));
  f.mockImplementation(failing);
  await getSession(noKey, f, at(EXP - 1000));
  expect(log).toHaveBeenCalledTimes(2);
  const lines = log.mock.calls.map((args) => {
    expect(args).toHaveLength(1);
    return String(args[0]);
  });
  for (const line of lines) expect(line).not.toContain('\n');
  const events = lines.map((line) => (JSON.parse(line) as { event: unknown }).event);
  expect(events).toEqual(['session_refreshed', 'session_handshake_failed']);
});
