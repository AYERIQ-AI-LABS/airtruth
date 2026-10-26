// The Trend tab's words: times, AQI values and the best-window sentence (Task 17, D14, D15).
// Every key is a literal from en.json's `trend` block, so typed translation keys can check it.
import { dayPeriod, istClock, type Band, type BestWindow, type DayPeriod } from '@airtruth/aqi';
import type { TFunction } from 'i18next';

const BAND_NAMES = {
  good: 'trend.bands.good',
  satisfactory: 'trend.bands.satisfactory',
  moderate: 'trend.bands.moderate',
  poor: 'trend.bands.poor',
  very_poor: 'trend.bands.very_poor',
  severe: 'trend.bands.severe',
} as const satisfies Record<Band, string>;

const SHORT_BAND_NAMES = {
  good: 'trend.bandsShort.good',
  satisfactory: 'trend.bandsShort.satisfactory',
  moderate: 'trend.bandsShort.moderate',
  poor: 'trend.bandsShort.poor',
  very_poor: 'trend.bandsShort.very_poor',
  severe: 'trend.bandsShort.severe',
} as const satisfies Record<Band, string>;

const PERIODS = {
  morning: 'trend.periods.morning',
  early_afternoon: 'trend.periods.early_afternoon',
  afternoon: 'trend.periods.afternoon',
  evening: 'trend.periods.evening',
  night: 'trend.periods.night',
} as const satisfies Record<DayPeriod, string>;

/** The band's name, as the sentence and the scrub's accessibility value say it. */
export const bandName = (band: Band, t: TFunction): string => t(BAND_NAMES[band]);

/** The band's short name for a threshold label inside the chart ("V. Poor"). */
export const shortBandName = (band: Band, t: TFunction): string => t(SHORT_BAND_NAMES[band]);

/** "1 pm", "1:15 pm", "12 am": the IST wall clock (D4), minutes only when not zero. */
export function formatTime(at: Date, t: TFunction): string {
  const { hour, minute } = istClock(at);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const time = minute === 0 ? String(h12) : `${h12}:${String(minute).padStart(2, '0')}`;
  return hour < 12 ? t('trend.time.am', { time }) : t('trend.time.pm', { time });
}

/** An AQI as shown: "500+" when a pollutant is beyond the scale (`.claude/rules/app.md`). */
export function aqiText(point: { aqi: number; capped: boolean }, t: TFunction): string {
  return point.capped ? t('trend.capped') : String(point.aqi);
}

/**
 * The day's average: "500+" only when every reading is capped, since only then is the true
 * mean surely beyond the scale (as `cityAverage` decides `capped`); otherwise the number.
 */
export function averageText(
  points: readonly { capped: boolean }[],
  mean: number,
  t: TFunction,
): string {
  return points.length > 0 && points.every((p) => p.capped) ? t('trend.capped') : String(mean);
}

export interface WindowCopy {
  /** "Best window today" or "Best window yesterday" (D6). */
  title: string;
  /** "1 pm to 4 pm", shown bold. */
  span: string;
  /** The rest of the sentence, starting with ", when it dipped to …". */
  rest: string;
}

/**
 * The best-window card: "{start} to {end}, when it dipped to {band}. It climbs sharply after
 * {climb}. Plan outdoor time for {period}." The climb sentence is left out when nothing
 * climbs. The title names the IST day of the start: the data is a rolling 24 hours (D6).
 */
export function windowCopy(
  window: BestWindow,
  climb: Date | null,
  now: Date,
  t: TFunction,
): WindowCopy {
  // A start ahead of now (clock skew) counts as today.
  const today = istClock(window.start).day >= istClock(now).day;
  const parts = [t('trend.window.dipped', { band: bandName(window.band, t) })];
  if (climb !== null) parts.push(t('trend.window.climb', { time: formatTime(climb, t) }));
  parts.push(t('trend.window.plan', { period: t(PERIODS[dayPeriod(window.start)]) }));
  return {
    title: today ? t('trend.window.titleToday') : t('trend.window.titleYesterday'),
    span: t('trend.window.span', {
      start: formatTime(window.start, t),
      end: formatTime(window.end, t),
    }),
    rest: parts.join(' '),
  };
}
