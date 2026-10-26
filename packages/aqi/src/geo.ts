import { bandFor, computeAqi, type AqiResult } from './aqi';
import { concentrationsOf, hasLocation, isReporting, type Located, type Station } from './station';

export interface LatLon {
  lat: number;
  lon: number;
}

/** Spec §8: beyond this, Now shows "No monitor within 25 km" instead of a reading. */
export const NEAREST_MAX_KM = 25;

const EARTH_MEAN_RADIUS_KM = 6371.0088;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LatLon, b: LatLon): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLon / 2) ** 2;
  // Rounding can put h just above 1 for near-antipodal points, and asin of that is NaN.
  return 2 * EARTH_MEAN_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Which located stations a query may use; the default everywhere is `isReporting`. */
export type StationFilter = (s: Located, now: Date) => boolean;

export interface Nearest {
  station: Located;
  distanceKm: number;
}

export interface NearestOptions {
  /** Default `NEAREST_MAX_KM`; `Infinity` finds the closest at any distance. */
  maxKm?: number;
  /** Which located stations may be chosen; default `isReporting` (fresh, with a usable reading). */
  accept?: StationFilter;
}

/**
 * The closest located station within `maxKm` that `accept` takes. No
 * preference between sensors and reference stations (spec §8); on equal
 * distance the earlier station in `stations` wins.
 */
export function nearestStation(
  stations: readonly Station[],
  at: LatLon,
  now: Date,
  { maxKm = NEAREST_MAX_KM, accept = isReporting }: NearestOptions = {},
): Nearest | null {
  // A NaN position or radius makes every comparison false, which would accept
  // whichever valid station comes last, however far away.
  if (!Number.isFinite(at.lat) || !Number.isFinite(at.lon) || Number.isNaN(maxKm)) return null;
  let best: Nearest | null = null;
  for (const s of stations) {
    if (!hasLocation(s)) continue;
    // Distance first: `accept` usually runs computeAqi, and the scheduler calls
    // this once per saved place per cron run over ~1,500 stations.
    const distanceKm = haversineKm(at, s);
    if (distanceKm > maxKm || (best !== null && distanceKm >= best.distanceKm)) continue;
    if (accept(s, now)) best = { station: s, distanceKm };
  }
  return best;
}

/**
 * Same-name stations further apart than this are different places. The feeds
 * carry no state, and live data has two Aurangabads 1,086 km apart.
 */
export const CITY_SPLIT_KM = 50;

/** One city as search lists it and a city place averages it. */
export interface CityGroup {
  /** The name as the group's first station spells it, trimmed. */
  city: string;
  /** Mean position of `stations` (spec §7.3). */
  centroid: LatLon;
  /** Located and taken by the `accept` that built the group (default `isReporting`); never empty. */
  stations: Located[];
}

/**
 * Feed city names are not tidy (CPCB sends "Leh "), so compare trimmed and case-blind.
 * Exported so Search files a station under a city by the same rule (Task 15).
 */
export const cityKey = (city: string) => city.trim().toLowerCase();

/** Splits same-name stations into groups linked by hops of at most CITY_SPLIT_KM. */
function splitByDistance(members: readonly Located[]): CityGroup[] {
  const groups: CityGroup[] = [];
  const unassigned = new Set(members);
  for (const first of members) {
    if (!unassigned.delete(first)) continue;
    const linked = new Set([first]);
    for (const s of linked) {
      for (const other of unassigned) {
        if (haversineKm(s, other) <= CITY_SPLIT_KM) {
          unassigned.delete(other);
          linked.add(other);
        }
      }
    }
    // Feed order, so `first` names the group and ties in cityAverage follow the feed.
    groups.push(
      toGroup(
        first.city.trim(),
        members.filter((s) => linked.has(s)),
      ),
    );
  }
  return groups;
}

function toGroup(city: string, stations: Located[]): CityGroup {
  const lat = stations.reduce((sum, s) => sum + s.lat, 0) / stations.length;
  const lon = stations.reduce((sum, s) => sum + s.lon, 0) / stations.length;
  return { city, centroid: { lat, lon }, stations };
}

/**
 * The located stations that `accept` takes, grouped by city name (trimmed,
 * case-blind), each name split where its stations are more than CITY_SPLIT_KM
 * from the rest. Build it once per feed refresh: with the default `accept`,
 * search, nearest city and city places all read the same groups, so a city has
 * a centroid exactly when it has an average. Search also builds a second set
 * with `() => true` to place cities whose monitors are all stale (Task 15).
 */
export function cityGroups(
  stations: readonly Station[],
  now: Date,
  accept: StationFilter = isReporting,
): CityGroup[] {
  const byName = new Map<string, Located[]>();
  for (const s of stations) {
    if (!hasLocation(s) || !accept(s, now)) continue;
    const key = cityKey(s.city);
    const members = byName.get(key);
    if (members) members.push(s);
    else byName.set(key, [s]);
  }
  return [...byName.values()].flatMap(splitByDistance);
}

/** Two saved cities are one when findCity would match them: same name, within CITY_SPLIT_KM. */
export function sameCity(a: LatLon & { city: string }, b: LatLon & { city: string }): boolean {
  return cityKey(a.city) === cityKey(b.city) && haversineKm(a, b) <= CITY_SPLIT_KM;
}

/**
 * The group a saved city place means: the same name, with the centroid closest
 * to `near` (the centroid saved with the place) and within CITY_SPLIT_KM of it.
 * Null when that city has no reporting station there now.
 */
export function findCity(
  groups: readonly CityGroup[],
  city: string,
  near: LatLon,
): CityGroup | null {
  if (!Number.isFinite(near.lat) || !Number.isFinite(near.lon)) return null;
  const key = cityKey(city);
  let best: { group: CityGroup; km: number } | null = null;
  for (const group of groups) {
    if (cityKey(group.city) !== key) continue;
    const km = haversineKm(near, group.centroid);
    if (km > CITY_SPLIT_KM || (best !== null && km >= best.km)) continue;
    best = { group, km };
  }
  return best?.group ?? null;
}

export interface CityAverage {
  aqi: AqiResult;
  count: number;
  min: number;
  max: number;
  /** The worst station is beyond the scale, so `max` reads "500+". */
  maxCapped: boolean;
}

/**
 * Mean AQI of the group's stations. `dominant` comes from the worst station;
 * `complete` only when every station is; `capped` only when every station is,
 * since only then is the true mean surely beyond 500. A mean of stations has no
 * per-pollutant breakdown, so `subIndices` is empty. It does not check
 * freshness, so average only groups built with the default `accept`; null when
 * no station has a reading, which those groups never are.
 * When two stations tie on the worst AQI, the earlier one names `dominant`.
 */
export function cityAverage(group: CityGroup): CityAverage | null {
  const results = group.stations
    .map((s) => computeAqi(concentrationsOf(s)))
    .filter((r): r is AqiResult => r !== null);
  const [first] = results;
  if (first === undefined) return null;
  let worst = first;
  let min = first.aqi;
  let sum = 0;
  for (const r of results) {
    sum += r.aqi;
    if (r.aqi < min) min = r.aqi;
    if (r.aqi > worst.aqi) worst = r;
  }
  const aqi = Math.round(sum / results.length);
  return {
    aqi: {
      aqi,
      band: bandFor(aqi),
      dominant: worst.dominant,
      capped: results.every((r) => r.capped),
      complete: results.every((r) => r.complete),
      subIndices: {},
    },
    count: results.length,
    min,
    max: worst.aqi,
    // A capped station is at 500, the highest any AQI goes, so it is the max.
    maxCapped: results.some((r) => r.capped),
  };
}

export interface NearestCity {
  group: CityGroup;
  distanceKm: number;
}

/**
 * The group whose centroid is closest to `at`, at any distance (Now's
 * "nearest city with coverage"). On equal distance the earlier group wins;
 * null for no groups or a non-finite `at`.
 */
export function nearestCity(groups: readonly CityGroup[], at: LatLon): NearestCity | null {
  if (!Number.isFinite(at.lat) || !Number.isFinite(at.lon)) return null;
  let best: NearestCity | null = null;
  for (const group of groups) {
    const distanceKm = haversineKm(at, group.centroid);
    if (best === null || distanceKm < best.distanceKm) best = { group, distanceKm };
  }
  return best;
}

/**
 * The group's station with the highest AQI: a city place's Trend follows it (Task 17, D3),
 * since the worst air in the city is what to plan around. The earlier station wins a tie, as
 * `cityAverage` names `dominant`; null when no station has a value.
 */
export function worstStation(group: CityGroup): Located | null {
  let worst: { station: Located; aqi: number } | null = null;
  for (const station of group.stations) {
    const result = computeAqi(concentrationsOf(station));
    if (result !== null && (worst === null || result.aqi > worst.aqi)) {
      worst = { station, aqi: result.aqi };
    }
  }
  return worst?.station ?? null;
}

/** A city as Search lists it: a group and its average, null when none of it reports. */
export interface CityRow {
  group: CityGroup;
  average: CityAverage | null;
}

/**
 * Search's cities (Task 15, D5; owner decision, 23 October: Search covers the
 * hierarchy). Every reporting group, with its average, then every group of all
 * located stations, stale ones included, that has no reporting counterpart
 * (`findCity` finds none for it); those have no average, and their stale
 * stations still give them a centroid. Pass `reporting` when it is built already.
 */
export function cityRows(
  stations: readonly Station[],
  now: Date,
  reporting: readonly CityGroup[] = cityGroups(stations, now),
): CityRow[] {
  const quiet = cityGroups(stations, now, () => true).filter(
    (g) => findCity(reporting, g.city, g.centroid) === null,
  );
  return [
    ...reporting.map((group) => ({ group, average: cityAverage(group) })),
    ...quiet.map((group) => ({ group, average: null })),
  ];
}

/**
 * Files a station under one of `rows` (Task 15, D6): the row with the same city
 * name (`cityKey`) whose centroid is nearest it; null when no row has its name.
 * Every located station has one in `cityRows`' output. Build it once per rows.
 */
export function cityLookup<T extends { group: CityGroup }>(
  rows: readonly T[],
): (s: LatLon & { city: string }) => T | null {
  const byName = new Map<string, T[]>();
  for (const row of rows) {
    const key = cityKey(row.group.city);
    const named = byName.get(key);
    if (named) named.push(row);
    else byName.set(key, [row]);
  }
  return (s) => {
    let best: { row: T; km: number } | null = null;
    for (const row of byName.get(cityKey(s.city)) ?? []) {
      const km = haversineKm(s, row.group.centroid);
      if (best === null || km < best.km) best = { row, km };
    }
    return best?.row ?? null;
  };
}
