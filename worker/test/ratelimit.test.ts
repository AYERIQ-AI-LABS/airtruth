import wranglerToml from '../wrangler.toml?raw';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { fakeLimiter, fetchMock, INSTALL_ID, metricsSpy } from './fixtures';

const db = env.DB;
// No test here may reach the network: an unlimited route would get this fetch.
const offline = fetchMock(() => Promise.reject(new Error('offline')));
const app = createApp({ fetch: offline, now: () => new Date('2026-10-25T08:00:00Z') });
const alerts = `/v1/alerts/${INSTALL_ID}`;
const del = (e: Env, ip?: string) =>
  app.request(
    alerts,
    { method: 'DELETE', headers: ip === undefined ? {} : { 'CF-Connecting-IP': ip } },
    e,
  );
const throwingDb = new Proxy(db, {
  get() {
    throw new Error('D1 must not be called');
  },
});

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

test('the 61st /v1/alerts request in a minute from one IP is 429 with Retry-After: 60 and no-store', async () => {
  const e: Env = { DB: db, RL_ALERTS: fakeLimiter(60) };
  for (let i = 0; i < 60; i++) expect((await del(e, '203.0.113.7')).status).toBe(401);
  const res = await del(e, '203.0.113.7');
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: 'rate_limited' });
  expect(res.headers.get('retry-after')).toBe('60');
  expect(res.headers.get('cache-control')).toBe('no-store');
});

test('a request under the limit passes', async () => {
  const e: Env = { DB: db, RL_ALERTS: fakeLimiter(60) };
  expect((await del(e, '203.0.113.7')).status).toBe(401);
});

test('another IP has its own bucket; requests without CF-Connecting-IP share the unknown bucket', async () => {
  const limiter = fakeLimiter(1);
  const e: Env = { DB: db, RL_ALERTS: limiter };
  expect((await del(e, '203.0.113.7')).status).toBe(401);
  expect((await del(e, '203.0.113.7')).status).toBe(429);
  expect((await del(e, '198.51.100.2')).status).toBe(401);
  expect((await del(e)).status).toBe(401);
  expect((await del(e)).status).toBe(429);
  expect([...limiter.counts.keys()].sort()).toEqual(['198.51.100.2', '203.0.113.7', 'unknown']);
});

test('the alerts and read limits are separate', async () => {
  const e: Env = { DB: db, RL_ALERTS: fakeLimiter(60), RL_READ: fakeLimiter(0) };
  expect((await app.request('/v1/health', {}, e)).status).toBe(429);
  expect((await del(e, '203.0.113.7')).status).toBe(401);
});

test('every read route is limited', async () => {
  const e: Env = { DB: db, RL_READ: fakeLimiter(0), RL_ALERTS: fakeLimiter(60) };
  for (const path of [
    '/v1/session',
    '/v1/aqi/cpcb/103',
    '/v1/feeds/latest',
    '/v1/config',
    '/v1/health',
  ]) {
    expect((await app.request(path, {}, e)).status, path).toBe(429);
  }
});

test('a PUT over the limit is refused before its body is read', async () => {
  const e: Env = { DB: throwingDb, RL_ALERTS: fakeLimiter(0) };
  const res = await app.request(
    alerts,
    { method: 'PUT', body: 'x'.repeat(20 * 1024), headers: { 'content-type': 'application/json' } },
    e,
  );
  expect(res.status).toBe(429);
});

test('a limited request makes no D1 call', async () => {
  const e: Env = { DB: throwingDb, RL_READ: fakeLimiter(0), RL_ALERTS: fakeLimiter(0) };
  expect((await app.request('/v1/health', {}, e)).status).toBe(429);
  expect((await app.request('/v1/feeds/latest', {}, e)).status).toBe(429);
  expect((await del(e, '203.0.113.7')).status).toBe(429);
});

test('a 429 writes rate_limited and request metrics with the route label only', async () => {
  const m = metricsSpy();
  const e: Env = { DB: db, RL_ALERTS: fakeLimiter(0), METRICS: m.binding };
  expect((await del(e, '203.0.113.7')).status).toBe(429);
  const names = m.points.map((p) => p.indexes?.[0]);
  expect(names.sort()).toEqual(['rate_limited', 'request']);
  expect(m.points.find((p) => p.indexes?.[0] === 'rate_limited')?.blobs).toEqual([
    'alerts',
    '',
    '',
    '',
  ]);
  expect(m.points.find((p) => p.indexes?.[0] === 'request')?.blobs).toEqual([
    'alerts',
    '429',
    '',
    '',
  ]);
  for (const p of m.points) {
    const text = JSON.stringify(p);
    expect(text).not.toContain(INSTALL_ID);
    expect(text).not.toContain('/');
    expect(text).not.toContain('203.0.113.7');
  }
});

test('a request is counted with its status and a duration, including a route that throws', async () => {
  const m = metricsSpy();
  const ok = await app.request('/v1/health', {}, { DB: db, METRICS: m.binding });
  expect(ok.status).toBe(503);
  // A D1 failure inside /aqi reaches onError: counted as 500.
  const failed = await app.request('/v1/aqi/cpcb/103', {}, { DB: throwingDb, METRICS: m.binding });
  expect(failed.status).toBe(500);
  const requests = m.points.filter((p) => p.indexes?.[0] === 'request');
  expect(requests.map((p) => p.blobs?.slice(0, 2))).toEqual([
    ['health', '503'],
    ['aqi', '500'],
  ]);
  for (const p of requests) {
    expect(p.doubles?.[0]).toBe(1);
    expect(typeof p.doubles?.[1]).toBe('number');
    expect(p.doubles?.[1]).toBeGreaterThanOrEqual(0);
  }
});

test('a throwing METRICS binding does not fail the request', async () => {
  const throwing: AnalyticsEngineDataset = {
    writeDataPoint: () => {
      throw new Error('quota');
    },
  };
  const res = await app.request('/v1/health', {}, { DB: db, METRICS: throwing });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ d1: 'ok' });
});

test('a failing limiter lets the request through and logs it', async () => {
  const lines: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    lines.push(String(line));
  });
  const broken: RateLimit = { limit: () => Promise.reject(new Error('binding down')) };
  const res = await app.request('/v1/health', {}, { DB: db, RL_READ: broken });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ d1: 'ok' });
  expect(lines).toContain(JSON.stringify({ event: 'rate_limit_error' }));
});

// The IP address is used only by the limiter, in memory, while the request is handled.
// Cloudflare's per-request invocation logs would store it for days, so they are off;
// our own JSON log lines stay on and never carry it (privacy policy; Play data safety).
test('wrangler.toml keeps our log lines but turns off invocation logs', () => {
  const observability = wranglerToml.split(/^\[/m).find((s) => s.startsWith('observability]'));
  const logs = wranglerToml.split(/^\[/m).find((s) => s.startsWith('observability.logs]'));
  expect(observability ?? '').toMatch(/^enabled = true$/m);
  expect(logs ?? '').toMatch(/^invocation_logs = false$/m);
});
