import type { ComponentType } from 'react';

import { MapLibreMap } from './MapLibreMap';
import type { MapEngine, MapProps } from './MapProvider';

/** The engines this build ships; Task 16b adds Google (Task 16, D10). */
export const ENGINES: Partial<Record<MapEngine, ComponentType<MapProps>>> = {
  maplibre: MapLibreMap,
};
