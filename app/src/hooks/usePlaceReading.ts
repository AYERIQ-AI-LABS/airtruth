import { useMemo } from 'react';

import type { Place } from '../store/places';
import { useLocation } from './useLocation';
import { useStationsSnapshot } from './useNearest';
import { useNow } from './useNow';
import { readingAt, selectReading, type PlaceReading } from './useNowReading';

/**
 * One Places row's reading: a saved place, or the current location (`null`).
 * Null before any data, and for the current location without a fix.
 *
 * Every row reads the one cached snapshot (Task 13, D3). The monitor is picked
 * once per data update and position, and a minute tick only re-ages it (Task 15,
 * D14; #67). Only a station place (for its distance) and the current location
 * read the fix, so a new fix leaves point and city rows alone.
 */
export function usePlaceReading(place: Place | null): PlaceReading | null {
  const { snapshot } = useStationsSnapshot();
  const location = useLocation();
  const now = useNow();
  const coords = place === null || place.kind === 'station' ? location.coords : null;
  const selection = useMemo(() => {
    if (snapshot === null || (place === null && coords === null)) return null;
    return selectReading(place, snapshot, coords);
  }, [place, snapshot, coords]);
  return useMemo(() => (selection ? readingAt(selection, now) : null), [selection, now]);
}
