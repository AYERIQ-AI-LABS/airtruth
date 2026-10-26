import { useMemo } from 'react';

import { useStationsSnapshot } from '../hooks/useNearest';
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

/**
 * The map's markers over the shared stations snapshot (#67, Task 16 D6): built once
 * per stations result, parameter and `useNow()` minute, so a pan, a sheet opening or
 * a theme change re-renders with the same collection object.
 */
export function useMapFeatures(param: MapParam): MapFeatures {
  const { snapshot } = useStationsSnapshot();
  const now = useNow();
  return useMemo(() => {
    if (snapshot === null) return EMPTY;
    const features = toFeatureCollection(snapshot.stations, param, now);
    const withValue = features.features.filter((f) => f.properties.value !== null).length;
    return { features, total: features.features.length, withValue };
  }, [snapshot, param, now]);
}
