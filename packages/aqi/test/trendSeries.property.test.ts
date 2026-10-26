import fc from 'fast-check';
import { expect, test } from 'vitest';
import { dayPeriod, istClock, pointsFromRows, trendDay, type DayPeriod } from '../src';

const MINUTE = 60_000;
const now = new Date('2026-10-24T09:00:00+05:30');

/** The D5 table, written out independently of the implementation. */
function expected(hour: number): DayPeriod {
  if (hour >= 5 && hour <= 11) return 'morning';
  if (hour >= 12 && hour <= 13) return 'early_afternoon';
  if (hour >= 14 && hour <= 16) return 'afternoon';
  if (hour >= 17 && hour <= 20) return 'evening';
  return 'night';
}

const anyInstant = fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) });

test('dayPeriod follows the IST hour for any instant', () => {
  fc.assert(
    fc.property(anyInstant, (ms) => {
      const t = new Date(ms);
      const istHour = new Date(ms + 330 * MINUTE).getUTCHours();
      expect(istClock(t).hour).toBe(istHour);
      expect(dayPeriod(t)).toBe(expected(istHour));
    }),
  );
});

test('istClock: day increases by one at each IST midnight and minute is in 0..59', () => {
  fc.assert(
    fc.property(anyInstant, (ms) => {
      const c = istClock(new Date(ms));
      expect(c.minute).toBeGreaterThanOrEqual(0);
      expect(c.minute).toBeLessThan(60);
      const minutesIntoDay = c.hour * 60 + c.minute;
      // One minute before this IST midnight is the previous day.
      const midnight = ms - minutesIntoDay * MINUTE - (ms % MINUTE);
      expect(istClock(new Date(midnight)).day).toBe(c.day);
      expect(istClock(new Date(midnight - MINUTE)).day).toBe(c.day - 1);
    }),
  );
});

const value = fc.oneof(
  fc.constant(null),
  fc.double({ min: -50, max: 3000, noNaN: true }),
  fc.constantFrom(Number.POSITIVE_INFINITY, Number.NaN),
);
const columnSet = fc.shuffledSubarray(['pm25', 'pm10', 'no2', 'so2', 'co', 'o3', 'nh3', 'temp'], {
  minLength: 1,
});
const time = fc.oneof(
  fc
    .integer({ min: -2 * 96, max: 96 })
    .map((k) => new Date(now.getTime() + k * 15 * MINUTE).toISOString()),
  fc.constantFrom('garbage', '', '2026-10-24T09:00:00'),
);

test('pointsFromRows never yields a bad AQI or more points than rows', () => {
  fc.assert(
    fc.property(
      columnSet.chain((cols) =>
        fc.tuple(
          fc.constant(cols),
          fc.array(
            fc.tuple(time, fc.array(value, { minLength: cols.length, maxLength: cols.length })),
            { maxLength: 40 },
          ),
        ),
      ),
      ([cols, raw]) => {
        const rows = raw.map(([t, vs]) => [t, ...vs] as [string, ...(number | null)[]]);
        const points = pointsFromRows(['timestamp_ist', ...cols], rows);
        expect(points.length).toBeLessThanOrEqual(rows.length);
        for (const p of points) {
          expect(Number.isInteger(p.aqi)).toBe(true);
          expect(p.aqi).toBeGreaterThanOrEqual(0);
          expect(p.aqi).toBeLessThanOrEqual(500);
          expect(Number.isFinite(p.t.getTime())).toBe(true);
          if (p.capped) expect(p.aqi).toBe(500);
        }
      },
    ),
  );
});

test('trendDay gives the same result for series points as for their plain copies', () => {
  const pm = fc.integer({ min: 0, max: 400 });
  fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.integer({ min: 0, max: 95 }), pm), { maxLength: 96 }),
      (raw) => {
        const rows = raw.map(
          ([k, v]) =>
            [new Date(now.getTime() - k * 15 * MINUTE).toISOString(), v] as [string, number],
        );
        const series = pointsFromRows(['timestamp_ist', 'pm25'], rows);
        const plain = series.map(({ t, aqi }) => ({ t, aqi }));
        const a = trendDay(series, now);
        const b = trendDay(plain, now);
        expect(a.window).toEqual(b.window);
        expect(a.climb).toEqual(b.climb);
        expect(a.points.map((p) => [p.t, p.aqi])).toEqual(b.points.map((p) => [p.t, p.aqi]));
        expect(a.summary?.mean).toEqual(b.summary?.mean);
        expect(a.summary?.peak.aqi).toEqual(b.summary?.peak.aqi);
      },
    ),
  );
});
