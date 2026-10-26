import { z } from 'zod';
import { computeAqi, type Concentrations } from './aqi';
import { POLLUTANTS, type Pollutant } from './breakpoints';

/** The five OAQ networks, in the order the app fetches them. */
export const ProviderId = z.enum(['cpcb', 'airview', 'oaq', 'airnet', 'aurassure']);
export type ProviderId = z.infer<typeof ProviderId>;

const reading = z.number().nullable().optional();

// The offset is required: a time without one is read as local time, which
// differs between the worker (UTC) and a phone in India (UTC+5:30).
const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:([Zz])|([+-])(\d{2})(?::?(\d{2}))?)$/;

/**
 * Milliseconds since the epoch for an ISO 8601 date-time with a UTC offset
 * (`Z`, `±HH:MM`, `±HHMM` or `±HH`); null for anything else, including an
 * impossible date such as 30 February. Parsed by hand because JS engines
 * disagree on the offset forms other than `±HH:MM`.
 */
export function parseTimestamp(text: string): number | null {
  const m = TIMESTAMP.exec(text);
  if (m === null) return null;
  const [y = 0, mo = 0, d = 0, h = 0, mi = 0, s = 0] = m.slice(1, 7).map((v) => Number(v ?? 0));
  const offH = Number(m[10] ?? 0);
  const offM = Number(m[11] ?? 0);
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || s > 59 || offH > 23 || offM > 59) return null;
  const ms = Number((m[7] ?? '').padEnd(3, '0').slice(0, 3));
  const wall = Date.UTC(y, mo - 1, d, h, mi, s, ms);
  if (new Date(wall).getUTCDate() !== d) return null;
  const offsetMinutes = m[8] !== undefined ? 0 : (m[9] === '-' ? -1 : 1) * (offH * 60 + offM);
  return wall - offsetMinutes * 60_000;
}

/**
 * One element of `provider={p}/live/global/all_stations_latest.json` `.stations`.
 * Loose: OAQ adds keys this app does not use (CPCB sends `rf`, `sr`, `nox`), and
 * they are kept rather than rejected. An unreadable `last_seen` fails the record,
 * so `parseFeed` counts it instead of the station turning silently stale.
 */
export const StationSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  provider: ProviderId,
  type: z.string(),
  last_seen: z
    .string()
    .refine((t) => parseTimestamp(t) !== null, 'last_seen must be a date-time with a UTC offset'),
  pm25: reading,
  pm10: reading,
  no2: reading,
  so2: reading,
  co: reading,
  o3: reading,
  nh3: reading,
  temp: reading,
  humid: reading,
  ws: reading,
  wd: reading,
});
export type Station = z.infer<typeof StationSchema>;

/** The feed envelope only; stations are checked one by one in `parseFeed`. */
export const FeedSchema = z.looseObject({
  provider: ProviderId,
  generated_at: z.string(),
  stations: z.array(z.unknown()),
});

export interface ParsedFeed {
  provider: ProviderId;
  generatedAt: string;
  stations: Station[];
  /** Stations dropped because they failed the schema or named another provider. */
  rejected: number;
}

/** The records that pass StationSchema and `accept`, and a count of the rest. */
function collectStations(
  raw: readonly unknown[],
  accept: (s: Station) => boolean,
): { stations: Station[]; rejected: number } {
  const stations: Station[] = [];
  let rejected = 0;
  for (const record of raw) {
    const result = StationSchema.safeParse(record);
    if (result.success && accept(result.data)) {
      stations.push(result.data);
    } else {
      rejected += 1;
    }
  }
  return { stations, rejected };
}

/**
 * Parses one provider's feed. A malformed envelope throws (`ZodError`), since
 * that means the API changed; a malformed station is dropped and counted, so
 * one bad record cannot hide every other station of that provider.
 */
export function parseFeed(json: unknown): ParsedFeed {
  const feed = FeedSchema.parse(json);
  const { stations, rejected } = collectStations(
    feed.stations,
    (s) => s.provider === feed.provider,
  );
  return { provider: feed.provider, generatedAt: feed.generated_at, stations, rejected };
}

export type StationKind = 'reference' | 'sensor';

/** CPCB stations are typed "Reference Station"; every other network says "Sensor". */
export function kindOf(s: Station): StationKind {
  return /reference/i.test(s.type) ? 'reference' : 'sensor';
}

/** A reading older than this is stale (spec §8): never nearest, out of centroids, faded on the map. */
export const STALE_MINUTES = 120;

/**
 * How far ahead of the device clock a `last_seen` may be and still count as fresh.
 * Phones run a few minutes slow; without this a slow clock would make every
 * current reading look like it came from the future, and so stale.
 */
export const CLOCK_SKEW_MINUTES = 10;

/**
 * Readiness gap A7: the highest value each pollutant can plausibly reach (ug/m3,
 * CO in mg/m3). Above it the sensor is faulty (live example: an Aurassure SO2 of
 * 6,278), so the value is dropped and the station marked suspect.
 */
export const PLAUSIBLE_MAX: Readonly<Record<Pollutant, number>> = Object.freeze({
  pm25: 1000,
  pm10: 2000,
  no2: 1000,
  so2: 2000,
  co: 60,
  o3: 1000,
  nh3: 3000,
});

export type Located = Station & { lat: number; lon: number };

/** Spec §8: null coordinates and (0, 0) are not locations; neither is anything off the globe. */
export function hasLocation(s: Station): s is Located {
  const { lat, lon } = s;
  if (lat == null || lon == null) return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat === 0 && lon === 0) return false;
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/**
 * Minutes since `last_seen`, unrounded. `null` when the timestamp is unreadable
 * (`parseTimestamp`; a parsed feed has none, a hand-built `Station` may);
 * `0` when it is at most `CLOCK_SKEW_MINUTES` ahead of `now`; `Infinity` when it
 * is further ahead, so a station reporting from the future is always stale.
 */
export function ageMinutes(s: Station, now: Date): number | null {
  const seen = parseTimestamp(s.last_seen);
  if (seen === null) return null;
  const age = (now.getTime() - seen) / 60_000;
  if (age >= 0) return age;
  return -age <= CLOCK_SKEW_MINUTES ? 0 : Infinity;
}

export function isStale(s: Station, now: Date, maxMinutes = STALE_MINUTES): boolean {
  const age = ageMinutes(s, now);
  return age == null || age === Infinity || age > maxMinutes;
}

/**
 * Splits pollutant values (a station's, or one row of a series) into usable ones and
 * whether any was implausible. Internal: `concentrationsOf` and `pointsFromRows` share it.
 */
export function screen(values: Partial<Record<Pollutant, number | null | undefined>>): {
  usable: Concentrations;
  implausible: boolean;
} {
  const usable: Concentrations = {};
  let implausible = false;
  for (const pollutant of POLLUTANTS) {
    const value = values[pollutant];
    // Null and negative are ordinary missing data (spec §8), not a fault.
    if (value == null || value < 0) continue;
    if (value > PLAUSIBLE_MAX[pollutant]) {
      implausible = true;
      continue;
    }
    usable[pollutant] = value;
  }
  return { usable, implausible };
}

/** The station's pollutant values that are present, non-negative and plausible. */
export function concentrationsOf(s: Station): Concentrations {
  return screen(s).usable;
}

/** Everything the map needs for one marker, screening the pollutant values once. */
export function validity(
  s: Station,
  now: Date,
): { location: boolean; stale: boolean; suspect: boolean; concentrations: Concentrations } {
  const { usable, implausible } = screen(s);
  return {
    location: hasLocation(s),
    stale: isStale(s, now),
    suspect: implausible,
    concentrations: usable,
  };
}

/** Fresh and with at least one usable pollutant value, so it can show an AQI now. */
export function isReporting(s: Station, now: Date): boolean {
  return !isStale(s, now) && computeAqi(concentrationsOf(s)) !== null;
}

/**
 * A station may be offered as the nearest monitor only when it has a location
 * and is reporting; otherwise Now would show "No reading" while a monitor
 * slightly further away has data.
 */
export function isValidForNearest(s: Station, now: Date): boolean {
  return hasLocation(s) && isReporting(s, now);
}

/**
 * Now's stale banner (owner decision, 23 October: CPCB publishes about an hour
 * behind). Not STALE_MINUTES (120), which still decides whether a station
 * counts at all; the two stay separate.
 */
export const NOW_STALE_MINUTES = 90;

/**
 * The worker's `GET /v1/feeds/latest` envelope (A1): every cached station of
 * the five networks in one list, so no `provider` or `generated_at` of its own.
 */
export const ProxyFeedSchema = z.looseObject({
  generatedAt: z.string(),
  stations: z.array(z.unknown()),
});

export interface ParsedProxyFeed {
  generatedAt: string;
  stations: Station[];
  /** Stations dropped because they failed the schema. */
  rejected: number;
}

/**
 * Parses the proxy feed as `parseFeed` parses a provider's: a malformed
 * envelope throws (`ZodError`); a malformed station is dropped and counted.
 */
export function parseProxyFeed(json: unknown): ParsedProxyFeed {
  const feed = ProxyFeedSchema.parse(json);
  return { generatedAt: feed.generatedAt, ...collectStations(feed.stations, () => true) };
}
