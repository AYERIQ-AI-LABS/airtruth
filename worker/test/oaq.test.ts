import { computeAqi, concentrationsOf, type Station } from '@airtruth/aqi';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { stationAqi } from '../src/oaq';
import { NOW_IST, station103 } from './fixtures';

const now = new Date(NOW_IST);
const seen = (last_seen: string): Station => ({ ...station103, last_seen });

describe('stationAqi', () => {
  test('station 103 is AQI 141, Moderate, dominant PM10, 30 minutes old', () => {
    expect(stationAqi(station103, now)).toEqual({
      provider: 'cpcb',
      id: '103',
      name: 'CRRI Mathura Road, Delhi - IITM',
      aqi: 141,
      band: 'moderate',
      dominant: 'pm10',
      capped: false,
      complete: true,
      stale: false,
      ageMinutes: 30,
      lastSeen: '2026-10-24T17:00:00+05:30',
    });
  });

  test('every pollutant null gives no reading, not Good', () => {
    const empty: Station = {
      ...station103,
      pm25: null,
      pm10: null,
      no2: null,
      so2: null,
      co: null,
      o3: null,
      nh3: null,
    };
    expect(stationAqi(empty, now)).toMatchObject({
      aqi: null,
      band: null,
      dominant: null,
      capped: false,
      complete: false,
    });
  });

  test('PM2.5 900 is capped at 500', () => {
    expect(stationAqi({ ...station103, pm25: 900 }, now)).toMatchObject({
      aqi: 500,
      band: 'severe',
      capped: true,
    });
  });

  test('a 3-hour-old reading keeps its number and is stale', () => {
    expect(stationAqi(seen('2026-10-24T14:30:00+05:30'), now)).toMatchObject({
      aqi: 141,
      stale: true,
      ageMinutes: 180,
    });
  });

  test('last_seen 20 minutes ahead is stale with no age; 5 minutes ahead is fresh at age 0', () => {
    expect(stationAqi(seen('2026-10-24T17:50:00+05:30'), now)).toMatchObject({
      aqi: 141,
      stale: true,
      ageMinutes: null,
    });
    expect(stationAqi(seen('2026-10-24T17:35:00+05:30'), now)).toMatchObject({
      stale: false,
      ageMinutes: 0,
    });
  });

  test('ageMinutes is whole minutes', () => {
    expect(stationAqi(seen('2026-10-24T16:59:01+05:30'), now).ageMinutes).toBe(30);
  });

  test('AQI, band and dominant are exactly computeAqi of the usable values', () => {
    const reading = fc.option(fc.double({ min: -10, max: 3000, noNaN: true }), { nil: null });
    fc.assert(
      fc.property(
        fc.record({
          pm25: reading,
          pm10: reading,
          no2: reading,
          so2: reading,
          co: reading,
          o3: reading,
          nh3: reading,
        }),
        (pollutants) => {
          const s: Station = { ...station103, ...pollutants };
          const expected = computeAqi(concentrationsOf(s));
          const got = stationAqi(s, now);
          expect(got.aqi).toBe(expected?.aqi ?? null);
          expect(got.band).toBe(expected?.band ?? null);
          expect(got.dominant).toBe(expected?.dominant ?? null);
        },
      ),
    );
  });
});
