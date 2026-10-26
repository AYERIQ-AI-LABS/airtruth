import { parseProxyFeed, type ProviderId, type Station } from '@airtruth/aqi';
import { env } from 'cloudflare:workers';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deleteMeta, setMeta } from '../src/db';
import type { Env } from '../src/env';
import { FEEDS_CACHE_CONTROL, feedsLatestBody } from '../src/feeds';
import { createApp } from '../src/index';
import { feedRowKey, fetchAllStations, PROVIDERS } from '../src/oaq';
import { allOk, dataCalls, NOW_SEC, oaqServer, stationOf } from './fixtures';

const db = env.DB;
const e: Env = { DB: db };
const at = (offsetSeconds: number) => new Date((NOW_SEC + offsetSeconds) * 1000);

let logs: string[];
beforeEach(async () => {
  await db.prepare('DELETE FROM meta').run();
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /v1/feeds/latest', () => {
  test('GET /v1/feeds/latest returns generatedAt and every cached station, with the A1 cache header and a JSON content type', async () => {
    const f = oaqServer(allOk());
    const res = await createApp({ fetch: f, now: () => at(0) }).request('/v1/feeds/latest', {}, e);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(FEEDS_CACHE_CONTROL);
    expect(res.headers.get('cache-control')).toBe(
      'public, max-age=300, stale-while-revalidate=600',
    );
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const body = (await res.json()) as { generatedAt: string; stations: Station[] };
    expect(body.generatedAt).toBe(at(0).toISOString());
    const set = await fetchAllStations(e, f, at(0));
    expect(body.stations).toEqual(set.stations);
    expect(body.stations).toHaveLength(5);
  });

  test('the body parses with parseProxyFeed, the app proxy parser, and loses no station (Task 11b D16)', async () => {
    const f = oaqServer(allOk());
    const res = await createApp({ fetch: f, now: () => at(0) }).request('/v1/feeds/latest', {}, e);
    const parsed = parseProxyFeed(await res.json());
    expect(parsed.rejected).toBe(0);
    expect(parsed.generatedAt).toBe(at(0).toISOString());
    const set = await fetchAllStations(e, f, at(0));
    expect(parsed.stations.map((s) => [s.provider, s.id])).toEqual(
      set.stations.map((s) => [s.provider, s.id]),
    );
  });

  test('within 15 minutes the feed is served from the cache, without refetching', async () => {
    const f = oaqServer(allOk());
    await createApp({ fetch: f, now: () => at(0) }).request('/v1/feeds/latest', {}, e);
    const before = dataCalls(f).length;
    const res = await createApp({ fetch: f, now: () => at(14 * 60) }).request(
      '/v1/feeds/latest',
      {},
      e,
    );
    expect(res.status).toBe(200);
    expect(dataCalls(f)).toHaveLength(before);
  });

  test('never fetched is 502 no-store', async () => {
    // No session can be had, so no round ever succeeds.
    const f = oaqServer({}, () => Promise.resolve(new Response('down', { status: 503 })));
    const res = await createApp({ fetch: f, now: () => at(0) }).request('/v1/feeds/latest', {}, e);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('feedsLatestBody', () => {
  const row = fc.oneof(
    fc.constant('missing' as const),
    fc.constant([] as Station[]),
    fc.integer({ min: 1, max: 3 }),
  );

  test('for any mix of missing, empty and filled rows the body is valid JSON with the stored stations in provider order', async () => {
    await fc.assert(
      fc.asyncProperty(fc.tuple(row, row, row, row, row), async (rows) => {
        await db.prepare('DELETE FROM meta').run();
        await setMeta(db, 'feeds_state', JSON.stringify({ refreshedAt: NOW_SEC, failed: [] }));
        const expected: Station[] = [];
        for (const [i, p] of PROVIDERS.entries()) {
          const r = rows[i] ?? 'missing';
          if (r === 'missing') continue;
          const stations = Array.isArray(r)
            ? r
            : Array.from({ length: r }, (_, k) => stationOf(p as ProviderId, `${p}-${k}`));
          expected.push(...stations);
          await setMeta(db, feedRowKey(p), JSON.stringify(stations));
        }
        const body = await feedsLatestBody(db);
        expect(body).not.toBeNull();
        const parsed = JSON.parse(body!) as { generatedAt: string; stations: Station[] };
        expect(parsed.generatedAt).toBe(new Date(NOW_SEC * 1000).toISOString());
        expect(parsed.stations).toEqual(expected);
      }),
      { numRuns: 40 },
    );
  });

  test('null when no round has ever succeeded', async () => {
    await setMeta(db, feedRowKey('cpcb'), JSON.stringify([stationOf('cpcb', '1')]));
    expect(await feedsLatestBody(db)).toBeNull();
    await setMeta(db, 'feeds_state', JSON.stringify({ refreshedAt: null, failed: PROVIDERS }));
    expect(await feedsLatestBody(db)).toBeNull();
  });

  test('a corrupt row is skipped and logged', async () => {
    await setMeta(db, 'feeds_state', JSON.stringify({ refreshedAt: NOW_SEC, failed: [] }));
    await setMeta(db, feedRowKey('cpcb'), '{"not":"an array"}');
    await setMeta(db, feedRowKey('airview'), JSON.stringify([stationOf('airview', 'a')]));
    const parsed = JSON.parse((await feedsLatestBody(db))!) as { stations: Station[] };
    expect(parsed.stations).toEqual([stationOf('airview', 'a')]);
    expect(logs).toContain(JSON.stringify({ event: 'feed_row_corrupt', provider: 'cpcb' }));
    await deleteMeta(db, feedRowKey('cpcb'));
  });
});
