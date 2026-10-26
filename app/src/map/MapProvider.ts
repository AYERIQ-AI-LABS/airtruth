// The one place the map engine is chosen (plan Tasks 16 and 16b; app rules). Both
// engines draw the same StationFeatures, so markers, colours and stale opacity match.
import type { LatLon, MapEngine } from '@airtruth/aqi';

import { extra as expoExtra } from '../platform/constants';
import type { ThemeName } from '../theme/tokens';
import type { StationFeatures } from './features';

export type { MapEngine } from '@airtruth/aqi';

/** What every engine component takes (ADR-2, Task 16). */
export interface MapProps {
  features: StationFeatures;
  theme: ThemeName;
  /** The one-shot fix from useLocation, never a live feed (#64); null draws no dot. */
  userLocation: LatLon | null;
  initialCenter: LatLon;
  initialZoom: number;
  /** The feature id: stationKey(provider, id) (Task 16, D3). */
  onPressStation(id: string): void;
}

/** Google only when the build has a key (`extra.googleMapsEnabled`, Task 16b); MapLibre always. */
export function availableEngines(extra: Record<string, unknown> = expoExtra): MapEngine[] {
  return extra.googleMapsEnabled === true ? ['google', 'maplibre'] : ['maplibre'];
}

/** Google when the build offers it, else MapLibre (ADR-2). */
export function defaultEngine(available: MapEngine[] = availableEngines()): MapEngine {
  return available[0] ?? 'maplibre';
}

/**
 * The engine to draw: the user's setting or the remote default when this build
 * has it, else the default (Task 11b D20, Task 16 D10).
 */
export function resolveEngine(
  preferred: MapEngine | undefined,
  available: MapEngine[] = availableEngines(),
): MapEngine {
  return preferred !== undefined && available.includes(preferred)
    ? preferred
    : defaultEngine(available);
}

/** City zoom: the first view of a fix or a place, and where clustering stops (I1). */
export const CITY_ZOOM = 10;
/** Clusters form only below city zoom (spec §7.4); Task 16b's supercluster `maxZoom` too. */
export const CLUSTER_MAX_ZOOM = CITY_ZOOM - 1;
/** The cluster radius in pixels, the same for both engines. */
export const CLUSTER_RADIUS = 40;
