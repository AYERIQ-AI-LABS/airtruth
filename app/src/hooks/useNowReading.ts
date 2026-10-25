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
  type ProviderId,
  type Station,
  type StationKind,
} from '@airtruth/aqi';

import { useMemo } from 'react';

import type { StationsResult } from '../api/stations';
import type { LocationSnapshot } from '../store/location';
import {
  usePlaces,
  type CityPlace,
  type DistributiveOmit,
  type Place,
  type PointPlace,
} from '../store/places';
import { useLocation } from './useLocation';
import { stationKey, useStationsSnapshot, type StationsSnapshot } from './useNearest';
import { useNow } from './useNow';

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

export interface NowCommon {
  /** The query failed but cached data is shown (Task 13, P5: "could not refresh"). */
  offline: boolean;
  /** Providers whose last fetch failed; their earlier stations are still used (D4). */
  failedProviders: readonly ProviderId[];
  /** When the shown data was fetched, epoch ms. */
  fetchedAt: number;
}

export type NowState =
  | { kind: 'loading' }
  | (PlaceReading & NowCommon)
  | { kind: 'denied'; reason: 'denied' | 'services_off' | 'no_fix'; canAskAgain: boolean }
  | { kind: 'error'; message: 'errors.noData' };

export interface NowInputs {
  place: Place | null;
  location: LocationSnapshot;
  query: { status: 'pending' | 'error' | 'success'; data: StationsResult | undefined };
  snapshot: StationsSnapshot | null;
  now: Date;
}

type Subject = { kind: 'target'; place: Place | null; coords: LatLon | null } | NowState;

/** Stage 1 (D7): what Now is about — a selected place, else the current location. */
function subjectOf(place: Place | null, location: LocationSnapshot): Subject {
  if (place) return { kind: 'target', place, coords: location.coords };
  const { status, coords, canAskAgain, locating, servicesEnabled } = location;
  if (status === 'granted' && coords) return { kind: 'target', place: null, coords };
  if (status === 'idle' || status === 'asking' || (status === 'granted' && locating)) {
    return { kind: 'loading' };
  }
  if (status === 'denied') return { kind: 'denied', reason: 'denied', canAskAgain };
  // Review R4: "Turn on location" fits services off only, not a slow fix or an error.
  return { kind: 'denied', reason: servicesEnabled ? 'no_fix' : 'services_off', canAskAgain };
}

/** Stage 2 (D7): data for any subject; null when there is something to resolve. */
function dataGate(query: NowInputs['query'], snapshot: StationsSnapshot | null): NowState | null {
  if (query.data === undefined || snapshot === null) {
    return query.status === 'error' ? NO_DATA : { kind: 'loading' };
  }
  // Review R9: an empty feed is missing data, not "No monitor within 25 km".
  return snapshot.stations.length === 0 ? NO_DATA : null;
}

const NO_DATA: NowState = { kind: 'error', message: 'errors.noData' };

function finish(
  reading: PlaceReading,
  queryStatus: NowInputs['query']['status'],
  snapshot: StationsSnapshot,
): NowState {
  return {
    ...reading,
    offline: queryStatus === 'error',
    failedProviders: snapshot.failed,
    fetchedAt: snapshot.fetchedAt,
  };
}

/** Every Now state from its inputs (D7); useNowReading is this with memos. */
export function deriveNowState({ place, location, query, snapshot, now }: NowInputs): NowState {
  const subject = subjectOf(place, location);
  if (subject.kind !== 'target') return subject;
  const gate = dataGate(query, snapshot);
  if (gate !== null || snapshot === null) return gate ?? NO_DATA;
  return finish(
    readingAt(selectReading(subject.place, snapshot, subject.coords), now),
    query.status,
    snapshot,
  );
}

/**
 * The state Now renders: the selected place, else the current location. The
 * station pass runs once per data update, place and position; a clock tick
 * only re-ages it (D13, #67).
 */
export function useNowReading(): NowState {
  const { snapshot, query } = useStationsSnapshot();
  const location = useLocation();
  const place = usePlaces((s) => s.places.find((p) => p.key === s.selectedKey) ?? null);
  const now = useNow();
  const { status, coords, canAskAgain, locating, servicesEnabled } = location;
  const subject = useMemo(
    () => subjectOf(place, { status, coords, canAskAgain, locating, servicesEnabled }),
    [place, status, coords, canAskAgain, locating, servicesEnabled],
  );
  const { status: queryStatus, data } = query;
  const gate = subject.kind === 'target' ? dataGate({ status: queryStatus, data }, snapshot) : null;
  const ready = subject.kind === 'target' && gate === null;
  const targetPlace = subject.kind === 'target' ? subject.place : null;
  const targetCoords = subject.kind === 'target' ? subject.coords : null;
  const selection = useMemo(
    () => (ready && snapshot ? selectReading(targetPlace, snapshot, targetCoords) : null),
    [ready, snapshot, targetPlace, targetCoords],
  );
  return useMemo(() => {
    if (subject.kind !== 'target') return subject;
    if (gate !== null || selection === null || snapshot === null) return gate ?? NO_DATA;
    return finish(readingAt(selection, now), queryStatus, snapshot);
  }, [subject, gate, selection, snapshot, now, queryStatus]);
}
