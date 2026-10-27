// The map's markers as GeoJSON, one engine-agnostic collection that both engines
// draw (ADR-2, Task 16 D3–D5). Values, bands and staleness come from @airtruth/aqi.
import {
  BAND_COLORS,
  bandFor,
  concentrationsOf,
  hasLocation,
  isStale,
  kindOf,
  subIndex,
  type Band,
  type ProviderId,
  type Station,
  type StationKind,
} from '@airtruth/aqi';
import type { Feature, FeatureCollection, Point } from 'geojson';

import { stationKey } from '../hooks/useNearest';

/** The parameter switch (spec §7.4): PM2.5 by default. */
export const MAP_PARAMS = ['pm25', 'pm10', 'no2', 'o3'] as const;
export type MapParam = (typeof MAP_PARAMS)[number];

export interface StationFeatureProps {
  /** stationKey(provider, id): ids repeat across networks (D3). */
  id: string;
  provider: ProviderId;
  name: string;
  /** The sub-index for the chosen parameter, or null without a usable value (D4). */
  value: number | null;
  band: Band | null;
  /** The band's colour, or NO_READING_COLOR. */
  color: string;
  kind: StationKind;
  stale: boolean;
  opacity: 1 | 0.4;
}

export type StationFeatures = FeatureCollection<Point, StationFeatureProps>;

/** A marker with no value for the parameter: grey, the same in both themes. */
export const NO_READING_COLOR = '#8a8f99';

/**
 * One Point per located station (spec §8), coloured by the parameter's sub-index from
 * the screened values (`concentrationsOf`, A7), so an implausible reading shows as no
 * reading rather than Severe. Stale (`isStale`, 2 h) is drawn at 40%. Stations with
 * no value for the parameter stay on the map, grey (D4).
 */
export function toFeatureCollection(
  stations: readonly Station[],
  param: MapParam,
  now: Date,
): StationFeatures {
  const features: Feature<Point, StationFeatureProps>[] = [];
  for (const s of stations) {
    if (!hasLocation(s)) continue;
    const raw = concentrationsOf(s)[param];
    const value = raw == null ? null : subIndex(param, raw);
    const band = value === null ? null : bandFor(value);
    const stale = isStale(s, now);
    const id = stationKey(s.provider, s.id);
    features.push({
      type: 'Feature',
      id,
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: {
        id,
        provider: s.provider,
        name: s.name,
        value,
        band,
        color: band === null ? NO_READING_COLOR : BAND_COLORS[band],
        kind: kindOf(s),
        stale,
        opacity: stale ? 0.4 : 1,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
