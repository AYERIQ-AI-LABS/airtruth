// A place row's words, from a PlaceReading (Task 15, D10, D12). Pure, like
// src/now/text.ts; the Now place picker and the Places tab share the summary.
import type { AqiResult } from '@airtruth/aqi';
import type { TFunction } from 'i18next';

import { ageText, distanceText } from '../format';
import type { PlaceReading } from '../hooks/useNowReading';
import { bandName, placeLabel } from '../now/text';

export interface PlaceSummary {
  /** The AQI the band square shows; null for no reading, no monitor or no city reading. */
  aqi: AqiResult | null;
  /** The reading's age when there is an AQI; null otherwise. */
  ageMinutes: number | null;
  /** The monitor's name, when one is chosen. */
  monitor: string | null;
}

export function placeSummary(r: PlaceReading): PlaceSummary {
  switch (r.kind) {
    case 'reading':
      return { aqi: r.aqi, ageMinutes: r.ageMinutes, monitor: r.station.name };
    case 'city':
      return r.average
        ? { aqi: r.average.aqi, ageMinutes: r.ageMinutes, monitor: null }
        : { aqi: null, ageMinutes: null, monitor: null };
    case 'no_reading':
      return { aqi: null, ageMinutes: null, monitor: r.station?.name ?? null };
    case 'no_monitor':
      return { aqi: null, ageMinutes: null, monitor: null };
  }
}

/**
 * "Home · Lajpat Nagar" for the current location and a point, whose monitor is
 * chosen for them (the mockup); a station or city place is its own name.
 */
export function placeTitle(t: TFunction, name: string, r: PlaceReading | null): string {
  if (r === null || (r.place !== null && r.place.kind !== 'point')) return name;
  const { monitor } = placeSummary(r);
  return monitor === null ? name : t('places.withMonitor', { name, monitor });
}

/** "Severe · 1.8 km · 14 min ago", "City average · Poor · 9 min ago", "No reading", … */
export function placeDetail(t: TFunction, r: PlaceReading): string {
  const join = (parts: string[]) => parts.join(t('now.separator'));
  switch (r.kind) {
    case 'reading': {
      const parts = [bandName(t, r.aqi)];
      if (r.distanceKm !== null) parts.push(distanceText(t, r.distanceKm));
      parts.push(ageText(t, r.ageMinutes, 'short'));
      if (r.stale) parts.push(t('places.mayBeDown'));
      return join(parts);
    }
    case 'city':
      return r.average
        ? join([
            t('places.cityAverage'),
            bandName(t, r.average.aqi),
            ageText(t, r.ageMinutes, 'short'),
          ])
        : t('now.city.noReading');
    case 'no_reading':
      return t('now.place.noReading');
    case 'no_monitor':
      return t('places.noMonitor');
  }
}

/**
 * "Home, AQI 412, Severe, 14 minutes ago, alerts on" (D10): Task 14's place label,
 * then the alerts state for a saved place (`alerts` undefined for the current location).
 */
export function placeRowLabel(
  t: TFunction,
  name: string,
  r: PlaceReading | null,
  alerts?: boolean,
): string {
  const summary = r ? placeSummary(r) : null;
  const label = summary?.aqi
    ? placeLabel(t, name, summary.aqi, summary.ageMinutes)
    : placeLabel(t, name, null);
  if (alerts === undefined) return label;
  return t('places.withAlerts', {
    label,
    alerts: t(alerts ? 'places.alertsOn' : 'places.alertsOff'),
  });
}
