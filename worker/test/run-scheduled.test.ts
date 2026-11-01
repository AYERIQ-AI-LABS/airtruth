import { RegistrationSchema, type ProviderId, type Station } from '@airtruth/aqi';
import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getMeta, upsertRegistration } from '../src/db';
import type { Env } from '../src/env';
import { createScheduled } from '../src/index';
import { EXPO_PUSH_URL } from '../src/push';
import { EXPO_RECEIPTS_URL, ticketStatement } from '../src/receipts';
import { CRON_LAST_RUN_KEY, NO_READING_BODY, runScheduled } from '../src/scheduler';
import {
  allOk,
  expoServer,
  fetchMock,
  oaqServer,
  ok,
  PUSH_TOKEN,
  rawRegistration,
  station103,
  stationOf,
  metricsSpy,
  receiptsServer,
  type ExpoTicket,
} from './fixtures';

const db = env.DB;
const e: Env = { DB: db };
const ist = (hhmm: string, day = '2026-10-25') => new Date(`${day}T${hhmm}:00+05:30`);
const DAY = 86_400_000;

// Station 103 reading Very Poor (PM10 380 gives 337) at 07:15 IST on 25 October.
const vp103 = (lastSeen = '2026-10-25T07:15:00+05:30'): Station => ({
  ...station103,
  last_seen: lastSeen,
  pm10: 380,
});
// A Moderate station in Mumbai, far from 103.
const mumbai: Station = {
  ...stationOf('airview', 'm1'),
  lat: 19.07,
  lon: 72.87,
  pm25: 30,
  pm10: 150,
  last_seen: '2026-10-25T07:15:00+05:30',
};

/** One fetch for both upstreams: Expo by URL, everything else to the OAQ fake. */
function world(
  stations: { cpcb?: Station[]; airview?: Station[] } = {},
  ticketFor?: (m: Record<string, unknown>, i: number) => ExpoTicket,
  expoStatus = 200,
) {
  const routes = allOk();
  const set = (p: ProviderId, s: Station[] | undefined) => {
    if (s) routes[p] = ok(p, s);
  };
  set('cpcb', stations.cpcb ?? [vp103()]);
  set('airview', stations.airview);
  const oaq = oaqServer(routes);
  const expo = expoServer(ticketFor, expoStatus);
  const receipts = receiptsServer();
  const f = fetchMock((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === EXPO_PUSH_URL) return expo(input, init);
    if (url === EXPO_RECEIPTS_URL) return receipts(input, init);
    return oaq(input, init);
  });
  return Object.assign(f, {
    expo,
    receipts,
    routes,
    setStations: (p: ProviderId, s: Station[]) => {
      routes[p] = ok(p, s);
    },
  });
}

const homePoint = {
  kind: 'point',
  key: 'home',
  name: 'Home',
  alerts: true,
  lat: 28.5512005,
  lon: 77.2735737,
};
const schoolStation = {
  kind: 'station',
  key: 'school',
  name: "Riya's school",
  alerts: false,
  provider: 'cpcb',
  stationId: '103',
};
async function register(
  installId: string,
  overrides: Record<string, unknown> = {},
  at: Date = ist('07:00'),
) {
  // A save deletes other installs with the same push token, so every install
  // but ID (whose pushes the tests read by PUSH_TOKEN) gets one of its own.
  const pushToken = installId === ID ? PUSH_TOKEN : `ExponentPushToken[${installId}]`;
  const reg = RegistrationSchema.parse(
    rawRegistration({ places: [homePoint, schoolStation], pushToken, ...overrides }),
  );
  expect(await upsertRegistration(db, installId, `hash-${installId}`, reg, at)).toBe('saved');
}
const rowCount = async () =>
  (await db.prepare('SELECT count(*) AS n FROM registrations').first<{ n: number }>())?.n ?? 0;
const setState = (
  installId: string,
  key: string,
  lastBand: number,
  armed: boolean,
  lastPushAt: string | null = null,
) =>
  db
    .prepare(
      'INSERT INTO place_state (install_id, place_key, last_band, armed, last_push_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(installId, key, lastBand, armed ? 1 : 0, lastPushAt)
    .run();
const stateOf = (installId: string, key: string) =>
  db
    .prepare(
      'SELECT last_band, armed, last_push_at FROM place_state WHERE install_id = ? AND place_key = ?',
    )
    .bind(installId, key)
    .first<{ last_band: number | null; armed: number; last_push_at: string | null }>();
const lastDigest = async (installId: string) =>
  (
    await db
      .prepare('SELECT last_digest_date FROM registrations WHERE install_id = ?')
      .bind(installId)
      .first<{ last_digest_date: string | null }>()
  )?.last_digest_date;
const sentMessages = (w: ReturnType<typeof world>) => w.expo.requests.flatMap((r) => r.body);

const ID = 'install-a000000000';
const OTHER = 'install-b000000000';

/** Runs `during` once, while the scheduler waits on Expo: a PUT landing mid-run. */
function midRun(w: ReturnType<typeof world>, during: () => Promise<void>): typeof fetch {
  let done = false;
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === EXPO_PUSH_URL && !done) {
      done = true;
      await during();
    }
    return w(input, init);
  };
}

let logs: string[];
beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM registrations'),
    db.prepare('DELETE FROM place_state'),
    db.prepare('DELETE FROM meta'),
    db.prepare('DELETE FROM push_tickets'),
  ]);
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('runScheduled', () => {
  test('sends one digest and one threshold push for the fixture, updates last_digest_date and place_state', async () => {
    await register(ID);
    await setState(ID, 'home', 3, true);
    const w = world();
    const now = ist('07:30');
    expect(await runScheduled(e, now, w)).toEqual({
      registrations: 1,
      digests: 1,
      thresholdPushes: 1,
    });
    const msgs = sentMessages(w);
    expect(msgs).toHaveLength(2);
    const digest = msgs.find((m) => (m.data as { type: string }).type === 'digest');
    const threshold = msgs.find((m) => (m.data as { type: string }).type === 'threshold');
    expect(digest).toMatchObject({
      to: PUSH_TOKEN,
      // #69 (owner, 30 October): one title that is right at any digest time.
      title: "Today's air quality",
      channelId: 'alerts',
      priority: 'default',
      ttl: 3600,
    });
    expect(digest?.body).toMatch(
      /^Very Poor at Home: 337\. Consider a close-fitting N95 or N99 outdoors\. Riya's school is Very Poor \(337\)\.$/,
    );
    expect(threshold).toMatchObject({
      title: 'Air quality alert',
      data: { type: 'threshold', placeKey: 'home' },
      priority: 'high',
      ttl: 10800,
    });
    expect(await lastDigest(ID)).toBe('2026-10-25');
    expect(await stateOf(ID, 'home')).toEqual({
      last_band: 4,
      armed: 0,
      last_push_at: now.toISOString(),
    });
    // school has alerts off: no threshold push and no state.
    expect(await stateOf(ID, 'school')).toBeNull();
  });

  // #69 D11: a 23:30 digest whose tick was missed goes out after midnight, dated
  // the day it was due, so the next evening's digest still goes out.
  test('a missed 23:30 digest is sent at 00:15, dated the day before, and the next one still goes', async () => {
    await register(ID, { digestTime: '23:30' });
    const w = world();
    expect(await runScheduled(e, ist('00:15', '2026-10-26'), w)).toMatchObject({ digests: 1 });
    expect(await lastDigest(ID)).toBe('2026-10-25');
    const next = world();
    expect(await runScheduled(e, ist('23:30', '2026-10-26'), next)).toMatchObject({ digests: 1 });
    expect(await lastDigest(ID)).toBe('2026-10-26');
  });

  test('a second run in the same window sends nothing', async () => {
    await register(ID);
    await setState(ID, 'home', 3, true);
    const w = world();
    await runScheduled(e, ist('07:30'), w);
    expect(sentMessages(w)).toHaveLength(2);
    const again = world();
    expect(await runScheduled(e, ist('07:40'), again)).toMatchObject({
      digests: 0,
      thresholdPushes: 0,
    });
    expect(sentMessages(again)).toEqual([]);
  });

  // Before #69 D11 the 15-minute window lost the failed digest; the 60-minute
  // catch-up now retries it at the next tick, still once.
  test('Expo down for one tick: the digest and the threshold push are retried next tick and each sent once', async () => {
    await register(ID);
    await setState(ID, 'home', 3, true);
    const down = world({}, undefined, 503);
    expect(await runScheduled(e, ist('07:30'), down)).toMatchObject({
      digests: 0,
      thresholdPushes: 0,
    });
    expect(sentMessages(down)).toHaveLength(2);
    expect(await lastDigest(ID)).toBeNull();
    expect(await stateOf(ID, 'home')).toEqual({ last_band: 3, armed: 1, last_push_at: null });

    const up = world();
    expect(await runScheduled(e, ist('07:45'), up)).toMatchObject({
      digests: 1,
      thresholdPushes: 1,
    });
    expect(await lastDigest(ID)).toBe('2026-10-25');
    const after = world();
    expect(await runScheduled(e, ist('08:00'), after)).toMatchObject({
      digests: 0,
      thresholdPushes: 0,
    });
    expect(sentMessages(after)).toEqual([]);
  });

  test('a stale place is (no reading) and never pushes; all stale gives the R4 sentence and counts as sent', async () => {
    await register(ID);
    await setState(ID, 'home', 3, true);
    const w = world({ cpcb: [vp103('2026-10-25T05:00:00+05:30')] });
    expect(await runScheduled(e, ist('07:30'), w)).toMatchObject({
      digests: 1,
      thresholdPushes: 0,
    });
    expect(sentMessages(w).map((m) => m.body)).toEqual([NO_READING_BODY]);
    expect(await lastDigest(ID)).toBe('2026-10-25');
    expect(await stateOf(ID, 'home')).toEqual({ last_band: 3, armed: 1, last_push_at: null });
  });

  test('D1 calls stay per page, not per registration', async () => {
    const executions = async (n: number) => {
      await db.batch([
        db.prepare('DELETE FROM registrations'),
        db.prepare('DELETE FROM place_state'),
        db.prepare('DELETE FROM meta'),
      ]);
      for (let i = 0; i < n; i++) await register(`install-${String(i).padStart(3, '0')}0000000000`);
      // Each install must survive the others' saves, or few and many compare 1 with 1.
      expect(await rowCount()).toBe(n);
      let count = 0;
      const real = new WeakMap<object, D1PreparedStatement>();
      const wrap = (stmt: D1PreparedStatement): D1PreparedStatement => {
        const proxy = new Proxy(stmt, {
          get(target, prop) {
            if (prop === 'bind') return (...args: unknown[]) => wrap(target.bind(...args));
            if (prop === 'run' || prop === 'all' || prop === 'first' || prop === 'raw') {
              const fn = Reflect.get(target, prop) as (...a: unknown[]) => unknown;
              return (...a: unknown[]) => {
                count++;
                return fn.apply(target, a);
              };
            }
            const v: unknown = Reflect.get(target, prop);
            return typeof v === 'function' ? v.bind(target) : v;
          },
        });
        real.set(proxy, stmt);
        return proxy;
      };
      const counting = new Proxy(db, {
        get(target, prop) {
          if (prop === 'prepare') return (sql: string) => wrap(target.prepare(sql));
          if (prop === 'batch') {
            return (stmts: D1PreparedStatement[]) => {
              count++;
              return target.batch(stmts.map((s) => real.get(s) ?? s));
            };
          }
          const v: unknown = Reflect.get(target, prop);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
      await runScheduled({ DB: counting }, ist('07:30'), world());
      return count;
    };
    const few = await executions(3);
    const many = await executions(30);
    expect(few).toBeGreaterThan(0);
    expect(many).toBe(few);
  });

  test('DeviceNotRegistered deletes that registration and all its place_state in the page batch, with no orphan re-created', async () => {
    const office = {
      kind: 'point',
      key: 'office',
      name: 'Office',
      alerts: true,
      lat: 19.07,
      lon: 72.87,
    };
    await register(ID, { places: [homePoint, office] });
    await setState(ID, 'home', 3, true);
    const w = world({ airview: [mumbai] }, () => ({
      status: 'error',
      message: 'gone',
      details: { error: 'DeviceNotRegistered' },
    }));
    expect(await runScheduled(e, ist('07:30'), w)).toMatchObject({
      digests: 0,
      thresholdPushes: 0,
    });
    expect(await lastDigest(ID)).toBeUndefined();
    const left = await db.prepare('SELECT count(*) AS n FROM place_state').first<{ n: number }>();
    expect(left?.n).toBe(0);
  });

  test('DeviceNotRegistered for one install leaves the other installs on the page alone', async () => {
    const otherToken = 'ExponentPushToken[yyyyyyyyyyyyyyyyyyyyyy]';
    await register(ID);
    await register(OTHER, { pushToken: otherToken });
    await setState(ID, 'home', 3, true);
    await setState(OTHER, 'home', 3, true);
    const w = world({}, (m, i) =>
      m.to === PUSH_TOKEN
        ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }
        : { status: 'ok', id: `t${i}` },
    );
    expect(await runScheduled(e, ist('07:30'), w)).toMatchObject({
      digests: 1,
      thresholdPushes: 1,
    });
    const ids = (
      await db.prepare('SELECT install_id FROM registrations').all<{ install_id: string }>()
    ).results;
    expect(ids.map((r) => r.install_id)).toEqual([OTHER]);
    expect(await lastDigest(OTHER)).toBe('2026-10-25');
    expect(await stateOf(OTHER, 'home')).toMatchObject({ last_band: 4, armed: 0 });
    expect(await stateOf(ID, 'home')).toBeNull();
  });

  test('a PUT that changes the threshold mid-run is not overwritten by state judged against the old one', async () => {
    await register(ID, { digestEnabled: false });
    await setState(ID, 'home', 3, true);
    const w = midRun(world(), () =>
      register(ID, { digestEnabled: false, thresholdBand: 'severe' }),
    );
    expect(await runScheduled(e, ist('07:30'), w)).toMatchObject({ thresholdPushes: 1 });
    expect(await stateOf(ID, 'home')).toBeNull();
  });

  test('a PUT that removes a place mid-run leaves no state behind for it', async () => {
    await register(ID, { digestEnabled: false });
    await setState(ID, 'home', 3, true);
    const w = midRun(world(), () =>
      register(ID, { digestEnabled: false, places: [schoolStation] }),
    );
    expect(await runScheduled(e, ist('07:30'), w)).toMatchObject({ thresholdPushes: 1 });
    expect(await stateOf(ID, 'home')).toBeNull();
  });

  test('a crossing held back by the 6-hour gap is sent at the first tick after it', async () => {
    await register(ID, { digestEnabled: false });
    // Last push at 01:45: the 07:30 tick is 5 h 45 min later (held back), and
    // the 07:45 tick is 6 h later (sent). The fixture session (FEED_EXP) ends
    // at 11:02 IST, so the scenario stays in the morning.
    await setState(ID, 'home', 2, true, ist('01:45').toISOString());
    const w = world();
    expect(await runScheduled(e, ist('07:30'), w)).toMatchObject({ thresholdPushes: 0 });
    expect(await stateOf(ID, 'home')).toMatchObject({ last_band: 2, armed: 1 });
    expect(await runScheduled(e, ist('07:45'), w)).toMatchObject({ thresholdPushes: 1 });
    expect(await runScheduled(e, ist('08:00'), w)).toMatchObject({ thresholdPushes: 0 });
  });

  test('idle registrations are purged at the end of the run', async () => {
    await register('install-old0000000', {}, new Date(ist('07:30').getTime() - 91 * DAY));
    await register(ID);
    // Both rows exist before the run, so only the idle purge can remove the old one.
    expect(await rowCount()).toBe(2);
    await runScheduled(e, ist('07:30'), world());
    const ids = (
      await db.prepare('SELECT install_id FROM registrations').all<{ install_id: string }>()
    ).results;
    expect(ids.map((r) => r.install_id)).toEqual([ID]);
  });

  test('logs carry no token or place name', async () => {
    await register(ID);
    await setState(ID, 'home', 3, true);
    await runScheduled(e, ist('07:30'), world());
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      for (const secret of [PUSH_TOKEN, 'Home', "Riya's school", 'N95', ID]) {
        expect(line).not.toContain(secret);
      }
    }
    const run = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l.event === 'cron_run');
    expect(run).toMatchObject({ registrations: 1, digests: 1, thresholdPushes: 1, feedsFailed: 0 });
  });
});

describe('run bookkeeping', () => {
  test('runScheduled sets cron_last_run and logs durationMs', async () => {
    await register(ID);
    await runScheduled(e, ist('07:30'), world());
    expect(await getMeta(db, CRON_LAST_RUN_KEY)).toBe(String(ist('07:30').getTime() / 1000));
    const run = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l.event === 'cron_run');
    expect(typeof run?.durationMs).toBe('number');
  });

  test('a run writes cron_run, digest_sent and threshold_sent metrics with counts', async () => {
    await register(ID);
    const m = metricsSpy();
    await runScheduled({ ...e, METRICS: m.binding }, ist('07:30'), world());
    const point = (name: string) => m.points.find((p) => p.indexes?.[0] === name);
    expect(point('cron_run')?.doubles?.[0]).toBe(1);
    expect(point('digest_sent')?.doubles?.[0]).toBe(1);
    expect(point('threshold_sent')?.doubles?.[0]).toBe(1);
  });

  test('a page whose pushes all failed writes push_fail with send_failed', async () => {
    await register(ID);
    const m = metricsSpy();
    await runScheduled({ ...e, METRICS: m.binding }, ist('07:30'), world({}, undefined, 500));
    const fails = m.points.filter((p) => p.indexes?.[0] === 'push_fail');
    expect(fails).toEqual([
      { indexes: ['push_fail'], blobs: ['', '', '', 'send_failed'], doubles: [2, 0] },
    ]);
    expect(m.points.some((p) => p.indexes?.[0] === 'digest_sent')).toBe(false);
  });

  test('an unregistered ticket writes push_fail with DeviceNotRegistered', async () => {
    await register(ID);
    const m = metricsSpy();
    const w = world({}, () => ({
      status: 'error',
      message: 'gone',
      details: { error: 'DeviceNotRegistered' },
    }));
    await runScheduled({ ...e, METRICS: m.binding }, ist('07:30'), w);
    const fails = m.points.filter((p) => p.indexes?.[0] === 'push_fail');
    expect(fails).toEqual([
      { indexes: ['push_fail'], blobs: ['', '', '', 'DeviceNotRegistered'], doubles: [2, 0] },
    ]);
  });
});

describe('push tickets', () => {
  const ticketIds = async () =>
    (
      await db
        .prepare('SELECT ticket_id, install_id, created_at FROM push_tickets ORDER BY ticket_id')
        .all<{ ticket_id: string; install_id: string; created_at: string }>()
    ).results;

  test('runScheduled stores one ticket per accepted push, none for failed or unregistered ones', async () => {
    await register(ID);
    await register(OTHER, { pushToken: 'ExponentPushToken[yyyyyyyyyyyyyyyyyyyyyy]' });
    // ID's digest is accepted and its threshold push fails; OTHER is gone.
    const w = world({}, (m, i) =>
      m.to !== PUSH_TOKEN
        ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }
        : (m.data as { type: string }).type === 'digest'
          ? { status: 'ok', id: `t${i}` }
          : { status: 'error', message: 'x', details: { error: 'MessageRateExceeded' } },
    );
    await runScheduled(e, ist('07:30'), w);
    const rows = await ticketIds();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ install_id: ID, created_at: ist('07:30').toISOString() });
  });
});

describe('the cron export', () => {
  test('scheduled() runs runScheduled under waitUntil, with the injected fetch', async () => {
    await register(ID);
    const w = world();
    const controller = createScheduledController({
      scheduledTime: ist('07:30').getTime(),
      cron: '*/15 * * * *',
    });
    const ctx = createExecutionContext();
    await createScheduled({ fetch: w })(controller, e, ctx);
    await waitOnExecutionContext(ctx);
    // The digest, plus the threshold push: home has alerts on, no prior state,
    // and reads Very Poor, so its first observation is a crossing.
    expect(sentMessages(w)).toHaveLength(2);
    expect(logs.some((l) => l.includes('"event":"cron_run"'))).toBe(true);
  });

  test('scheduled() checks receipts before the run', async () => {
    await register(ID);
    await ticketStatement(db, 'old-ticket', ID, ist('07:00')).run();
    const w = world();
    const controller = createScheduledController({
      scheduledTime: ist('07:30').getTime(),
      cron: '*/15 * * * *',
    });
    const ctx = createExecutionContext();
    await createScheduled({ fetch: w })(controller, e, ctx);
    await waitOnExecutionContext(ctx);
    expect(w.receipts.requests).toEqual([['old-ticket']]);
  });

  test('a throwing checkReceipts does not stop the scheduler', async () => {
    await register(ID);
    await ticketStatement(db, 'old-ticket', ID, ist('07:00')).run();
    // D1 fails only for the receipts check's own read.
    const broken = new Proxy(db, {
      get(target, prop) {
        if (prop === 'prepare') {
          return (sql: string) => {
            if (sql.startsWith('SELECT') && sql.includes('push_tickets'))
              throw new Error('d1 down');
            return target.prepare(sql);
          };
        }
        const v = Reflect.get(target, prop) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const w = world();
    const controller = createScheduledController({
      scheduledTime: ist('07:30').getTime(),
      cron: '*/15 * * * *',
    });
    const ctx = createExecutionContext();
    await createScheduled({ fetch: w })(controller, { DB: broken }, ctx);
    await waitOnExecutionContext(ctx);
    expect(logs.some((l) => l.includes('"event":"receipts_failed"'))).toBe(true);
    expect(sentMessages(w).length).toBeGreaterThan(0);
  });

  test('scheduled() twice with the same scheduledTime sends once', async () => {
    await register(ID);
    const w = world();
    const controller = createScheduledController({
      scheduledTime: ist('07:30').getTime(),
      cron: '*/15 * * * *',
    });
    const scheduled = createScheduled({ fetch: w });
    const a = createExecutionContext();
    const b = createExecutionContext();
    await scheduled(controller, e, a);
    await scheduled(controller, e, b);
    await waitOnExecutionContext(a);
    await waitOnExecutionContext(b);
    expect(sentMessages(w)).toHaveLength(2);
    expect(logs.filter((l) => l.includes('"event":"cron_skipped"'))).toHaveLength(1);
  });
});
