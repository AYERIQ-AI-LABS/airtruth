import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { setMeta } from '../src/db';
import { createApp } from '../src/index';
import { CRON_LAST_RUN_KEY } from '../src/scheduler';

const db = env.DB;
const NOW = new Date('2026-10-25T08:00:00Z');
const nowSec = NOW.getTime() / 1000;
const app = createApp({ now: () => NOW });
const health = (DB: D1Database = db) => app.request('/v1/health', {}, { DB });

const feedsAt = (sec: number) =>
  setMeta(db, 'feeds_state', JSON.stringify({ refreshedAt: sec, failed: [] }));
const cronAt = (sec: number) => setMeta(db, CRON_LAST_RUN_KEY, String(sec));

beforeEach(async () => {
  await db.prepare('DELETE FROM meta').run();
});

test('GET /v1/health is 200 with both ages when feeds and cron are fresh', async () => {
  await feedsAt(nowSec - 300);
  await cronAt(nowSec - 600);
  const res = await health();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    ok: true,
    d1: 'ok',
    lastFeedAgeSec: 300,
    lastCronAgeSec: 600,
  });
});

test('health is 200 at exactly 1800 s and 503 one second later', async () => {
  await feedsAt(nowSec - 1800);
  await cronAt(nowSec - 1800);
  expect((await health()).status).toBe(200);
  await cronAt(nowSec - 1801);
  expect((await health()).status).toBe(503);
});

test('health is 503 when the last cron is 31 minutes old', async () => {
  await feedsAt(nowSec - 60);
  await cronAt(nowSec - 31 * 60);
  const res = await health();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({
    ok: false,
    d1: 'ok',
    lastFeedAgeSec: 60,
    lastCronAgeSec: 1860,
  });
});

test('health is 503 when the feeds are 31 minutes old', async () => {
  await feedsAt(nowSec - 31 * 60);
  await cronAt(nowSec - 60);
  const res = await health();
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ ok: false, lastFeedAgeSec: 1860 });
});

test('health is 503 when the cron has never run', async () => {
  await feedsAt(nowSec - 60);
  const res = await health();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({
    ok: false,
    d1: 'ok',
    lastFeedAgeSec: 60,
    lastCronAgeSec: null,
  });
});

test('health is 503 when the feeds were never fetched', async () => {
  await cronAt(nowSec - 60);
  await setMeta(db, 'feeds_state', JSON.stringify({ refreshedAt: null, failed: [] }));
  const res = await health();
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ ok: false, lastFeedAgeSec: null });
});

test('health is 503 with d1: error when D1 throws', async () => {
  const broken = new Proxy(db, {
    get() {
      throw new Error('D1 unavailable');
    },
  });
  const res = await health(broken);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({
    ok: false,
    d1: 'error',
    lastFeedAgeSec: null,
    lastCronAgeSec: null,
  });
});

test('health is no-store', async () => {
  await feedsAt(nowSec);
  await cronAt(nowSec);
  expect((await health()).headers.get('cache-control')).toBe('no-store');
});
