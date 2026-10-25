import {
  ageMinutes,
  cityAverage,
  computeAqi,
  concentrationsOf,
  findCity,
  hasLocation,
  haversineKm,
  isStale,
  kindOf,
  nearestCity,
  nearestStation,
  NOW_STALE_MINUTES,
  type AqiResult,
  type CityAverage,
  type CityGroup,
  type LatLon,
  type Station,
  type StationKind,
} from '@airtruth/aqi';

import type { CityPlace, DistributiveOmit, Place, PointPlace } from '../store/places';
import { stationKey, type StationsSnapshot } from './useNearest';

export type PlaceReading =
  | {
      kind: 'reading';
      /** null: the current location. */
      place: Place | null;
      station: Station;
      stationKind: StationKind;
      /** Where the distance is measured from: the user, or a point place. */
      at: LatLon | null;
      distanceKm: number | null;
      aqi: AqiResult;
      /** Unrounded; Infinity for a future or unreadable last_seen. Never render Infinity. */
      ageMinutes: number;
      /** Older than NOW_STALE_MINUTES at `now`: Now's amber banner. */
      stale: boolean;
    }
  | {
      kind: 'city';
      place: CityPlace;
      city: string;
      group: CityGroup | null;
      /** null: "No current reading". */
      average: CityAverage | null;
      /** The oldest member's age (D14); null without a group. */
      ageMinutes: number | null;
    }
  | {
      kind: 'no_reading';
      place: Place | null;
      /** null: a saved station that is in no feed any more (D6). */
      station: Station | null;
      at: LatLon | null;
      distanceKm: number | null;
      ageMinutes: number | null;
    }
  | {
      kind: 'no_monitor';
      place: PointPlace | null;
      at: LatLon;
      nearestCity: { city: string; group: CityGroup; distanceKm: number; aqi: AqiResult } | null;
    };

/** A reading before ages: which monitor or city, and reading vs no_reading by value, not age. */
export type Selection = DistributiveOmit<PlaceReading, 'ageMinutes' | 'stale'>;

/**
 * Which monitor or city `place` gets, decided as of `snapshot.asOf` (D2), and
 * whether it has a value. `place: null` is the current location at `coords`.
 * The heavy pass: memoise it per [snapshot, place, coords] (D13).
 */
export function selectReading(
  place: Place | null,
  snapshot: StationsSnapshot,
  coords: LatLon | null,
): Selection {
  if (place?.kind === 'station') {
    const s = snapshot.byId.get(stationKey(place.provider, place.stationId)) ?? null;
    // Distance from the user when there is one; the place adds nothing, it is the station.
    const distanceKm = s && coords && hasLocation(s) ? haversineKm(coords, s) : null;
    const aqi = s ? computeAqi(concentrationsOf(s)) : null;
    if (s === null || aqi === null) {
      return { kind: 'no_reading', place, station: s, at: coords, distanceKm };
    }
    return {
      kind: 'reading',
      place,
      station: s,
      stationKind: kindOf(s),
      at: coords,
      distanceKm,
      aqi,
    };
  }
  if (place?.kind === 'city') {
    const group = findCity(snapshot.groups, place.city, { lat: place.lat, lon: place.lon });
    return {
      kind: 'city',
      place,
      city: group?.city ?? place.city,
      group,
      average: group ? cityAverage(group) : null,
    };
  }
  const at = place ? { lat: place.lat, lon: place.lon } : coords;
  // deriveNowState never asks without a place or a position (review R12).
  if (at === null) throw new Error('selectReading needs a place or coordinates');
  const { stations, asOf } = snapshot;
  const near = nearestStation(stations, at, asOf);
  const aqi = near ? computeAqi(concentrationsOf(near.station)) : null;
  if (near && aqi) {
    return {
      kind: 'reading',
      place,
      station: near.station,
      stationKind: kindOf(near.station),
      at,
      distanceKm: near.distanceKm,
      aqi,
    };
  }
  // nearestStation skips monitors with no usable value; a fresh one in range
  // means "No reading", never "No monitor within 25 km" (Task 3).
  const quiet = nearestStation(stations, at, asOf, { accept: (s, n) => !isStale(s, n) });
  if (quiet) {
    return { kind: 'no_reading', place, station: quiet.station, at, distanceKm: quiet.distanceKm };
  }
  const city = nearestCity(snapshot.groups, at);
  const average = city ? cityAverage(city.group) : null;
  return {
    kind: 'no_monitor',
    place,
    at,
    nearestCity:
      city && average
        ? {
            city: city.group.city,
            group: city.group,
            distanceKm: city.distanceKm,
            aqi: average.aqi,
          }
        : null,
  };
}

const ageOf = (s: Station, now: Date): number => ageMinutes(s, now) ?? Infinity;

/** Ages and the stale flag against the live clock; never scans the station list. */
export function readingAt(selection: Selection, now: Date): PlaceReading {
  switch (selection.kind) {
    case 'reading':
      return {
        ...selection,
        ageMinutes: ageOf(selection.station, now),
        stale: isStale(selection.station, now, NOW_STALE_MINUTES),
      };
    case 'no_reading':
      return { ...selection, ageMinutes: selection.station ? ageOf(selection.station, now) : null };
    case 'city':
      return {
        ...selection,
        ageMinutes: selection.group
          ? Math.max(...selection.group.stations.map((s) => ageOf(s, now)))
          : null,
      };
    case 'no_monitor':
      return selection;
  }
}

/** The reading for a saved place, or for the current location (`place: null`) at `coords`. */
export function resolvePlaceReading(
  place: Place,
  snapshot: StationsSnapshot,
  coords: LatLon | null,
  now: Date,
): PlaceReading;
export function resolvePlaceReading(
  place: null,
  snapshot: StationsSnapshot,
  coords: LatLon,
  now: Date,
): PlaceReading;
export function resolvePlaceReading(
  place: Place | null,
  snapshot: StationsSnapshot,
  coords: LatLon | null,
  now: Date,
): PlaceReading {
  return readingAt(selectReading(place, snapshot, coords), now);
}
