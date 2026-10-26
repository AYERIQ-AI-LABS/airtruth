import {
  cityGroups,
  hasLocation,
  isReporting,
  isStale,
  nearestStation,
  NOW_STALE_MINUTES,
  type CityGroup,
  type LatLon,
  type Nearest,
  type ProviderId,
  type Station,
} from '@airtruth/aqi';
import type { UseQueryResult } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useAllStations } from '../api/queries';
import type { StationsResult } from '../api/stations';
import { useNow } from './useNow';

/** One stations result, prepared once for every consumer (Task 13, D3). */
export interface StationsSnapshot {
  stations: readonly Station[];
  /** new Date(fetchedAt): which monitor a place gets is decided as of this (D2). */
  asOf: Date;
  /** cityGroups(stations, asOf) with the default accept. */
  groups: readonly CityGroup[];
  /** Keyed by stationKey(provider, id). */
  byId: ReadonlyMap<string, Station>;
  failed: readonly ProviderId[];
  fetchedAt: number;
}

export const stationKey = (provider: ProviderId, id: string): string => `${provider}:${id}`;

// Keyed on the result object, so Now, every Places row and Search share one
// cityGroups pass per data update (#67, review R1). TanStack keeps the same
// object until the data changes.
const snapshots = new WeakMap<StationsResult, StationsSnapshot>();

export function snapshotOf(result: StationsResult): StationsSnapshot {
  const cached = snapshots.get(result);
  if (cached) return cached;
  const asOf = new Date(result.fetchedAt);
  const byId = new Map<string, Station>();
  for (const s of result.stations) byId.set(stationKey(s.provider, s.id), s);
  const snapshot: StationsSnapshot = {
    stations: result.stations,
    asOf,
    groups: cityGroups(result.stations, asOf),
    byId,
    failed: result.failed,
    fetchedAt: result.fetchedAt,
  };
  snapshots.set(result, snapshot);
  return snapshot;
}

/** The shared snapshot of the stations query, or null before any data. */
export function useStationsSnapshot(): {
  snapshot: StationsSnapshot | null;
  query: UseQueryResult<StationsResult>;
} {
  const query = useAllStations();
  return { snapshot: query.data ? snapshotOf(query.data) : null, query };
}

/**
 * The closest monitor other than `station` that is live now: under 90 minutes
 * old and reporting, within 25 km of `at`. Measured with the live clock, not
 * the snapshot's, since it is offered as live (D15).
 */
export function staleAlternative(
  snapshot: StationsSnapshot,
  station: Station,
  at: LatLon,
  now: Date,
): Nearest | null {
  return nearestStation(snapshot.stations, at, now, {
    accept: (s, n) =>
      !(s.provider === station.provider && s.id === station.id) &&
      // Reporting, and under 90 minutes rather than 120, so a monitor about to go
      // stale is never offered as the live one (review 1, N20).
      !isStale(s, n, NOW_STALE_MINUTES) &&
      isReporting(s, n),
  });
}

/**
 * The "Nearest live monitor" for a stale reading; null when the station is not
 * stale. A null `at` (a station place with location off) measures from the
 * station itself (review R2).
 */
export function useStaleAlternative(station: Station | null, at: LatLon | null): Nearest | null {
  const { snapshot } = useStationsSnapshot();
  const now = useNow();
  return useMemo(() => {
    if (snapshot === null || station === null || !isStale(station, now, NOW_STALE_MINUTES)) {
      return null;
    }
    const from = at ?? (hasLocation(station) ? { lat: station.lat, lon: station.lon } : null);
    return from === null ? null : staleAlternative(snapshot, station, from, now);
  }, [snapshot, station, at, now]);
}
