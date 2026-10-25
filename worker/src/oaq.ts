// The five OAQ station feeds: fetched with the worker's signed session,
// cached in D1, and turned into per-station AQI for widgets and alerts.
// Every rule (AQI, staleness, usable values) comes from @airtruth/aqi.
import {
  ageMinutes,
  computeAqi,
  concentrationsOf,
  isStale,
  parseFeed,
  ProviderId,
  type Band,
  type Pollutant,
  type Station,
} from '@airtruth/aqi';
import { z } from 'zod';
import { getMeta, setMeta } from './db';
import type { Env } from './env';
import { clearSession, getSession, SessionUnavailableError, type Session } from './session';
import { log } from './log';
import { metric } from './metrics';

/** The app's fetch order. */
export const PROVIDERS: readonly ProviderId[] = ProviderId.options;

/** Feeds younger than this are served from D1 without refetching. */
export const FEED_TTL_SECONDS = 900;
/** After a round in which every provider failed, no new round for this long. */
export const FEED_RETRY_SECONDS = 60;
/** A feed that has not finished (headers and body) by then is a failure. */
export const FEED_TIMEOUT_MS = 10_000;

export interface StationSet {
  stations: Station[];
  /** Unix seconds of the last round in which at least one provider succeeded. */
  refreshedAt: number | null;
  /** Providers whose latest attempt failed; their previous stations are still served. */
  failed: ProviderId[];
}

export function feedUrl(session: Session, p: ProviderId): string {
  return `${session.baseUrl}provider=${p}/live/global/all_stations_latest.json?${session.signature}`;
}

const STATE_KEY = 'feeds_state';
const RETRY_AT_KEY = 'feeds_retry_at';
/** The D1 `meta` key of one provider's cached stations. */
export const feedRowKey = (p: ProviderId): string => `feed:${p}`;

const FeedsStateSchema = z.object({
  refreshedAt: z.number().int().nullable(),
  failed: z.array(ProviderId),
});
export type FeedsState = z.infer<typeof FeedsStateSchema>;

type Failure =
  | { reason: 'network' | 'timeout' | 'invalid_body' | 'wrong_provider' | 'empty' }
  | { reason: 'http'; status: number };
type Fetched = { stations: Station[] } | Failure;

const toSeconds = (now: Date): number => Math.floor(now.getTime() / 1000);

/** The last round's state (refreshedAt, failed), validated; null when missing or corrupt. */
export async function readFeedsState(db: D1Database): Promise<FeedsState | null> {
  const raw = await getMeta(db, STATE_KEY);
  if (raw == null) return null;
  try {
    const parsed = FeedsStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** One provider's feed, or why it failed. Never throws; never logs the URL. */
async function fetchFeed(fetchImpl: typeof fetch, url: string, p: ProviderId): Promise<Fetched> {
  // Headers and body share one deadline, as the handshake does.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  // An abort is our deadline, wherever it lands; say so, so OAQ slowness is
  // not misread as a broken feed.
  const timedOut = () => controller.signal.aborted;
  let body: unknown;
  try {
    let res: Response;
    try {
      res = await fetchImpl(url, { signal: controller.signal });
    } catch {
      return { reason: timedOut() ? 'timeout' : 'network' };
    }
    if (!res.ok) {
      // Best effort: a body that refuses to cancel must not fail the round.
      await res.body?.cancel().catch(() => undefined);
      return { reason: 'http', status: res.status };
    }
    try {
      body = await res.json();
    } catch {
      return { reason: timedOut() ? 'timeout' : 'invalid_body' };
    }
  } finally {
    clearTimeout(timer);
  }
  let feed: ReturnType<typeof parseFeed>;
  try {
    feed = parseFeed(body);
  } catch {
    return { reason: 'invalid_body' };
  }
  if (feed.provider !== p) return { reason: 'wrong_provider' };
  if (feed.rejected > 0) log('feed_rejected_stations', { provider: p, rejected: feed.rejected });
  // An empty feed would wipe the provider's last stations; keep them instead.
  if (feed.stations.length === 0) return { reason: 'empty' };
  return { stations: feed.stations };
}

const isRefused = (r: Fetched | undefined): boolean =>
  r !== undefined && 'reason' in r && r.reason === 'http' && r.status === 403;

async function sessionOrNull(
  env: Env,
  fetchImpl: typeof fetch,
  now: Date,
): Promise<Session | null> {
  try {
    return await getSession(env, fetchImpl, now);
  } catch (e) {
    if (e instanceof SessionUnavailableError) return null;
    throw e;
  }
}

/**
 * Refetches the five feeds when the cache is older than 15 minutes and no
 * backoff is running. Each provider that succeeds replaces its row; one that
 * fails keeps its previous row. When every provider fails, or a round never
 * finishes, nothing is replaced and no new round starts for 60 s.
 */
export async function refreshFeeds(
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
  opts: { force?: boolean } = {},
): Promise<void> {
  const db = env.DB;
  const nowSec = toSeconds(now);
  const state = await readFeedsState(db);
  // The cron forces a round (Task 9, D10): a request-triggered refresh just
  // before a tick must not leave alert data a whole TTL old. The retry lease
  // below still applies, so OAQ never sees more than one round per 60 s.
  const fresh = state?.refreshedAt != null && state.refreshedAt > nowSec - FEED_TTL_SECONDS;
  if (fresh && !opts.force) return;
  if (nowSec < Number(await getMeta(db, RETRY_AT_KEY))) return;
  // A lease, taken before any fetch: a round that never finishes (on Workers
  // Free, parsing can exceed the CPU limit and kill the invocation) still
  // holds off the next one for 60 s, instead of every request refetching.
  // A round that succeeds sets refreshedAt, which governs from then on.
  await setMeta(db, RETRY_AT_KEY, String(nowSec + FEED_RETRY_SECONDS));

  const results = new Map<ProviderId, Fetched>();
  const fetchAll = async (session: Session, providers: readonly ProviderId[]) => {
    await Promise.all(
      providers.map(async (p) => {
        results.set(p, await fetchFeed(fetchImpl, feedUrl(session, p), p));
      }),
    );
  };

  const session = await sessionOrNull(env, fetchImpl, now);
  if (session) {
    await fetchAll(session, PROVIDERS);
    // A signature refused by every feed that answered has been revoked:
    // forget it, take one new session, retry those feeds once.
    const answered = PROVIDERS.filter((p) => {
      const r = results.get(p);
      return (
        r !== undefined && !('reason' in r && (r.reason === 'network' || r.reason === 'timeout'))
      );
    });
    if (answered.length > 0 && answered.every((p) => isRefused(results.get(p)))) {
      await clearSession(db);
      const fresh = await sessionOrNull(env, fetchImpl, now);
      if (fresh) await fetchAll(fresh, answered);
    }
  }

  const failed: ProviderId[] = [];
  let stations = 0;
  for (const p of PROVIDERS) {
    const r = results.get(p);
    if (r === undefined || 'reason' in r) {
      failed.push(p);
      if (r !== undefined) log('feed_failed', { provider: p, ...r });
      metric(env, 'feed_fail', { provider: p, reason: r?.reason ?? 'no_session' });
      continue;
    }
    try {
      await setMeta(db, feedRowKey(p), JSON.stringify(r.stations));
      stations += r.stations.length;
      metric(env, 'feed_ok', { provider: p });
    } catch {
      // A size limit (or any D1 error) shows up as a failing provider, never
      // as stations silently missing behind `failed: []`.
      log('feed_cache_write_failed', { provider: p });
      failed.push(p);
      metric(env, 'feed_fail', { provider: p, reason: 'cache_write' });
    }
  }

  if (failed.length === PROVIDERS.length) {
    const next: FeedsState = { refreshedAt: state?.refreshedAt ?? null, failed };
    await setMeta(db, STATE_KEY, JSON.stringify(next));
    await setMeta(db, RETRY_AT_KEY, String(nowSec + FEED_RETRY_SECONDS));
  } else {
    const next: FeedsState = { refreshedAt: nowSec, failed };
    await setMeta(db, STATE_KEY, JSON.stringify(next));
  }
  log('feeds_refreshed', { stations, failed });
}

/**
 * One provider's cached stations; null when it has never been fetched. Rows
 * are written only by `refreshFeeds` after `parseFeed`, so they are not
 * re-validated (that would cost more CPU than a Free-plan request has).
 */
export async function readStations(db: D1Database, p: ProviderId): Promise<Station[] | null> {
  const raw = await getMeta(db, feedRowKey(p));
  if (raw == null) return null;
  try {
    const rows: unknown = JSON.parse(raw);
    return Array.isArray(rows) ? (rows as Station[]) : null;
  } catch {
    return null;
  }
}

/** Refreshes when due, then returns every cached station and the latest round's failures. */
export async function fetchAllStations(
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<StationSet> {
  await refreshFeeds(env, fetchImpl, now);
  const rows = await Promise.all(PROVIDERS.map((p) => readStations(env.DB, p)));
  const state = await readFeedsState(env.DB);
  return {
    stations: rows.flatMap((r) => r ?? []),
    refreshedAt: state?.refreshedAt ?? null,
    failed: state ? state.failed : [...PROVIDERS],
  };
}

export interface StationAqi {
  provider: ProviderId;
  id: string;
  name: string;
  aqi: number | null;
  band: Band | null;
  dominant: Pollutant | null;
  capped: boolean;
  complete: boolean;
  stale: boolean;
  /** Whole minutes since `last_seen`; null when it is more than 10 minutes in the future. */
  ageMinutes: number | null;
  lastSeen: string;
}

/**
 * The widget payload for one station. The number is kept when the reading is
 * stale (Now shows it under a stale banner); `stale` says so, because the
 * 1.1 widgets cannot run @airtruth/aqi to work it out.
 */
export function stationAqi(s: Station, now: Date): StationAqi {
  const r = computeAqi(concentrationsOf(s));
  const age = ageMinutes(s, now);
  return {
    provider: s.provider,
    id: s.id,
    name: s.name,
    aqi: r?.aqi ?? null,
    band: r?.band ?? null,
    dominant: r?.dominant ?? null,
    capped: r?.capped ?? false,
    complete: r?.complete ?? false,
    stale: isStale(s, now),
    // ageMinutes is Infinity for a reading from the future, which JSON would
    // silently turn into null anyway; say it explicitly.
    ageMinutes: age == null || !Number.isFinite(age) ? null : Math.floor(age),
    lastSeen: s.last_seen,
  };
}
