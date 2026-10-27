// Display text for numbers on the Now screen (Task 14, D1, D14–D16). No domain rule
// lives here: ages, distances and values come from @airtruth/aqi and NowState.
import { istClock, type Pollutant } from '@airtruth/aqi';
import type { TFunction } from 'i18next';

const HOUR = 60;
const DAY = 24 * HOUR;

/** "2 h 40 min" or "2 hours 40 minutes"; `rest` 0 leaves the second part out. */
function duration(t: TFunction, minutes: number, style: 'short' | 'long'): string {
  const unit = (n: number, kind: 'minute' | 'hour' | 'day') => {
    if (style === 'short') {
      return t(`age.short.${kind}s`, { n });
    }
    // Singular or plural picked here, not by i18next's `count`, which needs
    // Intl.PluralRules (Task 14, D15).
    return n === 1 ? t(`age.long.${kind}`) : t(`age.long.${kind}s`, { n });
  };
  const pair = (first: string, second: string) => t(`age.${style}.pair`, { first, second });
  if (minutes < HOUR) return unit(minutes, 'minute');
  if (minutes < DAY) {
    const h = Math.floor(minutes / HOUR);
    const m = minutes % HOUR;
    return m === 0 ? unit(h, 'hour') : pair(unit(h, 'hour'), unit(m, 'minute'));
  }
  return unit(Math.floor(minutes / DAY), 'day');
}

/**
 * "14 min ago" (short, on screen) or "14 minutes ago" (long, for screen readers),
 * floored to the minute. Anything not a finite, non-negative number, such as the
 * Infinity of a future-dated reading, is "time unclear": never a number (Task 13).
 */
export function ageText(t: TFunction, minutes: number | null, style: 'short' | 'long'): string {
  const text = (() => {
    if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return t('age.unknown');
    const whole = Math.floor(minutes);
    if (whole < 1) return t('age.justNow');
    return t('age.ago', { duration: duration(t, whole, style) });
  })();
  return style === 'short' ? unbroken(text) : text;
}

/**
 * The visible forms keep together: at the largest font a line breaks between the
 * parts of a detail line (" · "), never inside "1 h 42 min ago" or "19 km" (Task 15
 * device check, F5). Screen-reader forms keep plain spaces.
 */
export const unbroken = (text: string) => text.replace(/ /g, ' ');

/** "1.8 km" under 10 km (at least 0.1), else whole kilometres: "96 km". */
export function distanceText(t: TFunction, km: number): string {
  const tenths = Math.max(0.1, Math.round(km * 10) / 10);
  const value = tenths < 10 ? tenths.toFixed(1) : String(Math.round(km));
  return unbroken(t('format.km', { value }));
}

/**
 * "7:14 am": the IST wall clock whatever zone the phone is in, as Trend shows it
 * (Task 17 D4, Task 14 D16). No Intl, so nothing depends on Hermes' ICU.
 */
export function clockText(t: TFunction, ms: number): string {
  const { hour, minute } = istClock(new Date(ms));
  return hourMinuteText(t, hour, minute);
}

/** "7:30 am" for a 24-hour hour and minute; 12 for noon and midnight. */
export function hourMinuteText(t: TFunction, hour: number, minute: number): string {
  const time = `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, '0')}`;
  return hour < 12 ? t('format.am', { time }) : t('format.pm', { time });
}

/** The digest time "HH:MM" in the phone's own clock, as the registration's tz (Task 18, D19). */
export function digestTimeText(t: TFunction, hhmm: string): string {
  const [hour = 0, minute = 0] = hhmm.split(':').map(Number);
  return hourMinuteText(t, hour, minute);
}

/** "296 µg/m³"; CO, in mg/m³, keeps one decimal. */
export function concentrationText(t: TFunction, pollutant: Pollutant, value: number): string {
  const shown = pollutant === 'co' ? value.toFixed(1) : String(Math.round(value));
  return t('pollutants.value', { value: shown, unit: t(`pollutants.${pollutant}.unit`) });
}

/** "A", "A and B", "A, B and C". */
export function listText(t: TFunction, items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  const last = items[items.length - 1] ?? '';
  if (items.length === 2) return t('format.listTwo', { first: items[0], second: last });
  return t('format.listMore', {
    rest: items.slice(0, -1).join(t('format.listSeparator')),
    last,
  });
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
] as const;

/** "Wed 16 Dec": the IST calendar day, as clockText gives the IST clock (Task 20, D3). No Intl. */
export function dateText(t: TFunction, ms: number): string {
  const { day } = istClock(new Date(ms));
  // istClock's day counts IST days since 1 January 1970, which was a Thursday.
  const weekday = WEEKDAYS[(((day + 4) % 7) + 7) % 7] ?? 'sun';
  const date = new Date(day * DAY_MS);
  return t('format.date', {
    weekday: t(`format.weekdays.${weekday}`),
    day: date.getUTCDate(),
    month: t(`format.months.${MONTHS[date.getUTCMonth()] ?? 'jan'}`),
  });
}

/** "Wed 16 Dec, 7:40 am" in IST: the share card's reading time. */
export function dateTimeText(t: TFunction, ms: number): string {
  return t('format.dateTime', { date: dateText(t, ms), time: clockText(t, ms) });
}
