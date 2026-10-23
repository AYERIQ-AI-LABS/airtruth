import { describe, expect, test } from 'vitest';
import { BAND_COLORS, BANDS, bandFor, bandIndex, computeAqi, subIndex } from '../src';

test('sub-index PM2.5 70.82 is 135 (CPCB band 61-90 to 101-200)', () => {
  expect(subIndex('pm25', 70.82)).toBe(135);
});
test('sub-index PM10 161.18 is 141', () => expect(subIndex('pm10', 161.18)).toBe(141));
test('sub-index O3 97.8 is 98', () => expect(subIndex('o3', 97.8)).toBe(98));
test('sub-index CO 0.42 mg/m3 is 21', () => expect(subIndex('co', 0.42)).toBe(21));
test('sub-index NO2 43.34 is 54', () => expect(subIndex('no2', 43.34)).toBe(54));

test('a gap value between rows clamps to the next row start (PM2.5 30.5 is 51)', () => {
  expect(subIndex('pm25', 30.5)).toBe(51);
  expect(subIndex('co', 1.05)).toBe(51);
});

test('subIndex rejects NaN, negative and non-finite input', () => {
  expect(() => subIndex('pm25', Number.NaN)).toThrow(RangeError);
  expect(() => subIndex('pm25', -1)).toThrow(RangeError);
  expect(() => subIndex('pm25', Number.POSITIVE_INFINITY)).toThrow(RangeError);
  expect(() => subIndex('pm25', Number.NEGATIVE_INFINITY)).toThrow(RangeError);
});

test('real CPCB station 103 reading gives AQI 141, dominant pm10', () => {
  const r = computeAqi({ pm25: 70.82, pm10: 161.18, no2: 43.34, so2: null, co: 0.42, o3: 97.8 });
  expect(r).toMatchObject({ aqi: 141, band: 'moderate', dominant: 'pm10', capped: false });
});
test('all null gives null', () => expect(computeAqi({ pm25: null, pm10: null })).toBeNull());
test('empty gives null', () => expect(computeAqi({})).toBeNull());
test('negative values are ignored', () => {
  expect(computeAqi({ pm25: -5, pm10: 40 })).toMatchObject({ aqi: 40, dominant: 'pm10' });
});
test('NaN and infinite values are ignored like missing ones', () => {
  expect(computeAqi({ pm25: Number.NaN, pm10: Number.POSITIVE_INFINITY })).toBeNull();
  expect(computeAqi({ pm25: Number.NaN, pm10: 40 })).toMatchObject({ aqi: 40, dominant: 'pm10' });
});
test('PM2.5 900 caps at 500 with capped flag', () => {
  expect(computeAqi({ pm25: 900 })).toMatchObject({ aqi: 500, band: 'severe', capped: true });
});
test('ties on the maximum resolve to the first pollutant in Pollutant order', () => {
  // pm25 30 -> 50 and pm10 50 -> 50
  expect(computeAqi({ pm10: 50, pm25: 30 })).toMatchObject({ aqi: 50, dominant: 'pm25' });
});
test('subIndices lists only the pollutants used', () => {
  expect(computeAqi({ pm25: 30, no2: null })?.subIndices).toEqual({ pm25: 50 });
});

test('bandFor rejects NaN, negative and non-finite input', () => {
  expect(() => bandFor(Number.NaN)).toThrow(RangeError);
  expect(() => bandFor(-1)).toThrow(RangeError);
  expect(() => bandFor(Number.POSITIVE_INFINITY)).toThrow(RangeError);
});
test('PM2.5 exactly at its cap is 500 and not capped', () => {
  expect(computeAqi({ pm25: 500 })).toMatchObject({ aqi: 500, capped: false });
});
test('a tie at 500 with one pollutant over its cap resolves to pm25 and is capped', () => {
  expect(computeAqi({ pm25: 500, pm10: 700 })).toMatchObject({
    aqi: 500,
    dominant: 'pm25',
    capped: true,
  });
});

test('band boundaries', () => {
  expect(bandFor(50)).toBe('good');
  expect(bandFor(51)).toBe('satisfactory');
  expect(bandFor(200)).toBe('moderate');
  expect(bandFor(201)).toBe('poor');
  expect(bandFor(400)).toBe('very_poor');
  expect(bandFor(401)).toBe('severe');
});
test('bandIndex runs 0..5 in band order', () => {
  expect(BANDS.map((b) => bandIndex(b.band))).toEqual([0, 1, 2, 3, 4, 5]);
});

describe('BAND_COLORS', () => {
  test('maps all six bands to their colours', () => {
    expect(BAND_COLORS).toEqual({
      good: '#00b050',
      satisfactory: '#7cc24a',
      moderate: '#d9b800',
      poor: '#ff9900',
      very_poor: '#e02424',
      severe: '#8f0b0b',
    });
  });
});
