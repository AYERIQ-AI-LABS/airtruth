import type { LatLon } from '@airtruth/aqi';

/** India's middle, for a first map with no fix and no place (Task 16, D9). */
export const INDIA = Object.freeze({ center: { lat: 22.6, lon: 79.0 }, zoom: 3.8 });
/** City zoom: a fix or a place opens on its neighbourhood's monitors. */
export const CITY_ZOOM = 10;

/** Where the map opens: the current fix, else the selected place, else India (D9). */
export function initialCamera(
  fix: LatLon | null,
  place: LatLon | null,
): { center: LatLon; zoom: number } {
  const at = fix ?? place;
  return at ? { center: { lat: at.lat, lon: at.lon }, zoom: CITY_ZOOM } : INDIA;
}
