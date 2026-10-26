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
      /**
       * The position the reading is for: the current location, a point place, or a
       * station place's station (its saved position if the feed lost it). The stale
       * alternative is measured from here (D15).
       */
      at: LatLon;
      /** From the user for a station place (null without location), else from `at`. */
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
      /** As on `reading`. */
      at: LatLon;
      distanceKm: number | null;
      /** Infinity for a future or unreadable last_seen: never render it. */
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
    const located = s !== null && hasLocation(s);
    // The reading is for the station (its saved position if the feed lost it);
    // the header's distance is the user's to it.
    const at = located ? { lat: s.lat, lon: s.lon } : { lat: place.lat, lon: place.lon };
    const distanceKm = coords ? haversineKm(coords, at) : null;
    const aqi = s ? computeAqi(concentrationsOf(s)) : null;
    if (s === null || aqi === null) {
      return { kind: 'no_reading', place, station: s, at, distanceKm };
    }
    return {
      kind: 'reading',
      place,
      station: s,
      stationKind: kindOf(s),
      at,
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
  // deriveNowState never asks without a place or a position.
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
  queryStatus: 'pending' | 'error' | 'success';
  /** The snapshot of the query's data; null before any data. */
  snapshot: StationsSnapshot | null;
  now: Date;
}

/** The states that end stage 1: Now is not about any place yet. */
type NoSubject = Extract<NowState, { kind: 'loading' | 'denied' }>;
type Subject = { kind: 'target'; place: Place | null; coords: LatLon | null } | NoSubject;

// Shared constants, so a state that did not change is the same object.
const LOADING: Extract<NowState, { kind: 'loading' }> = { kind: 'loading' };
const NO_DATA: NowState = { kind: 'error', message: 'errors.noData' };

/** Why the current location cannot be used, or null when it can (Task 14, D10). */
export function locationIssue(
  location: Pick<LocationSnapshot, 'status' | 'servicesEnabled'>,
): 'denied' | 'services_off' | 'no_fix' | null {
  if (location.status === 'denied') return 'denied';
  // "Turn on location" fits services off only, not a slow fix or a platform error.
  if (location.status === 'unavailable')
    return location.servicesEnabled ? 'no_fix' : 'services_off';
  return null;
}

/** Stage 1 (D7): what Now is about — a selected place, else the current location. */
function subjectOf(place: Place | null, location: LocationSnapshot): Subject {
  // Only a station place uses the user's position (for its distance); point and
  // city places ignore it, so a new fix does not re-resolve them.
  if (place) {
    return { kind: 'target', place, coords: place.kind === 'station' ? location.coords : null };
  }
  const { status, coords, canAskAgain, locating, servicesEnabled } = location;
  // A position keeps showing through a refresh or a re-ask; only a first fix is loading.
  if (coords && (status === 'granted' || status === 'asking')) {
    return { kind: 'target', place: null, coords };
  }
  if (status === 'idle' || status === 'asking' || (status === 'granted' && locating)) {
    return LOADING;
  }
  // What is left is denied or unavailable; a granted state with no fix and none in
  // flight reads as no_fix.
  return {
    kind: 'denied',
    reason: locationIssue({ status, servicesEnabled }) ?? 'no_fix',
    canAskAgain,
  };
}

/** The outcome of stages 1 and 2: a finished state, or a target to resolve on a snapshot. */
type Staged =
  | { done: NowState }
  | { done: null; place: Place | null; coords: LatLon | null; snapshot: StationsSnapshot };

/** Stage 2 (D7): data for any subject. The query status matters only without data. */
function stage(
  subject: Subject,
  queryStatus: NowInputs['queryStatus'],
  snapshot: StationsSnapshot | null,
): Staged {
  if (subject.kind !== 'target') return { done: subject };
  if (snapshot === null) return { done: queryStatus === 'error' ? NO_DATA : LOADING };
  // An empty feed is missing data, not "No monitor within 25 km".
  if (snapshot.stations.length === 0) return { done: NO_DATA };
  return { done: null, place: subject.place, coords: subject.coords, snapshot };
}

/** A finished state, or the selection to age (the station pass, D13). */
type Prepared =
  { done: NowState } | { done: null; selection: Selection; snapshot: StationsSnapshot };

function prepare(staged: Staged): Prepared {
  if (staged.done !== null) return staged;
  return {
    done: null,
    selection: selectReading(staged.place, staged.snapshot, staged.coords),
    snapshot: staged.snapshot,
  };
}

/** Stage 3: the reading aged against `now`, with the query's state. */
function compose(prepared: Prepared, now: Date, queryStatus: NowInputs['queryStatus']): NowState {
  if (prepared.done !== null) return prepared.done;
  return {
    ...readingAt(prepared.selection, now),
    offline: queryStatus === 'error',
    failedProviders: prepared.snapshot.failed,
    fetchedAt: prepared.snapshot.fetchedAt,
  };
}

/** Every Now state from its inputs (D7). useNowReading runs the same stages with memos. */
export function deriveNowState({
  place,
  location,
  queryStatus,
  snapshot,
  now,
}: NowInputs): NowState {
  return compose(
    prepare(stage(subjectOf(place, location), queryStatus, snapshot)),
    now,
    queryStatus,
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
  // Stage 1 is keyed on what the subject reads: the current location reads all of
  // the location, a station place only its coords, a point or city place nothing.
  // So neither a new fix nor a locate starting re-resolves a point or city place.
  const own = place === null;
  const coords = own || place.kind === 'station' ? location.coords : null;
  const status = own ? location.status : 'granted';
  const canAskAgain = own ? location.canAskAgain : true;
  const locating = own ? location.locating : false;
  const servicesEnabled = own ? location.servicesEnabled : true;
  const subject = useMemo(
    () => subjectOf(place, { status, coords, canAskAgain, locating, servicesEnabled }),
    [place, status, coords, canAskAgain, locating, servicesEnabled],
  );
  const queryStatus = query.status;
  // With data, stage 2 ignores the status, so a refetch error re-runs no station pass.
  const gateStatus = snapshot === null ? queryStatus : 'success';
  const staged = useMemo(
    () => stage(subject, gateStatus, snapshot),
    [subject, gateStatus, snapshot],
  );
  const prepared = useMemo(() => prepare(staged), [staged]);
  return useMemo(() => compose(prepared, now, queryStatus), [prepared, now, queryStatus]);
}
