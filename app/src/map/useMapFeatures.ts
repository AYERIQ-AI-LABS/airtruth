import { hasLocation, isStale, type Station } from '@airtruth/aqi';
import { useMemo } from 'react';

import { useStationsSnapshot, type StationsSnapshot } from '../hooks/useNearest';
import { useNow } from '../hooks/useNow';
import { toFeatureCollection, type MapParam, type StationFeatures } from './features';

export interface MapFeatures {
  features: StationFeatures;
  /** Located stations on the map. */
  total: number;
  /** Of those, the ones with a value for the parameter. */
  withValue: number;
}

const EMPTY: MapFeatures = Object.freeze({
  features: Object.freeze({ type: 'FeatureCollection', features: [] }) as StationFeatures,
  total: 0,
  withValue: 0,
});

/** Which located stations are stale at `now`, one character each, in feature order. */
function staleSignature(stations: readonly Station[], now: Date): string {
  let signature = '';
  for (const s of stations) if (hasLocation(s)) signature += isStale(s, now) ? '1' : '0';
  return signature;
}

// One entry per stations result and parameter, with the stale state it was built for.
const built = new WeakMap<StationsSnapshot, Map<MapParam, { stale: string; value: MapFeatures }>>();

/**
 * The collection for this snapshot and parameter, rebuilt only when a marker's stale
 * state changed since it was built. A minute tick that fades nobody returns the same
 * object, so the engine re-sends nothing to native (review pass 1, M1).
 */
function featuresFor(snapshot: StationsSnapshot, param: MapParam, now: Date): MapFeatures {
  const stale = staleSignature(snapshot.stations, now);
  let byParam = built.get(snapshot);
  if (!byParam) {
    byParam = new Map();
    built.set(snapshot, byParam);
  }
  const hit = byParam.get(param);
  if (hit && hit.stale === stale) return hit.value;
  const features = toFeatureCollection(snapshot.stations, param, now);
  const withValue = features.features.filter((f) => f.properties.value !== null).length;
  const value = { features, total: features.features.length, withValue };
  byParam.set(param, { stale, value });
  return value;
}

/**
 * The map's markers over the shared stations snapshot (#67, Task 16 D6): built once
 * per stations result and parameter, and again on a `useNow()` minute only when a
 * station crossed the stale line, so a pan, a sheet opening, a theme change or a
 * quiet minute keeps the same collection object.
 */
export function useMapFeatures(param: MapParam): MapFeatures {
  const { snapshot } = useStationsSnapshot();
  const now = useNow();
  return useMemo(
    () => (snapshot === null ? EMPTY : featuresFor(snapshot, param, now)),
    [snapshot, param, now],
  );
}
