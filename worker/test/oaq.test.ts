import { computeAqi, concentrationsOf, type Station } from '@airtruth/aqi';
import { env } from 'cloudflare:workers';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getMeta, setMeta } from '../src/db';
import type { Env } from '../src/env';
import {
  FEED_TIMEOUT_MS,
  feedUrl,
  fetchAllStations,
  PROVIDERS,
  readStations,
  refreshFeeds,
  stationAqi,
} from '../src/oaq';
import {
  allOk,
  dataCalls,
  FEED_EXP,
  FEED_EXP2,
  handshake,
  handshakeCalls,
  inOrder,
  NOW_IST,
  NOW_SEC,
  oaqServer,
  ok,
  respond,
  signature,
  station103,
  stationOf,
  metricsSpy,
} from './fixtures';

const now = new Date(NOW_IST);
const seen = (last_seen: string): Station => ({ ...station103, last_seen });

describe('stationAqi', () => {
  test('station 103 is AQI 141, Moderate, dominant PM10, 30 minutes old', () => {
    expect(stationAqi(station103, now)).toEqual({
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
  });

  test('every pollutant null gives no reading, not Good', () => {
    const empty: Station = {
      ...station103,
      pm25: null,
      pm10: null,
      no2: null,
      so2: null,
      co: null,
      o3: null,
      nh3: null,
    };
    expect(stationAqi(empty, now)).toMatchObject({
      aqi: null,
      band: null,
      dominant: null,
      capped: false,
      complete: false,
    });
  });

  test('PM2.5 900 is capped at 500', () => {
    expect(stationAqi({ ...station103, pm25: 900 }, now)).toMatchObject({
      aqi: 500,
      band: 'severe',
      capped: true,
    });
  });

  test('a 3-hour-old reading keeps its number and is stale', () => {
    expect(stationAqi(seen('2026-10-24T14:30:00+05:30'), now)).toMatchObject({
      aqi: 141,
      stale: true,
      ageMinutes: 180,
    });
  });

  test('last_seen 20 minutes ahead is stale with no age; 5 minutes ahead is fresh at age 0', () => {
    expect(stationAqi(seen('2026-10-24T17:50:00+05:30'), now)).toMatchObject({
      aqi: 141,
      stale: true,
      ageMinutes: null,
    });
    expect(stationAqi(seen('2026-10-24T17:35:00+05:30'), now)).toMatchObject({
      stale: false,
      ageMinutes: 0,
    });
  });

  test('ageMinutes is whole minutes', () => {
    expect(stationAqi(seen('2026-10-24T16:59:01+05:30'), now).ageMinutes).toBe(30);
  });

  test('AQI, band and dominant are exactly computeAqi of the usable values', () => {
    const reading = fc.option(fc.double({ min: -10, max: 3000, noNaN: true }), { nil: null });
    fc.assert(
      fc.property(
        fc.record({
          pm25: reading,
          pm10: reading,
          no2: reading,
          so2: reading,
          co: reading,
          o3: reading,
          nh3: reading,
        }),
        (pollutants) => {
          const s: Station = { ...station103, ...pollutants };
          const expected = computeAqi(concentrationsOf(s));
          const got = stationAqi(s, now);
          expect(got.aqi).toBe(expected?.aqi ?? null);
          expect(got.band).toBe(expected?.band ?? null);
          expect(got.dominant).toBe(expected?.dominant ?? null);
        },
      ),
    );
  });
});

describe('the feed cache', () => {
  const e: Env = { DB: env.DB };
  const at = (offsetSeconds: number) => new Date((NOW_SEC + offsetSeconds) * 1000);
  const session = {
    baseUrl: 'https://oaq.notf.in/v1/',
    signature: signature(FEED_EXP),
    expiresAt: FEED_EXP,
  };
  const ids = (stations: Station[]) => stations.map((s) => `${s.provider}/${s.id}`);

  let logs: string[];
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM meta').run();
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
      logs.push(String(line));
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const logged = (event: string) =>
    logs.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === event);

  test('fetches the five feeds with the signature appended', async () => {
    const f = oaqServer(allOk());
    const set = await fetchAllStations(e, f, at(0));
    expect(dataCalls(f).sort()).toEqual(PROVIDERS.map((p) => feedUrl(session, p)).sort());
    expect(handshakeCalls(f)).toBe(1);
    expect(set.stations).toHaveLength(5);
    expect(set.failed).toEqual([]);
    expect(set.refreshedAt).toBe(NOW_SEC);
  });

  test('a provider answering 500 is skipped and the other four are served', async () => {
    const f = oaqServer({ ...allOk(), airview: respond('down', 500) });
    const set = await fetchAllStations(e, f, at(0));
    expect(set.failed).toEqual(['airview']);
    expect(ids(set.stations)).not.toContain('airview/10091');
    expect(set.stations).toHaveLength(4);
    expect(logged('feed_failed')).toEqual([
      { event: 'feed_failed', provider: 'airview', reason: 'http', status: 500 },
    ]);
  });

  test('a refresh round writes feed_ok for each provider that succeeded and feed_fail with its reason', async () => {
    const m = metricsSpy();
    const f = oaqServer({ ...allOk(), airview: respond('down', 500) });
    await refreshFeeds({ ...e, METRICS: m.binding }, f, at(0));
    const byName = (n: string) => m.points.filter((p) => p.indexes?.[0] === n);
    expect(
      byName('feed_ok')
        .map((p) => p.blobs?.[2])
        .sort(),
    ).toEqual(PROVIDERS.filter((p) => p !== 'airview').sort());
    expect(byName('feed_fail')).toEqual([
      { indexes: ['feed_fail'], blobs: ['', '', 'airview', 'http'], doubles: [1, 0] },
    ]);
  });

  test('a second call within 15 minutes does not refetch; at 15 minutes it does', async () => {
    const f = oaqServer(allOk());
    await fetchAllStations(e, f, at(0));
    expect(dataCalls(f)).toHaveLength(5);
    await fetchAllStations(e, f, at(899));
    expect(dataCalls(f)).toHaveLength(5);
    await fetchAllStations(e, f, at(900));
    expect(dataCalls(f)).toHaveLength(10);
  });

  const throwing = () => Promise.reject(new TypeError('connect failed'));
  test.each([
    ['500', respond('down', 500)],
    ['200 html', respond('<html>maintenance</html>')],
    ['200 {}', respond({})],
    ['wrong provider', ok('airview', [stationOf('airview', '1')])],
    ['empty stations', ok('cpcb', [])],
    ['fetch throwing', throwing],
  ])('a broken CPCB feed (%s) keeps its previous stations', async (_name, broken) => {
    const routes = allOk();
    const f = oaqServer(routes);
    await fetchAllStations(e, f, at(0));
    routes.cpcb = broken;
    routes.airview = ok('airview', [stationOf('airview', 'round-2')]);
    const set = await fetchAllStations(e, f, at(900));
    expect(set.failed).toEqual(['cpcb']);
    expect(ids(set.stations)).toContain('cpcb/103');
    expect(ids(set.stations)).toContain('airview/round-2');
    expect(ids(set.stations)).not.toContain('airview/10091');
  });

  test('rejected stations are logged and the rest kept', async () => {
    const f = oaqServer({ ...allOk(), cpcb: ok('cpcb', [station103, { id: 7 }]) });
    const set = await fetchAllStations(e, f, at(0));
    expect(logged('feed_rejected_stations')).toEqual([
      { event: 'feed_rejected_stations', provider: 'cpcb', rejected: 1 },
    ]);
    expect(ids(set.stations)).toContain('cpcb/103');
    expect(set.failed).toEqual([]);
  });

  test('every provider failing backs off 60 s and serves the last stations', async () => {
    const routes = allOk();
    const f = oaqServer(routes);
    await fetchAllStations(e, f, at(0));
    for (const p of PROVIDERS) routes[p] = respond('down', 500);
    const down = await fetchAllStations(e, f, at(900));
    expect(ids(down.stations)).toContain('cpcb/103');
    expect(down.failed).toEqual([...PROVIDERS]);
    expect(down.refreshedAt).toBe(NOW_SEC);
    expect(dataCalls(f)).toHaveLength(10);
    const backedOff = await fetchAllStations(e, f, at(959));
    expect(dataCalls(f)).toHaveLength(10);
    expect(backedOff.failed).toEqual([...PROVIDERS]);
    await fetchAllStations(e, f, at(960));
    expect(dataCalls(f)).toHaveLength(15);
  });

  test('a failed cache write fails that provider and keeps its old row', async () => {
    const f = oaqServer(allOk());
    await fetchAllStations(e, f, at(0));
    // A D1 whose upsert throws for the feed:cpcb key, as an over-size value would.
    const db = new Proxy(env.DB, {
      get(target, prop) {
        if (prop !== 'prepare') {
          const value: unknown = Reflect.get(target, prop);
          return typeof value === 'function' ? value.bind(target) : value;
        }
        return (sql: string) => {
          const stmt = target.prepare(sql);
          if (!sql.startsWith('INSERT')) return stmt;
          return {
            bind: (...args: unknown[]) => {
              if (args[0] === 'feed:cpcb') throw new Error('statement too long');
              return stmt.bind(...args);
            },
          };
        };
      },
    });
    const set = await fetchAllStations({ DB: db }, f, at(900));
    expect(set.failed).toEqual(['cpcb']);
    expect(ids(set.stations)).toContain('cpcb/103');
    expect(logged('feed_cache_write_failed')).toEqual([
      { event: 'feed_cache_write_failed', provider: 'cpcb' },
    ]);
  });

  test('corrupt feeds_state and feeds_retry_at never block a refresh', async () => {
    await setMeta(env.DB, 'feeds_state', '{oops');
    await setMeta(env.DB, 'feeds_retry_at', 'abc');
    const f = oaqServer(allOk());
    const set = await fetchAllStations(e, f, at(0));
    expect(dataCalls(f)).toHaveLength(5);
    expect(set.failed).toEqual([]);
  });

  test('no session and no cache gives an empty set, not an error', async () => {
    const f = oaqServer(allOk(), respond('upstream down', 503));
    const set = await fetchAllStations(e, f, at(0));
    expect(set).toEqual({ stations: [], refreshedAt: null, failed: [...PROVIDERS] });
    expect(handshakeCalls(f)).toBe(1);
    expect(dataCalls(f)).toHaveLength(0);
    const rows = await env.DB.prepare("SELECT key FROM meta WHERE key LIKE 'feed:%'").all();
    expect(rows.results).toEqual([]);
  });

  test('a revoked signature re-handshakes once and retries once', async () => {
    const f = oaqServer(
      allOk(),
      inOrder(handshake(FEED_EXP), handshake(FEED_EXP2)),
      (s) => s === signature(FEED_EXP2),
    );
    const set = await fetchAllStations(e, f, at(0));
    expect(handshakeCalls(f)).toBe(2);
    expect(dataCalls(f)).toHaveLength(10);
    expect(set.failed).toEqual([]);
    expect(set.stations).toHaveLength(5);
    expect(await getMeta(env.DB, 'session')).toContain(String(FEED_EXP2));
  });

  test('five network failures do not clear the session', async () => {
    const f = oaqServer({
      cpcb: throwing,
      airview: throwing,
      oaq: throwing,
      airnet: throwing,
      aurassure: throwing,
    });
    await fetchAllStations(e, f, at(0));
    expect(handshakeCalls(f)).toBe(1);
    expect(await getMeta(env.DB, 'session')).toContain(String(FEED_EXP));
  });

  test('one 403 among four good feeds does not clear the session', async () => {
    const f = oaqServer({ ...allOk(), cpcb: respond('<Error/>', 403) });
    const set = await fetchAllStations(e, f, at(0));
    expect(set.failed).toEqual(['cpcb']);
    expect(handshakeCalls(f)).toBe(1);
    expect(dataCalls(f)).toHaveLength(5);
    expect(await getMeta(env.DB, 'session')).toContain(String(FEED_EXP));
  });

  test('a second refusal does not loop', async () => {
    const f = oaqServer(allOk(), inOrder(handshake(FEED_EXP), handshake(FEED_EXP2)), () => false);
    const set = await fetchAllStations(e, f, at(0));
    expect(handshakeCalls(f)).toBe(2);
    expect(dataCalls(f)).toHaveLength(10);
    expect(set.failed).toEqual([...PROVIDERS]);
  });

  test('force refreshes inside the TTL but not inside the retry lease', async () => {
    const f = oaqServer(allOk());
    await refreshFeeds(e, f, at(0));
    expect(dataCalls(f)).toHaveLength(5);
    await refreshFeeds(e, f, at(300));
    expect(dataCalls(f)).toHaveLength(5);
    await refreshFeeds(e, f, at(300), { force: true });
    expect(dataCalls(f)).toHaveLength(10);
    // That forced round took a new 60 s lease, which force still honours.
    await refreshFeeds(e, f, at(330), { force: true });
    expect(dataCalls(f)).toHaveLength(10);
  });

  test('a stalled feed is aborted after FEED_TIMEOUT_MS', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // Never answers; rejects only when its signal aborts, as fetch does.
    const stalled = (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    const f = oaqServer({ ...allOk(), cpcb: stalled });
    const pending = fetchAllStations(e, f, at(0));
    await vi.waitFor(() => {
      expect(f).toHaveBeenCalledTimes(6);
    });
    await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS);
    expect((await pending).failed).toEqual(['cpcb']);
  });

  test('a feed that times out is logged as a timeout, in the headers or the body', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const aborted = () => new DOMException('The operation was aborted.', 'AbortError');
    // No headers until the signal aborts.
    const noHeaders = (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(aborted()));
      });
    // Headers at once, then a body that stalls until the signal aborts.
    const noBody = (_input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener('abort', () => controller.error(aborted()));
            },
          }),
        ),
      );
    const f = oaqServer({ ...allOk(), cpcb: noHeaders, airview: noBody });
    const pending = fetchAllStations(e, f, at(0));
    await vi.waitFor(() => {
      expect(f).toHaveBeenCalledTimes(6);
    });
    await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS);
    expect((await pending).failed).toEqual(['cpcb', 'airview']);
    expect(logged('feed_failed')).toEqual([
      { event: 'feed_failed', provider: 'cpcb', reason: 'timeout' },
      { event: 'feed_failed', provider: 'airview', reason: 'timeout' },
    ]);
  });

  test('a failed response whose body cannot be cancelled still fails only that provider', async () => {
    const uncancellable = () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            cancel() {
              throw new Error('cancel failed');
            },
          }),
          { status: 500 },
        ),
      );
    const f = oaqServer({ ...allOk(), cpcb: uncancellable });
    const set = await fetchAllStations(e, f, at(0));
    expect(set.failed).toEqual(['cpcb']);
    expect(set.stations).toHaveLength(4);
  });

  test('a round that never finishes (killed for CPU) still holds off the next one for 60 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const hang = () => new Promise<Response>(() => undefined);
    const routes = { cpcb: hang, airview: hang, oaq: hang, airnet: hang, aurassure: hang };
    const f = oaqServer(routes);
    // Abandoned, as a CPU-killed invocation is: it never writes its result.
    void fetchAllStations(e, f, at(0));
    await vi.waitFor(() => {
      expect(f).toHaveBeenCalledTimes(6);
    });
    Object.assign(routes, allOk());
    await fetchAllStations(e, f, at(30));
    expect(dataCalls(f)).toHaveLength(5);
    await fetchAllStations(e, f, at(60));
    expect(dataCalls(f)).toHaveLength(10);
  });

  test('feed rows round-trip, and a corrupt one reads as missing', async () => {
    await fetchAllStations(e, oaqServer(allOk()), at(0));
    expect(await readStations(env.DB, 'cpcb')).toEqual([station103]);
    await setMeta(env.DB, 'feed:cpcb', '{oops');
    expect(await readStations(env.DB, 'cpcb')).toBeNull();
  });

  test('logs carry no URL or signature', async () => {
    const routes = allOk();
    const f = oaqServer(routes);
    await fetchAllStations(e, f, at(0));
    routes.cpcb = respond('down', 500);
    await fetchAllStations(e, f, at(900));
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      expect(line).not.toContain('oaq.notf.in');
      expect(line).not.toContain('Signature=');
      expect(line).not.toContain('Expires=');
    }
  });
});
