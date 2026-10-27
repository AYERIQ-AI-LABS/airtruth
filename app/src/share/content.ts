// What the share card and the copied text say (Task 20, D2–D6, D13). Pure, so every
// rule is tested without a screen. No domain rule lives here: the AQI, the band and
// the advice come from @airtruth/aqi through NowState.
import {
  computeAqi,
  concentrationsOf,
  getAdvice,
  parseTimestamp,
  type AqiResult,
  type Band,
  type Station,
} from '@airtruth/aqi';
import type { TFunction } from 'i18next';

import type { ProviderInfo } from '../api/providers';
import { dateTimeText } from '../format';
import type { NowState } from '../hooks/useNowReading';
import { aqiNumber, bandName, readAt } from '../now/text';

export interface ShareContent {
  /** "CRRI Mathura Road, Delhi" or "Delhi (city average)"; never the user's label (D2). */
  name: string;
  /** "Wed 16 Dec, 7:40 am" in IST: when the monitor read, not when the app fetched (D3). */
  when: string;
  /** "412", or "500+" when capped. */
  aqi: string;
  band: Band;
  bandName: string;
  partial: boolean;
  /** The general outdoors advice's first sentence (D4). */
  headline: string;
  /** "OAQ, CPCB": the footer's data line without its "Data:" (D6). */
  networks: string;
  /** The copied text (D5). */
  text: string;
}

/** The text up to and including the first full stop that ends a sentence (D4). */
export function firstSentence(s: string): string {
  const end = s.search(/\.(\s|$)/);
  return end === -1 ? s : s.slice(0, end + 1);
}

/** The station's own name, with its city unless the name already has it (D2). */
function stationName(s: Station): string {
  const city = s.city.trim();
  if (city === '' || s.name.toLowerCase().includes(city.toLowerCase())) return s.name;
  return `${s.name}, ${city}`;
}

interface Subject {
  /** A station's name, or the city's for an average. */
  station: Station | null;
  city: string;
  result: AqiResult;
  /** When it read, epoch ms. */
  at: number;
  /** The stations behind the number. */
  stations: readonly Station[];
}

/** What a share is about, or null when there is nothing honest to share. */
function subject(state: NowState): Subject | null {
  if (state.kind === 'reading') {
    const at = readAt(state.station, state.ageMinutes);
    if (at === null) return null;
    const { station } = state;
    return { station, city: station.city, result: state.aqi, at, stations: [station] };
  }
  if (state.kind === 'city' && state.average !== null && state.group !== null) {
    // The stations in the average, the filter cityAverage uses (D6).
    const stations = state.group.stations.filter((s) => computeAqi(concentrationsOf(s)) !== null);
    const times = stations
      .map((s) => parseTimestamp(s.last_seen))
      .filter((ms): ms is number => ms !== null);
    if (times.length === 0) return null;
    // The oldest member's time, matching the age Now shows (Task 13, D14).
    return {
      station: null,
      city: state.city,
      result: state.average.aqi,
      at: Math.min(...times),
      stations,
    };
  }
  return null;
}

/** Whether `state` has a reading the share card can name honestly (D13). */
export function canShare(state: NowState): boolean {
  return subject(state) !== null;
}

export function shareContent(
  t: TFunction,
  state: NowState,
  providers: readonly ProviderInfo[],
): ShareContent | null {
  const found = subject(state);
  if (found === null) return null;
  const { result, at, stations } = found;
  const name = found.station
    ? stationName(found.station)
    : t('share.cityName', { city: found.city });
  const used = new Set(stations.map((s) => s.provider));
  const networks = ['OAQ', ...providers.filter((p) => used.has(p.id)).map((p) => p.name)].join(
    t('format.listSeparator'),
  );
  const band = bandName(t, result);
  const partial = !result.complete;
  const when = dateTimeText(t, at);
  const headline = firstSentence(getAdvice(result.band, 'general').outdoors);
  return {
    name,
    when,
    aqi: aqiNumber(t, result),
    band: result.band,
    bandName: band,
    partial,
    headline,
    networks,
    text: t('share.text', {
      name,
      aqi: aqiNumber(t, result),
      band: partial ? t('share.bandPartial', { band }) : band,
      when,
      headline,
    }),
  };
}
