import { z } from 'zod';
import { computeAqi, type Concentrations } from './aqi';
import { POLLUTANTS, type Pollutant } from './breakpoints';

/** The five OAQ networks, in the order the app fetches them. */
export const ProviderId = z.enum(['cpcb', 'airview', 'oaq', 'airnet', 'aurassure']);
export type ProviderId = z.infer<typeof ProviderId>;

const reading = z.number().nullable().optional();

/**
 * One element of `provider={p}/live/global/all_stations_latest.json` `.stations`.
 * Loose: OAQ adds keys this app does not use (CPCB sends `rf`, `sr`, `nox`), and
 * they are kept rather than rejected.
 */
export const StationSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  provider: ProviderId,
  type: z.string(),
  last_seen: z.string(),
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

/**
 * Parses one provider's feed. A malformed envelope throws (`ZodError`), since
 * that means the API changed; a malformed station is dropped and counted, so
 * one bad record cannot hide every other station of that provider.
 */
export function parseFeed(json: unknown): ParsedFeed {
  const feed = FeedSchema.parse(json);
  const stations: Station[] = [];
  let rejected = 0;
  for (const raw of feed.stations) {
    const result = StationSchema.safeParse(raw);
    if (result.success && result.data.provider === feed.provider) {
      stations.push(result.data);
    } else {
      rejected += 1;
    }
  }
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

// A timestamp without an offset is parsed as local time, which differs between
// the worker (UTC) and a phone in India (UTC+5:30), so it is treated as unreadable.
const HAS_OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Minutes since `last_seen`, unrounded. `null` when the timestamp is unreadable;
 * `0` when it is at most `CLOCK_SKEW_MINUTES` ahead of `now`; `Infinity` when it
 * is further ahead, so a station reporting from the future is always stale.
 */
export function ageMinutes(s: Station, now: Date): number | null {
  if (!HAS_OFFSET.test(s.last_seen)) return null;
  const seen = Date.parse(s.last_seen);
  if (Number.isNaN(seen)) return null;
  const age = (now.getTime() - seen) / 60_000;
  if (age >= 0) return age;
  return -age <= CLOCK_SKEW_MINUTES ? 0 : Infinity;
}

export function isStale(s: Station, now: Date, maxMinutes = STALE_MINUTES): boolean {
  const age = ageMinutes(s, now);
  return age == null || age === Infinity || age > maxMinutes;
}

/** Splits a station's pollutant values into usable ones and whether any was implausible. */
function screen(s: Station): { usable: Concentrations; implausible: boolean } {
  const usable: Concentrations = {};
  let implausible = false;
  for (const pollutant of POLLUTANTS) {
    const value = s[pollutant];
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

export function validity(
  s: Station,
  now: Date,
): { location: boolean; stale: boolean; suspect: boolean } {
  return { location: hasLocation(s), stale: isStale(s, now), suspect: screen(s).implausible };
}

/**
 * A station may be offered as the nearest monitor only when it has a location,
 * a fresh reading, and at least one usable pollutant value; otherwise Now would
 * show "No reading" while a monitor slightly further away has data.
 */
export function isValidForNearest(s: Station, now: Date): boolean {
  return hasLocation(s) && !isStale(s, now) && computeAqi(concentrationsOf(s)) !== null;
}
