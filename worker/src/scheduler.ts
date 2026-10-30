// The 15-minute cron: daily digests once per local day, threshold pushes
// with hysteresis, and what to say when there is no fresh reading (R4).
import {
  bandIndex,
  getAdvice,
  nearestStation,
  type Band,
  type Place,
  type Station,
} from '@airtruth/aqi';
import { idTag } from './auth';
import {
  deleteIdleRegistrations,
  digestSentStatement,
  getPlaceStates,
  listRegistrations,
  placeStateStatement,
  registrationDeleteStatements,
  setMeta,
  type PlaceState,
  type StoredRegistration,
} from './db';
import type { Env } from './env';
import { fetchAllStations, refreshFeeds, stationAqi, type StationAqi } from './oaq';
import { sendPush, type OutgoingPush } from './push';
import { log } from './log';
import { metric } from './metrics';
import { ticketStatement } from './receipts';

/** Push copy for each band. The app's own labels live in its i18n file. */
export const BAND_NAMES: Readonly<Record<Band, string>> = Object.freeze({
  good: 'Good',
  satisfactory: 'Satisfactory',
  moderate: 'Moderate',
  poor: 'Poor',
  very_poor: 'Very Poor',
  severe: 'Severe',
});

/** R4: what the digest says when no saved place has a fresh reading. */
export const NO_READING_BODY =
  'No fresh air quality reading is available right now. Open AirTruth to retry.';

/** A push has no stale banner, so only a fresh reading with a usable AQI counts. */
const fresh = (a: StationAqi): StationAqi | null => (a.stale || a.aqi === null ? null : a);

/**
 * The reading a place gets now: its own station for a station place, the
 * nearest fresh monitor within 25 km for a point. Points are memoised per
 * run by their rounded coordinates, since many users share a city.
 */
export function resolvePlace(
  place: Place,
  stations: readonly Station[],
  now: Date,
  nearestCache?: Map<string, StationAqi | null>,
): StationAqi | null {
  if (place.kind === 'station') {
    const s = stations.find((x) => x.provider === place.provider && x.id === place.stationId);
    return s ? fresh(stationAqi(s, now)) : null;
  }
  const key = `${place.lat},${place.lon}`;
  const cached = nearestCache?.get(key);
  if (cached !== undefined) return cached;
  const nearest = nearestStation(stations, { lat: place.lat, lon: place.lon }, now);
  const result = nearest ? fresh(stationAqi(nearest.station, now)) : null;
  nearestCache?.set(key, result);
  return result;
}

/**
 * The first sentence of the sourced general mask advice, for Poor and worse
 * (lower bands say "Not needed."). Never paraphrased: advice is data.
 */
export function maskHint(band: Band): string | null {
  if (bandIndex(band) < bandIndex('poor')) return null;
  const mask = getAdvice(band, 'general').mask;
  return mask.split(/(?<=\.)\s/)[0] ?? null;
}

type Reading = StationAqi & { aqi: number; band: Band };
const hasReading = (a: StationAqi | null): a is Reading => a !== null && a.aqi !== null;

/** "412", "500+", "141, partial": honest numbers (`.claude/rules/app.md`). */
const valueText = (a: Reading): string =>
  `${a.capped ? '500+' : String(a.aqi)}${a.complete ? '' : ', partial'}`;

/**
 * The daily digest: the worst place first with the mask hint, then the
 * others by AQI, then places with no fresh reading. With no fresh reading
 * anywhere, the R4 sentence instead.
 */
export function digestBody(
  places: readonly { key: string; name: string; aqi: StationAqi | null }[],
): {
  body: string;
  placeKey: string;
} {
  const read = places
    .flatMap((p) => (hasReading(p.aqi) ? [{ ...p, aqi: p.aqi }] : []))
    .sort((a, b) => b.aqi.aqi - a.aqi.aqi); // stable: ties keep registration order
  const [worst, ...rest] = read;
  if (!worst) return { body: NO_READING_BODY, placeKey: places[0]?.key ?? '' };
  const hint = maskHint(worst.aqi.band);
  const parts = [`${BAND_NAMES[worst.aqi.band]} at ${worst.name}: ${valueText(worst.aqi)}.`];
  if (hint) parts.push(hint);
  for (const p of rest) parts.push(`${p.name} is ${BAND_NAMES[p.aqi.band]} (${valueText(p.aqi)}).`);
  for (const p of places) if (!hasReading(p.aqi)) parts.push(`${p.name} (no reading).`);
  return { body: parts.join(' '), placeKey: worst.key };
}

/** The threshold push: the place, its new band and number, and the mask hint. */
export function thresholdBody(name: string, aqi: StationAqi): string {
  if (!hasReading(aqi)) return '';
  const hint = maskHint(aqi.band);
  const line = `${name} is now ${BAND_NAMES[aqi.band]} (${valueText(aqi)}).`;
  return hint ? `${line} ${hint}` : line;
}

/**
 * A digest is due during this many minutes from its local time, so a missed or
 * failed tick is caught up by the next ones (#69 D11, owner 30 October).
 */
export const DIGEST_WINDOW_MINUTES = 60;
/** At least this long between two threshold pushes for one place. */
export const PUSH_GAP_MS = 6 * 3600_000;

const clockFormats = new Map<string, Intl.DateTimeFormat>();

/** The local calendar date (YYYY-MM-DD) and minutes since local midnight in `tz`. */
export function localClock(tz: string, now: Date): { date: string; minutes: number } {
  let format = clockFormats.get(tz);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    clockFormats.set(tz, format);
  }
  const parts = format.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

const toMinutes = (hhmm: string): number =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * The local date of the digest that is due now, or null. A digest is due
 * during the window from its local time unless that day's digest was already
 * sent. The date is the day it was scheduled, not the day of the tick, so a
 * 23:30 digest caught up at 00:15 is dated the day before: it is not sent
 * twice, and the next evening's digest still goes out.
 */
export function digestDueDate(
  reg: Pick<StoredRegistration, 'tz' | 'digestTime' | 'digestEnabled' | 'lastDigestDate'>,
  now: Date,
): string | null {
  if (!reg.digestEnabled) return null;
  const { minutes } = localClock(reg.tz, now);
  // The modulo carries the window across midnight.
  const sinceDigest = (minutes - toMinutes(reg.digestTime) + 1440) % 1440;
  if (sinceDigest >= DIGEST_WINDOW_MINUTES) return null;
  const { date } = localClock(reg.tz, new Date(now.getTime() - sinceDigest * 60_000));
  return reg.lastDigestDate === date ? null : date;
}

/**
 * Whether a place's new band triggers a threshold push. Bands are
 * `bandIndex` values (0 Good … 5 Severe). After a push the place is
 * disarmed until it drops to threshold − 2 (spec §11: a full band below).
 * A crossing held back only by the 6-hour gap returns `recordBand: false`:
 * keeping the old band means it fires at the first tick after the gap
 * instead of being lost until the air drops and crosses again.
 */
export function thresholdDecision(
  prevBand: number | null,
  armed: boolean,
  newBand: number,
  threshold: number,
  lastPushAt: Date | null,
  now: Date,
): { push: boolean; armed: boolean; recordBand: boolean } {
  const crossing = armed && newBand >= threshold && (prevBand === null || prevBand < threshold);
  if (crossing) {
    const gapOk = lastPushAt === null || now.getTime() - lastPushAt.getTime() >= PUSH_GAP_MS;
    return gapOk
      ? { push: true, armed: false, recordBand: true }
      : { push: false, armed: true, recordBand: false };
  }
  return { push: false, armed: armed || newBand <= threshold - 2, recordBand: true };
}

/** Seconds Expo may hold a push for an offline phone (D5): after that it is old news. */
export const DIGEST_TTL_SECONDS = 3600;
export const THRESHOLD_TTL_SECONDS = 3 * 3600;
const IDLE_MS = 90 * 86_400_000;
/** Unix seconds of the last completed run, for /v1/health (Task 9b). */
export const CRON_LAST_RUN_KEY = 'cron_last_run';

/** What to record once Expo has accepted a push (D6). */
type Planned =
  | { installId: string; kind: 'digest'; date: string }
  | {
      installId: string;
      kind: 'threshold';
      placeKey: string;
      thresholdIndex: number;
      state: PlaceState;
    };

/**
 * One cron run: force a feed refresh, then for each page of registrations
 * decide digests and threshold pushes, send them, and write the page's
 * results in one batch. State is written only for pushes Expo accepted, so
 * a failed push is retried next tick; an unregistered device is deleted
 * with its place_state in the same batch. Ends by purging idle registrations.
 */
export async function runScheduled(
  env: Env,
  now: Date,
  fetchImpl: typeof fetch = fetch,
): Promise<{ registrations: number; digests: number; thresholdPushes: number }> {
  const db = env.DB;
  const startedAt = Date.now();
  await refreshFeeds(env, fetchImpl, now, { force: true });
  const { stations, failed } = await fetchAllStations(env, fetchImpl, now);
  const nearestCache = new Map<string, StationAqi | null>();
  let registrations = 0;
  let digests = 0;
  let thresholdPushes = 0;

  let cursor: string | null = null;
  do {
    const page = await listRegistrations(db, cursor);
    cursor = page.nextCursor;
    registrations += page.rows.length;
    const states = await getPlaceStates(
      db,
      page.rows.map((r) => r.installId),
    );
    const pushes: OutgoingPush[] = [];
    const planned: Planned[] = [];
    const writes: { installId: string; stmt: D1PreparedStatement }[] = [];

    for (const reg of page.rows) {
      let digestDate: string | null;
      try {
        digestDate = digestDueDate(reg, now);
      } catch {
        log('registration_bad_tz', { id: await idTag(reg.installId) });
        continue;
      }
      const resolved = reg.places.map((place) => ({
        place,
        aqi: resolvePlace(place, stations, now, nearestCache),
      }));

      if (digestDate !== null && reg.places.length > 0) {
        const { body, placeKey } = digestBody(
          resolved.map(({ place, aqi }) => ({ key: place.key, name: place.name, aqi })),
        );
        pushes.push({
          installId: reg.installId,
          message: {
            to: reg.pushToken,
            title: "Today's air quality",
            body,
            data: { type: 'digest', placeKey },
            channelId: 'alerts',
            priority: 'default',
            ttl: DIGEST_TTL_SECONDS,
          },
        });
        planned.push({ installId: reg.installId, kind: 'digest', date: digestDate });
      }

      for (const { place, aqi } of resolved) {
        if (!place.alerts || aqi === null || aqi.band === null) continue;
        const prev = states.get(reg.installId)?.get(place.key);
        const newBand = bandIndex(aqi.band);
        const d = thresholdDecision(
          prev?.lastBand ?? null,
          prev?.armed ?? true,
          newBand,
          reg.thresholdIndex,
          prev?.lastPushAt ? new Date(prev.lastPushAt) : null,
          now,
        );
        if (d.push) {
          pushes.push({
            installId: reg.installId,
            message: {
              to: reg.pushToken,
              title: 'Air quality alert',
              body: thresholdBody(place.name, aqi),
              data: { type: 'threshold', placeKey: place.key },
              channelId: 'alerts',
              priority: 'high',
              ttl: THRESHOLD_TTL_SECONDS,
            },
          });
          planned.push({
            installId: reg.installId,
            kind: 'threshold',
            placeKey: place.key,
            thresholdIndex: reg.thresholdIndex,
            state: { lastBand: newBand, armed: false, lastPushAt: now.toISOString() },
          });
        } else if (d.recordBand) {
          writes.push({
            installId: reg.installId,
            stmt: placeStateStatement(db, reg.installId, place.key, reg.thresholdIndex, {
              lastBand: newBand,
              armed: d.armed,
              lastPushAt: prev?.lastPushAt ?? null,
            }),
          });
        }
      }
    }

    const outcomes = await sendPush(pushes, env, fetchImpl);
    const unregistered = new Set<string>();
    let sendFailed = 0;
    let deadTokens = 0;
    outcomes.forEach((o, i) => {
      if (o.status === 'unregistered') {
        unregistered.add(pushes[i]?.installId ?? '');
        deadTokens++;
      } else if (o.status === 'failed') sendFailed++;
    });
    if (sendFailed > 0) metric(env, 'push_fail', { reason: 'send_failed' }, sendFailed);
    if (deadTokens > 0) metric(env, 'push_fail', { reason: 'DeviceNotRegistered' }, deadTokens);
    const before = { digests, thresholdPushes };
    planned.forEach((p, i) => {
      const outcome = outcomes[i];
      if (outcome?.status !== 'ok' || unregistered.has(p.installId)) return;
      // Its receipt is read on a later tick (checkReceipts).
      writes.push({
        installId: p.installId,
        stmt: ticketStatement(db, outcome.ticketId, p.installId, now),
      });
      if (p.kind === 'digest') {
        writes.push({ installId: p.installId, stmt: digestSentStatement(db, p.installId, p.date) });
        digests++;
      } else {
        writes.push({
          installId: p.installId,
          stmt: placeStateStatement(db, p.installId, p.placeKey, p.thresholdIndex, p.state),
        });
        thresholdPushes++;
      }
    });
    if (digests > before.digests) metric(env, 'digest_sent', {}, digests - before.digests);
    if (thresholdPushes > before.thresholdPushes) {
      metric(env, 'threshold_sent', {}, thresholdPushes - before.thresholdPushes);
    }
    // A device that is gone takes its registration and every place_state row
    // with it, and no write of this run may re-create any of them.
    const statements = [
      ...writes.filter((w) => !unregistered.has(w.installId)).map((w) => w.stmt),
      ...[...unregistered].flatMap((id) => registrationDeleteStatements(db, id)),
    ];
    if (statements.length > 0) await db.batch(statements);
  } while (cursor !== null);

  await deleteIdleRegistrations(db, new Date(now.getTime() - IDLE_MS));
  await setMeta(db, CRON_LAST_RUN_KEY, String(Math.floor(now.getTime() / 1000)));
  const durationMs = Date.now() - startedAt;
  metric(env, 'cron_run', {}, 1, durationMs);
  log('cron_run', {
    registrations,
    digests,
    thresholdPushes,
    feedsFailed: failed.length,
    durationMs,
  });
  return { registrations, digests, thresholdPushes };
}
