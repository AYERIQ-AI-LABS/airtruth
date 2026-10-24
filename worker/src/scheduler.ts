// The 15-minute cron: morning digests once per local day, threshold pushes
// with hysteresis, and what to say when there is no fresh reading (R4).
import {
  bandIndex,
  getAdvice,
  nearestStation,
  type Band,
  type Place,
  type Station,
} from '@airtruth/aqi';
import type { StoredRegistration } from './db';
import { stationAqi, type StationAqi } from './oaq';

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
 * The morning digest: the worst place first with the mask hint, then the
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

/** A digest is due during this many minutes from its local time. */
export const DIGEST_WINDOW_MINUTES = 15;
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
 * True during the 15 minutes from the digest's local time, unless today's
 * digest was already sent. The modulo carries a window across midnight, so
 * a 23:50 digest fires at the 00:00 tick, dated the new day.
 */
export function isDigestDue(
  reg: Pick<StoredRegistration, 'tz' | 'digestTime' | 'digestEnabled' | 'lastDigestDate'>,
  now: Date,
): boolean {
  if (!reg.digestEnabled) return false;
  const { date, minutes } = localClock(reg.tz, now);
  const sinceDigest = (minutes - toMinutes(reg.digestTime) + 1440) % 1440;
  return sinceDigest < DIGEST_WINDOW_MINUTES && reg.lastDigestDate !== date;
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
