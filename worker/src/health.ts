// The health check (R2), polled by the uptime monitor (Task 24).
import { getMeta } from './db';
import { readFeedsState } from './oaq';
import { CRON_LAST_RUN_KEY } from './scheduler';

/** Two missed cron ticks, or feeds that old, mean something is wrong. */
export const HEALTH_MAX_AGE_SECONDS = 1800;

export interface HealthBody {
  ok: boolean;
  d1: 'ok' | 'error';
  lastFeedAgeSec: number | null;
  lastCronAgeSec: number | null;
}

/**
 * 200 when D1 answers and both the last feed round and the last cron run are
 * at most 30 minutes old; otherwise 503. "Never" counts as unhealthy, so a
 * fresh deploy reads 503 until its first tick.
 */
export async function healthReport(
  db: D1Database,
  now: Date,
): Promise<{ status: 200 | 503; body: HealthBody }> {
  let refreshedAt: number | null;
  let cronRaw: string | null;
  try {
    refreshedAt = (await readFeedsState(db))?.refreshedAt ?? null;
    cronRaw = await getMeta(db, CRON_LAST_RUN_KEY);
  } catch {
    return {
      status: 503,
      body: { ok: false, d1: 'error', lastFeedAgeSec: null, lastCronAgeSec: null },
    };
  }
  const nowSec = Math.floor(now.getTime() / 1000);
  const cronAt = cronRaw === null ? NaN : Number(cronRaw);
  const lastFeedAgeSec = refreshedAt === null ? null : nowSec - refreshedAt;
  const lastCronAgeSec = Number.isFinite(cronAt) ? nowSec - cronAt : null;
  const fresh = (age: number | null) => age !== null && age <= HEALTH_MAX_AGE_SECONDS;
  const ok = fresh(lastFeedAgeSec) && fresh(lastCronAgeSec);
  return { status: ok ? 200 : 503, body: { ok, d1: 'ok', lastFeedAgeSec, lastCronAgeSec } };
}
