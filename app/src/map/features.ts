// The map's markers as GeoJSON, one engine-agnostic collection that both engines
// draw (ADR-2, Task 16 D3–D5). Values, bands and staleness come from @airtruth/aqi.
import type { Band, ProviderId, Station, StationKind } from '@airtruth/aqi';
import type { FeatureCollection, Point } from 'geojson';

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

export function toFeatureCollection(
  stations: readonly Station[],
  param: MapParam,
  now: Date,
): StationFeatures {
  void stations;
  void param;
  void now;
  return { type: 'FeatureCollection', features: [] };
}
