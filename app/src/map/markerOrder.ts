// Which marker is on top, as MapLibre draws it and as a tap picks it (Task 16, D7;
// round 2, A; round 3, 1). The layer expression and the JS formula live together so
// they cannot drift; markerOrder.test.ts evaluates the expression with the style spec.
import type { StationFeatureProps } from './features';

/** Fresh above stale, the worse sub-index above the better, no value lowest. */
export const SORT_KEY_EXPRESSION = [
  '-',
  ['coalesce', ['get', 'value'], -1],
  ['case', ['get', 'stale'], 1000, 0],
] as const;

/** The same order as SORT_KEY_EXPRESSION, for one feature's properties. */
export function sortKey(p: Pick<StationFeatureProps, 'value' | 'stale'>): number {
  return (p.value ?? -1) - (p.stale ? 1000 : 0);
}

export interface PressedFeature {
  geometry: { type: string; coordinates?: unknown };
  properties: Record<string, unknown> | null;
}

/**
 * The station a tap meant, among the features MapLibre returned for the hitbox (in
 * no particular order): the one nearest the tap, and of equally near ones the one
 * drawn on top. Null when none is a station.
 */
export function pickStation(
  features: readonly PressedFeature[],
  at: readonly [number, number],
): PressedFeature | null {
  // Squared distance on a local plane, longitude shrunk by the latitude: the order of
  // screen distances at the small spans a hitbox covers.
  const shrink = Math.cos((at[1] * Math.PI) / 180);
  let best: PressedFeature | null = null;
  let bestDistance = Infinity;
  let bestKey = -Infinity;
  for (const f of features) {
    const p = f.properties;
    if (f.geometry.type !== 'Point' || !p || typeof p.id !== 'string') continue;
    const [lon, lat] = f.geometry.coordinates as [number, number];
    const distance = ((lon - at[0]) * shrink) ** 2 + (lat - at[1]) ** 2;
    const key = sortKey({
      value: typeof p.value === 'number' ? p.value : null,
      stale: p.stale === true,
    });
    if (distance < bestDistance || (distance === bestDistance && key > bestKey)) {
      best = f;
      bestDistance = distance;
      bestKey = key;
    }
  }
  return best;
}
