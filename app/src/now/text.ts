// The Now screen's sentences, built from NowState values (Task 14, D9, D20). Pure,
// so the screen stays a layout and the wording is tested through it.
import {
  kindOf,
  parseTimestamp,
  type AqiResult,
  type CityAverage,
  type Station,
} from '@airtruth/aqi';
import type { TFunction } from 'i18next';

import { ageText, clockText, distanceText } from '../format';

/** "412", or "500+" when capped. */
export const aqiNumber = (t: TFunction, aqi: AqiResult): string =>
  aqi.capped ? t('now.aqi.capped') : String(aqi.aqi);

export const bandName = (t: TFunction, aqi: AqiResult): string => t(`bands.${aqi.band}.name`);

/** "CRRI Mathura Road · reference station · 1.8 km · 14 min ago"; missing parts are left out. */
export function stationLine(
  t: TFunction,
  station: Station,
  distanceKm: number | null,
  ageMinutes: number | null,
): string {
  const parts = [station.name, t(`now.kind.${kindOf(station)}`)];
  if (distanceKm !== null) parts.push(distanceText(t, distanceKm));
  if (ageMinutes !== null) parts.push(ageText(t, ageMinutes, 'short'));
  return parts.join(t('now.separator'));
}

/** "AQI 412, Severe, from CRRI Mathura Road, 14 minutes ago" (Q5), ", partial reading" when incomplete. */
export function stationLabel(
  t: TFunction,
  aqi: AqiResult,
  station: Station,
  ageMinutes: number,
): string {
  const label = t('now.aqi.label', {
    aqi: aqiNumber(t, aqi),
    band: bandName(t, aqi),
    station: station.name,
    age: ageText(t, ageMinutes, 'long'),
  });
  return aqi.complete ? label : t('now.aqi.labelPartial', { label });
}

/** "AQI 338, Very Poor, average of 38 monitors in Delhi, 14 minutes ago". */
export function cityLabel(
  t: TFunction,
  average: CityAverage,
  city: string,
  ageMinutes: number | null,
): string {
  // `n`, not `count`: i18next's count needs Intl.PluralRules (D15); singular picked here.
  const label = t(average.count === 1 ? 'now.aqi.labelCityOne' : 'now.aqi.labelCity', {
    aqi: aqiNumber(t, average.aqi),
    band: bandName(t, average.aqi),
    n: average.count,
    city,
    age: ageText(t, ageMinutes, 'long'),
  });
  return average.aqi.complete ? label : t('now.aqi.labelPartial', { label });
}

/** "City average of 38 reporting monitors", singular for one. */
export const cityAverageText = (t: TFunction, count: number): string =>
  count === 1 ? t('now.city.averageOne') : t('now.city.average', { n: count });

/** "PM2.5 leads". */
export const leads = (t: TFunction, aqi: AqiResult): string =>
  t('now.aqi.leads', { pollutant: t(`pollutants.${aqi.dominant}.name`) });

/** When the station read, epoch ms; null when unreadable or in the future (never shown). */
export function readAt(station: Station, ageMinutes: number): number | null {
  if (!Number.isFinite(ageMinutes)) return null;
  return parseTimestamp(station.last_seen);
}

/** "as of 2:50 pm" or null. */
export function asOf(t: TFunction, station: Station, ageMinutes: number): string | null {
  const at = readAt(station, ageMinutes);
  return at === null ? null : t('now.aqi.asOf', { time: clockText(t, at) });
}

/**
 * A place row's screen-reader label: "Delhi, AQI 412, Severe", with ", 14 minutes ago"
 * when the age is known, or "Cottage, no reading".
 */
export function placeLabel(
  t: TFunction,
  name: string,
  aqi: AqiResult | null,
  ageMinutes?: number | null,
): string {
  if (!aqi) return t('now.place.labelNone', { name });
  const fields = { name, aqi: aqiNumber(t, aqi), band: bandName(t, aqi) };
  return ageMinutes === undefined
    ? t('now.place.label', fields)
    : t('now.place.labelAge', { ...fields, age: ageText(t, ageMinutes, 'long') });
}
