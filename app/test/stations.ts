// Station builders and clock helpers for the Now-reading tests.
import type { LatLon, ProviderId, Station } from '@airtruth/aqi';

import type { StationsResult } from '../src/api/stations';
import { snapshotOf, type StationsSnapshot } from '../src/hooks/useNearest';
import type { CityPlace, PointPlace, StationPlace } from '../src/store/places';

export const MIN = 60_000;
export const NOW = Date.parse('2026-10-26T12:00:00Z');
/** Connaught Place, Delhi. */
export const HOME: LatLon = { lat: 28.6315, lon: 77.2167 };
/** Degrees of latitude per kilometre on the sphere haversineKm uses. */
const DEG_PER_KM = 180 / (Math.PI * 6371.0088);

export const northOf = (at: LatLon, km: number): LatLon => ({
  lat: at.lat + km * DEG_PER_KM,
  lon: at.lon,
});

/** An ISO time with +05:30, as the feeds send it, `minutesAgo` before `from`. */
export function seen(minutesAgo: number, from = NOW): string {
  const ist = new Date(from - minutesAgo * MIN + 330 * MIN);
  return ist.toISOString().replace('Z', '+05:30');
}

let counter = 0;
/** A CPCB reference station at HOME, reporting PM2.5 50 ten minutes before NOW. */
export function station(over: Partial<Station> = {}): Station {
  counter += 1;
  return {
    id: `s${counter}`,
    name: `Monitor ${counter}`,
    city: 'Delhi',
    lat: HOME.lat,
    lon: HOME.lon,
    provider: 'cpcb',
    type: 'Reference Station',
    last_seen: seen(10),
    pm25: 50,
    ...over,
  };
}

/** Every pollutant null: fresh, located, but no reading. */
export const silent = (over: Partial<Station> = {}): Station =>
  station({ pm25: null, pm10: null, no2: null, so2: null, co: null, o3: null, nh3: null, ...over });

export function result(
  stations: Station[],
  fetchedAt = NOW,
  failed: ProviderId[] = [],
): StationsResult {
  return { stations, failed, fetchedAt };
}

export const snap = (
  stations: Station[],
  asOf = NOW,
  failed: ProviderId[] = [],
): StationsSnapshot => snapshotOf(result(stations, asOf, failed));

const base = { alerts: false, createdAt: NOW };
export const stationPlace = (s: Station): StationPlace => ({
  ...base,
  key: `p-${s.id}`,
  name: s.name,
  kind: 'station',
  provider: s.provider,
  stationId: s.id,
  lat: s.lat ?? 0,
  lon: s.lon ?? 0,
});
export const pointPlace = (at: LatLon, name = 'Office'): PointPlace => ({
  ...base,
  key: `p-${name}`,
  name,
  kind: 'point',
  ...at,
});
export const cityPlace = (city: string, at: LatLon): CityPlace => ({
  ...base,
  key: `p-${city}`,
  name: city,
  kind: 'city',
  city,
  ...at,
});
