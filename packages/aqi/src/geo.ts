import { bandFor, computeAqi, type AqiResult } from './aqi';
import {
  concentrationsOf,
  hasLocation,
  isStale,
  isValidForNearest,
  type Located,
  type Station,
} from './station';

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
  return 2 * EARTH_MEAN_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export interface Nearest {
  station: Station;
  distanceKm: number;
}

/**
 * The closest station within `maxKm` that `isValidForNearest` accepts. No
 * preference between sensors and reference stations (spec §8); on equal
 * distance the earlier station in `stations` wins.
 */
export function nearestStation(
  stations: readonly Station[],
  at: LatLon,
  now: Date,
  maxKm = NEAREST_MAX_KM,
): Nearest | null {
  // A NaN position or radius makes every comparison false, which would accept
  // whichever valid station comes last, however far away.
  if (!Number.isFinite(at.lat) || !Number.isFinite(at.lon) || !Number.isFinite(maxKm)) {
    return null;
  }
  let best: Nearest | null = null;
  for (const s of stations) {
    if (!hasLocation(s)) continue;
    // Distance first: validity runs computeAqi, and the scheduler calls this once
    // per saved place per cron run over ~1,500 stations.
    const distanceKm = haversineKm(at, s);
    if (distanceKm > maxKm || (best !== null && distanceKm >= best.distanceKm)) continue;
    if (isValidForNearest(s, now)) best = { station: s, distanceKm };
  }
  return best;
}

/** Feed city names are not tidy (CPCB sends "Leh "), so compare trimmed and case-blind. */
function sameCity(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Located, non-stale stations of one city. */
function liveStationsIn(stations: readonly Station[], city: string, now: Date): Located[] {
  return stations.filter(
    (s): s is Located => sameCity(s.city, city) && hasLocation(s) && !isStale(s, now),
  );
}

/** Mean position of the city's located, non-stale stations (spec §7.3); null when none. */
export function cityCentroid(stations: readonly Station[], city: string, now: Date): LatLon | null {
  const live = liveStationsIn(stations, city, now);
  if (live.length === 0) return null;
  const sum = live.reduce((acc, s) => ({ lat: acc.lat + s.lat, lon: acc.lon + s.lon }), {
    lat: 0,
    lon: 0,
  });
  return { lat: sum.lat / live.length, lon: sum.lon / live.length };
}

export interface CityAverage {
  aqi: AqiResult;
  count: number;
  min: number;
  max: number;
}

/**
 * Mean AQI of the city's located, non-stale stations that have a reading.
 * `dominant` comes from the worst station; `complete` only when every station is;
 * `capped` only when the mean itself is 500. A mean of stations has no
 * per-pollutant breakdown, so `subIndices` is empty.
 */
export function cityAverage(
  stations: readonly Station[],
  city: string,
  now: Date,
): CityAverage | null {
  const results = liveStationsIn(stations, city, now)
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
      capped: aqi === 500 && results.some((r) => r.capped),
      complete: results.every((r) => r.complete),
      subIndices: {},
    },
    count: results.length,
    min,
    max: worst.aqi,
  };
}
