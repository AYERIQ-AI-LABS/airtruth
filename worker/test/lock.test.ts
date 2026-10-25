import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getMeta, setMeta } from '../src/db';
import { CRON_LOCK_KEY, withCronLock } from '../src/lock';

const db = env.DB;
const now = new Date('2026-10-25T07:30:00+05:30');
const nowSec = Math.floor(now.getTime() / 1000);
const noop = (): Promise<void> => Promise.resolve();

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

test('a second run while the lock is live is skipped and logs cron_skipped', async () => {
  let inner = false;
  let innerResult: string | undefined;
  const outer = await withCronLock(db, now, async () => {
    innerResult = await withCronLock(db, now, async () => {
      inner = true;
    });
  });
  expect(outer).toBe('ran');
  expect(innerResult).toBe('skipped');
  expect(inner).toBe(false);
  expect(logs.filter((l) => JSON.parse(l).event === 'cron_skipped')).toHaveLength(1);
});

test('a lock past its expiry is taken over', async () => {
  await setMeta(db, CRON_LOCK_KEY, `${nowSec - 1} someone-else`);
  let ran = false;
  expect(
    await withCronLock(db, now, async () => {
      ran = true;
    }),
  ).toBe('ran');
  expect(ran).toBe(true);
});

test('a lock expiring exactly now is taken over; one second later is live', async () => {
  await setMeta(db, CRON_LOCK_KEY, `${nowSec} a`);
  expect(await withCronLock(db, now, noop)).toBe('ran');
  await setMeta(db, CRON_LOCK_KEY, `${nowSec + 1} b`);
  expect(await withCronLock(db, now, noop)).toBe('skipped');
});

test('the lock is released after the run, and after a throw', async () => {
  await withCronLock(db, now, async () => {
    expect(await getMeta(db, CRON_LOCK_KEY)).not.toBeNull();
  });
  expect(await getMeta(db, CRON_LOCK_KEY)).toBeNull();
  await expect(
    withCronLock(db, now, async () => {
      throw new Error('boom');
    }),
  ).rejects.toThrow('boom');
  expect(await getMeta(db, CRON_LOCK_KEY)).toBeNull();
  expect(await withCronLock(db, now, noop)).toBe('ran');
});

test('an old owner never deletes a lock taken over from it', async () => {
  await withCronLock(db, now, async () => {
    // Run A outlives its TTL; run B takes the lock and is still running.
    await setMeta(db, CRON_LOCK_KEY, `${nowSec + 841 + 840} run-b`);
  });
  expect(await getMeta(db, CRON_LOCK_KEY)).toBe(`${nowSec + 841 + 840} run-b`);
});

test('the lock holds an expiry ttl seconds ahead', async () => {
  await withCronLock(
    db,
    now,
    async () => {
      const v = await getMeta(db, CRON_LOCK_KEY);
      expect(Number(v?.split(' ')[0])).toBe(nowSec + 600);
    },
    600,
  );
});
