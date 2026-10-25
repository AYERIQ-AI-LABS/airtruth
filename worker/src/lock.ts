// The cron lock (A5): one run at a time, even when a tick is delivered twice.
// `meta.cron_lock` holds "<expiry unix seconds> <owner uuid>"; SQLite's
// CAST(value AS INTEGER) reads the leading expiry.
import { log } from './log';

export const CRON_LOCK_KEY = 'cron_lock';
/** Under the 15-minute period, so a crashed run's lock is gone by the next tick. */
export const CRON_LOCK_TTL_SECONDS = 840;

/**
 * Runs `fn` while holding the lock, or skips it when another run holds a live
 * one. Taking it is one statement, so two runs cannot both win; releasing
 * deletes only this run's own value, so a run whose lock was taken over never
 * frees the new owner's.
 */
export async function withCronLock(
  db: D1Database,
  now: Date,
  fn: () => Promise<void>,
  ttlSeconds: number = CRON_LOCK_TTL_SECONDS,
): Promise<'ran' | 'skipped'> {
  const nowSec = Math.floor(now.getTime() / 1000);
  const own = `${nowSec + ttlSeconds} ${crypto.randomUUID()}`;
  const taken = await db
    .prepare(
      `INSERT INTO meta (key, value) VALUES (?, ?)
ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE CAST(meta.value AS INTEGER) <= ?`,
    )
    .bind(CRON_LOCK_KEY, own, nowSec)
    .run();
  if (taken.meta.changes !== 1) {
    log('cron_skipped');
    return 'skipped';
  }
  try {
    await fn();
  } finally {
    await db.prepare('DELETE FROM meta WHERE key = ? AND value = ?').bind(CRON_LOCK_KEY, own).run();
  }
  return 'ran';
}
