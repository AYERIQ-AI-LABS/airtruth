import { describe, expect, test } from 'vitest';
import {
  computeAqi,
  dayPeriod,
  IST_OFFSET_MINUTES,
  istClock,
  pointsFromRows,
  trendDay,
  type SeriesPoint,
} from '../src';

const at = (hhmm: string, date = '2026-10-23') => new Date(`${date}T${hhmm}:00+05:30`);
const ts = (hhmm: string, date = '2026-10-23') => `${date}T${hhmm}:00+05:30`;

describe('pointsFromRows (Task 17, D1)', () => {
  const columns = ['timestamp_ist', 'pm25', 'pm10', 'no2', 'temp'];

  test('maps each row by column name and computes its AQI as a station would', () => {
    const points = pointsFromRows(columns, [
      [ts('10:00'), 75, 150, 40, 21.5],
      [ts('10:15'), 120, null, null, 22],
    ]);
    expect(points).toEqual([
      {
        t: at('10:00'),
        aqi: computeAqi({ pm25: 75, pm10: 150, no2: 40 })!.aqi,
        capped: false,
        complete: true,
      },
      { t: at('10:15'), aqi: computeAqi({ pm25: 120 })!.aqi, capped: false, complete: false },
    ]);
  });

  test('drops a row with an unreadable time or no usable pollutant value', () => {
    const points = pointsFromRows(columns, [
      ['not a time', 75, 150, 40, 20],
      ['2026-10-23T10:15:00', 75, 150, 40, 20], // no offset: ambiguous, so unreadable
      [ts('10:30'), null, null, null, 20],
      [ts('10:45'), -1, -5, null, 20],
      [ts('11:00'), 75, null, null, 20],
    ]);
    expect(points.map((p) => p.t)).toEqual([at('11:00')]);
  });

  test('screens values as concentrationsOf does: negative missing, implausible dropped', () => {
    // PM2.5 above PLAUSIBLE_MAX (1000) is a faulty sensor; PM10 alone remains.
    const [p] = pointsFromRows(columns, [[ts('10:00'), 1500, 150, -3, 20]]);
    expect(p).toMatchObject({ aqi: computeAqi({ pm10: 150 })!.aqi, complete: false });
  });

  test('ignores columns the AQI does not use and missing trailing values', () => {
    const [p] = pointsFromRows(['timestamp_ist', 'rf', 'nox', 'pm25'], [[ts('10:00'), 5, 300]]);
    expect(p).toBeUndefined();
    const [q] = pointsFromRows(['timestamp_ist', 'rf', 'pm25'], [[ts('10:00'), 5, 40]]);
    expect(q).toMatchObject({ aqi: computeAqi({ pm25: 40 })!.aqi });
  });

  test('flags a capped reading (PM2.5 900 → 500, capped)', () => {
    const [p] = pointsFromRows(['timestamp_ist', 'pm25'], [[ts('10:00'), 900]]);
    expect(p).toMatchObject({ aqi: 500, capped: true });
  });

  test('a column named timestamp_ist is never read as a pollutant', () => {
    expect(pointsFromRows(['timestamp_ist'], [[ts('10:00')]])).toEqual([]);
  });
});

describe('trendDay over series points (D2)', () => {
  test('keeps each point’s flags, so the peak can read "500+"', () => {
    const rows: [string, number][] = Array.from({ length: 12 }, (_, i) => [
      ts(
        `${String(10 + Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`,
      ),
      i === 5 ? 900 : 40,
    ]);
    const day = trendDay(pointsFromRows(['timestamp_ist', 'pm25'], rows), at('13:00'));
    const peak: SeriesPoint | undefined = day.summary?.peak;
    expect(peak).toMatchObject({ aqi: 500, capped: true, complete: false });
    expect(day.points.every((p) => typeof p.capped === 'boolean')).toBe(true);
  });
});

describe('istClock and dayPeriod (D4, D5)', () => {
  test('IST is UTC+05:30', () => {
    expect(IST_OFFSET_MINUTES).toBe(330);
  });

  test('reads the IST wall clock whatever the instant’s own offset', () => {
    expect(istClock(at('13:05'))).toMatchObject({ hour: 13, minute: 5 });
    expect(istClock(new Date('2026-10-23T07:35:00Z'))).toMatchObject({ hour: 13, minute: 5 });
  });

  test('day is the IST calendar day: 00:00 and 23:59 IST share it, 23:59 the day before does not', () => {
    const d = istClock(at('00:00')).day;
    expect(istClock(at('23:59')).day).toBe(d);
    expect(istClock(at('23:59', '2026-10-22')).day).toBe(d - 1);
    // 20:00 UTC on the 22nd is 01:30 IST on the 23rd
    expect(istClock(new Date('2026-10-22T20:00:00Z')).day).toBe(d);
  });

  test.each([
    ['04:59', 'night'],
    ['05:00', 'morning'],
    ['11:45', 'morning'],
    ['12:00', 'early_afternoon'],
    ['13:00', 'early_afternoon'],
    ['14:00', 'afternoon'],
    ['16:45', 'afternoon'],
    ['17:00', 'evening'],
    ['20:59', 'evening'],
    ['21:00', 'night'],
    ['00:00', 'night'],
  ] as const)('%s IST is %s', (hhmm, period) => {
    expect(dayPeriod(at(hhmm))).toBe(period);
  });
});
