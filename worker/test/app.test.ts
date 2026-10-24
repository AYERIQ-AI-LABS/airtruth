import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import {
  allOk,
  at,
  dataCalls,
  EXP,
  EXP2,
  failing,
  FEED_EXP,
  FEED_EXP2,
  fetchMock,
  handshake,
  inOrder,
  KEY,
  KEY_ENCODED,
  NOW_SEC,
  oaqServer,
  respond,
  signature,
  T0,
} from './fixtures';

const noKey: Env = { DB: env.DB };

// D1 storage is shared by the tests in one file, so each test starts empty.
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM meta').run();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const appAt = (unixSeconds: number, f: typeof fetch) =>
  createApp({ fetch: f, now: () => at(unixSeconds) });

test('GET /v1/session returns the session JSON with a 5-minute public cache', async () => {
  const res = await appAt(T0, fetchMock(handshake(EXP))).request('/v1/session', {}, noKey);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    baseUrl: 'https://oaq.notf.in/v1/',
    signature: signature(EXP),
    expiresAt: EXP,
  });
  expect(res.headers.get('cache-control')).toBe('public, max-age=300');
});

test('the cache lifetime never outlasts the session being fresh', async () => {
  const f = fetchMock(handshake(EXP));
  expect((await appAt(T0, f).request('/v1/session', {}, noKey)).status).toBe(200);
  // 120 s before the 30-minute margin: an HTTP cache may keep it 120 s, not 300.
  const res = await appAt(EXP - 1800 - 120, f).request('/v1/session', {}, noKey);
  expect(res.status).toBe(200);
  expect(f).toHaveBeenCalledTimes(1);
  expect(res.headers.get('cache-control')).toBe('public, max-age=120');
});

test('GET /v1/session refreshes a session that is no longer fresh and serves the new one', async () => {
  const f = fetchMock(handshake(EXP));
  expect((await appAt(T0, f).request('/v1/session', {}, noKey)).status).toBe(200);
  f.mockImplementation(handshake(EXP2));
  const res = await appAt(EXP - 1800, f).request('/v1/session', {}, noKey);
  expect(f).toHaveBeenCalledTimes(2);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    baseUrl: 'https://oaq.notf.in/v1/',
    signature: signature(EXP2),
    expiresAt: EXP2,
  });
});

test('GET /session is 404', async () => {
  const res = await appAt(T0, fetchMock(handshake(EXP))).request('/session', {}, noKey);
  expect(res.status).toBe(404);
});

test('GET /v1/session is 502 no-store when the only session is inside its last 30 minutes', async () => {
  const f = fetchMock(handshake(EXP));
  expect((await appAt(T0, f).request('/v1/session', {}, noKey)).status).toBe(200);
  f.mockImplementation(failing);
  const res = await appAt(EXP - 1800, f).request('/v1/session', {}, noKey);
  expect(f).toHaveBeenCalledTimes(2);
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ error: 'upstream' });
  expect(res.headers.get('cache-control')).toBe('no-store');
});

test('GET /v1/session is 502 no-store when there is no session', async () => {
  const res = await appAt(T0, fetchMock(failing)).request('/v1/session', {}, noKey);
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ error: 'upstream' });
  expect(res.headers.get('cache-control')).toBe('no-store');
});

test('the key never appears in the response', async () => {
  const withKey: Env = { DB: env.DB, OAQ_API_KEY: KEY };
  const res = await appAt(T0, fetchMock(handshake(EXP))).request('/v1/session', {}, withKey);
  expect(res.status).toBe(200);
  const text = `${await res.text()}\n${JSON.stringify([...res.headers])}`;
  expect(text.includes(KEY) || text.includes(KEY_ENCODED)).toBe(false);
});

test('an unexpected error is 500 internal with no detail', async () => {
  const spies = [
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
  ];
  const brokenDb = {
    prepare() {
      throw new Error('boom secret');
    },
  } as unknown as D1Database;
  const res = await appAt(T0, fetchMock(handshake(EXP))).request('/v1/session', {}, {
    DB: brokenDb,
  } satisfies Env);
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: 'internal' });
  expect(res.headers.get('cache-control')).toBe('no-store');
  const output = spies.flatMap((s) => s.mock.calls.flat().map(String)).join('\n');
  expect(output).toContain('unhandled_error');
  expect(output).not.toContain('boom secret');
});

describe('GET /v1/aqi/:provider/:stationId', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  test('GET /v1/aqi/cpcb/103 returns the station AQI with a 5-minute public cache', async () => {
    const res = await appAt(NOW_SEC, oaqServer(allOk())).request('/v1/aqi/cpcb/103', {}, noKey);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      provider: 'cpcb',
      id: '103',
      name: 'CRRI Mathura Road, Delhi - IITM',
      aqi: 141,
      band: 'moderate',
      dominant: 'pm10',
      capped: false,
      complete: true,
      stale: false,
      ageMinutes: 30,
      lastSeen: '2026-10-24T17:00:00+05:30',
    });
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
  });

  test('an unknown station is 404 no-store', async () => {
    const res = await appAt(NOW_SEC, oaqServer(allOk())).request('/v1/aqi/cpcb/999999', {}, noKey);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown station' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('an unknown provider is 404 and reads nothing', async () => {
    const f = oaqServer(allOk());
    const res = await appAt(NOW_SEC, f).request('/v1/aqi/nope/103', {}, noKey);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown station' });
    expect(f).not.toHaveBeenCalled();
  });

  test('a provider never fetched is 502 upstream, not 404', async () => {
    const f = oaqServer({ ...allOk(), cpcb: respond('down', 500) });
    const res = await appAt(NOW_SEC, f).request('/v1/aqi/cpcb/103', {}, noKey);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('two requests within 15 minutes fetch the feeds once', async () => {
    const f = oaqServer(allOk());
    expect((await appAt(NOW_SEC, f).request('/v1/aqi/cpcb/103', {}, noKey)).status).toBe(200);
    const later = await appAt(NOW_SEC + 600, f).request('/v1/aqi/airview/10091', {}, noKey);
    expect(later.status).toBe(200);
    expect(dataCalls(f)).toHaveLength(5);
  });

  test('after a revoked signature is replaced, GET /v1/session serves the new one', async () => {
    const f = oaqServer(
      allOk(),
      inOrder(handshake(FEED_EXP), handshake(FEED_EXP2)),
      (s) => s === signature(FEED_EXP2),
    );
    expect((await appAt(NOW_SEC, f).request('/v1/aqi/cpcb/103', {}, noKey)).status).toBe(200);
    const res = await appAt(NOW_SEC, f).request('/v1/session', {}, noKey);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      signature: signature(FEED_EXP2),
      expiresAt: FEED_EXP2,
    });
  });

  test('GET /aqi/cpcb/103 is 404', async () => {
    const res = await appAt(NOW_SEC, oaqServer(allOk())).request('/aqi/cpcb/103', {}, noKey);
    expect(res.status).toBe(404);
  });
});
