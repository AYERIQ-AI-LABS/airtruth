// Last24h builders for the Trend tests (Task 17).
import type { Last24h } from '../src/api/schemas';

const MIN = 60_000;

/** The instant `hhmm` IST on `date`. */
export const ist = (hhmm: string, date = '2026-10-23') => new Date(`${date}T${hhmm}:00+05:30`);

/** An ISO time with +05:30, as `last24h.json` writes it. */
export function istStamp(ms: number): string {
  return new Date(ms + 330 * MIN).toISOString().replace('.000Z', '+05:30');
}

/** A last24h file with only a PM2.5 column, one row per `[time, pm25]`. */
export function last24h(rows: readonly (readonly [Date, number | null])[], id = '103'): Last24h {
  return {
    meta: {
      id,
      name: 'CRRI Mathura Road, Delhi - IITM',
      city: 'Delhi',
      columns: ['timestamp_ist', 'pm25'],
      parameters: { pm25: { label: 'PM2.5', unit: 'µg/m³' } },
    },
    data: rows.map(([t, v]) => [istStamp(t.getTime()), v] as [string, number | null]),
  };
}

/** PM2.5 185 is AQI 350 (Very Poor); 75 is AQI 149 (Moderate). */
export const PM_VERY_POOR = 185;
export const PM_MODERATE = 75;

/**
 * The plan's fixture: 96 readings, 00:00 to 23:45 IST on 23 October, Very Poor except a
 * Moderate dip from 13:00 to 16:00. Its best window is 13:00-16:00 and it climbs at 16:15.
 */
export function dipDay(date = '2026-10-23'): Last24h {
  const start = ist('00:00', date).getTime();
  return last24h(
    Array.from({ length: 96 }, (_, i) => {
      const minutes = i * 15;
      const inDip = minutes >= 13 * 60 && minutes <= 16 * 60;
      return [new Date(start + minutes * MIN), inDip ? PM_MODERATE : PM_VERY_POOR] as const;
    }),
  );
}

/** Ten minutes before midnight IST on 23 October: every reading of `dipDay()` is recent. */
export const DIP_NOW = ist('23:50');
