import { describe, expect, test } from 'vitest';
import { ZodError } from 'zod';
import {
  ageMinutes,
  computeAqi,
  concentrationsOf,
  hasLocation,
  isReporting,
  isStale,
  isValidForNearest,
  kindOf,
  NOW_STALE_MINUTES,
  parseFeed,
  parseProxyFeed,
  parseTimestamp,
  STALE_MINUTES,
  validity,
  type Station,
} from '../src';
import live from './fixtures/live-2026-10-23.json';

describe('parseFeed', () => {
  test('parses every real record of each provider', () => {
    for (const p of ['cpcb', 'airview', 'oaq', 'airnet', 'aurassure'] as const) {
      const f = parseFeed(live[p]);
      expect(f.provider).toBe(p);
      expect(f.rejected).toBe(0);
      expect(f.stations).toHaveLength(live[p].stations.length);
    }
  });
  test('keeps keys the schema does not name', () => {
    expect(parseFeed(live.cpcb).stations[0]).toHaveProperty('nox', null);
  });
  test('drops malformed stations, counts them, keeps the rest', () => {
    const bad = [{ ...live.cpcb.stations[0], id: 'bad', lat: '28.5' }, { id: 'x' }];
    const f = parseFeed({ ...live.cpcb, stations: [...live.cpcb.stations, ...bad] });
    expect(f.rejected).toBe(2);
    expect(f.stations.map((s) => s.id)).toEqual(live.cpcb.stations.map((s) => s.id));
  });
  test('drops and counts a station whose last_seen is unreadable, so a format change is seen', () => {
    const [first] = live.cpcb.stations;
    const bad = ['2026-10-23T17:45:00', '23/10/2026 17:45', '2026-02-30T17:45:00+05:30'].map(
      (last_seen, i) => ({ ...first, id: `bad${i}`, last_seen }),
    );
    const f = parseFeed({ ...live.cpcb, stations: [first, ...bad] });
    expect(f).toMatchObject({ rejected: 3, stations: [{ id: '103' }] });
  });
  test('drops a station whose provider differs from the envelope', () => {
    const f = parseFeed({ ...live.cpcb, stations: [live.airview.stations[0]] });
    expect(f).toMatchObject({ stations: [], rejected: 1 });
  });
  test('throws on a bad envelope', () => {
    expect(() => parseFeed(null)).toThrow(ZodError);
    expect(() => parseFeed({ provider: 'nope', generated_at: 'x', stations: [] })).toThrow(
      ZodError,
    );
    expect(() => parseFeed({ provider: 'cpcb', generated_at: 'x' })).toThrow(ZodError);
  });
});

test('kindOf: Reference Station is reference, Sensor is sensor', () => {
  expect(kindOf(parseFeed(live.cpcb).stations[0]!)).toBe('reference');
  expect(kindOf(parseFeed(live.airview).stations[0]!)).toBe('sensor');
});

const now = new Date('2026-10-23T18:30:00+05:30');
const [crri] = parseFeed(live.cpcb).stations; // id 103, last_seen 17:45
const at = (over: Partial<Station>): Station => ({ ...crri!, ...over });
const [ucan] = parseFeed(live.aurassure).stations; // id 13505, so2 6277.97

test('hasLocation: null, (0,0) and out-of-range coordinates are not locations', () => {
  expect(hasLocation(at({ lat: null, lon: null }))).toBe(false);
  expect(hasLocation(parseFeed(live.oaq).stations.find((s) => s.id === '44130')!)).toBe(false);
  expect(hasLocation(at({ lat: 91 }))).toBe(false);
  expect(hasLocation(at({ lon: -181 }))).toBe(false);
  expect(hasLocation(crri!)).toBe(true);
});
describe('parseTimestamp', () => {
  const t = Date.parse('2026-10-23T17:45:00+05:30');
  test('reads every ISO 8601 offset form as the same instant', () => {
    for (const text of [
      '2026-10-23T17:45:00+05:30',
      '2026-10-23T17:45:00+0530',
      '2026-10-23T17:45+05:30',
      '2026-10-23 17:45:00+05:30',
      '2026-10-23T12:15:00Z',
      '2026-10-23t12:15:00z',
      '2026-10-23T12:15:00.000Z',
      '2026-10-23T07:15:00-05',
      '2026-10-23T06:45:00-05:30',
    ]) {
      expect(parseTimestamp(text), text).toBe(t);
    }
  });
  test('accepts 29 February in a leap year', () => {
    expect(parseTimestamp('2024-02-29T00:00:00+05:30')).toBe(
      Date.parse('2024-02-29T00:00:00+05:30'),
    );
  });
  test('keeps milliseconds and drops finer digits', () => {
    expect(parseTimestamp('2026-10-23T12:15:00.5Z')).toBe(t + 500);
    expect(parseTimestamp('2026-10-23T12:15:00.123456Z')).toBe(t + 123);
  });
  test('rejects a missing offset, an impossible date or time, and junk', () => {
    for (const text of [
      '2026-10-23T17:45:00',
      '2026-10-23',
      '2026-02-30T17:45:00+05:30',
      '2026-02-29T17:45:00+05:30',
      '2026-13-01T17:45:00+05:30',
      '2026-10-23T24:00:00+05:30',
      '2026-10-23T17:45:00+24:00',
      '2026-10-23T17:45:00+5:30',
      ' 2026-10-23T17:45:00+05:30',
      'not a date',
      '',
    ]) {
      expect(parseTimestamp(text), text).toBeNull();
    }
  });
});

test('ageMinutes: 45 for the real record; unparsable or offset-less is null', () => {
  expect(ageMinutes(crri!, now)).toBe(45);
  expect(ageMinutes(at({ last_seen: '2026-10-23T13:00:00Z' }), now)).toBe(0);
  expect(ageMinutes(at({ last_seen: '2026-10-23T17:45:00+0530' }), now)).toBe(45);
  expect(ageMinutes(at({ last_seen: 'not a date' }), now)).toBeNull();
  expect(ageMinutes(at({ last_seen: '2026-10-23T17:45:00' }), now)).toBeNull();
});
test('ageMinutes tolerates 10 minutes of clock skew, then is Infinity', () => {
  expect(ageMinutes(at({ last_seen: '2026-10-23T18:35:00+05:30' }), now)).toBe(0);
  expect(ageMinutes(at({ last_seen: '2026-10-23T18:40:00+05:30' }), now)).toBe(0);
  expect(ageMinutes(at({ last_seen: '2026-10-23T18:45:00+05:30' }), now)).toBe(Infinity);
});
test('isStale at 120 minutes false, at 121 true; null and future are stale', () => {
  expect(isStale(at({ last_seen: '2026-10-23T16:30:00+05:30' }), now)).toBe(false);
  expect(isStale(at({ last_seen: '2026-10-23T16:29:00+05:30' }), now)).toBe(true);
  expect(isStale(at({ last_seen: 'garbage' }), now)).toBe(true);
  expect(isStale(at({ last_seen: '2027-01-01T00:00:00+05:30' }), now)).toBe(true);
  expect(isStale(crri!, now, 30)).toBe(true);
});
test('NOW_STALE_MINUTES is 90, below STALE_MINUTES', () => {
  expect(NOW_STALE_MINUTES).toBe(90);
  expect(NOW_STALE_MINUTES).toBeLessThan(STALE_MINUTES);
});
test.each([
  ['17:01', 89, false],
  ['17:00', 90, false],
  ['16:59', 91, true],
])('isStale at NOW_STALE_MINUTES: last_seen %s (%i minutes old) is stale %s', (hm, _, stale) => {
  expect(isStale(at({ last_seen: `2026-10-23T${hm}:00+05:30` }), now, NOW_STALE_MINUTES)).toBe(
    stale,
  );
});
test('concentrationsOf keeps only usable pollutant values', () => {
  expect(concentrationsOf(crri!)).toEqual({
    pm25: 88.29,
    pm10: 242.83,
    no2: 79.09,
    co: 1.94,
    o3: 10.28,
  });
  expect(concentrationsOf(at({ pm10: -1 })).pm10).toBeUndefined();
  expect(concentrationsOf(at({ pm25: 1000 })).pm25).toBe(1000);
  expect(concentrationsOf(at({ pm25: 1000.1 })).pm25).toBeUndefined();
});
test('the live Aurassure SO2 of 6278 is dropped, marks the station suspect, and the AQI comes from NO2', () => {
  expect(concentrationsOf(ucan!).so2).toBeUndefined();
  expect(validity(ucan!, now).suspect).toBe(true);
  expect(computeAqi(concentrationsOf(ucan!))).toMatchObject({
    aqi: 165,
    dominant: 'no2',
    capped: false,
  });
});
test('concentrationsOf drops pm25 = 1500 as implausible and validity reports suspect', () => {
  expect(concentrationsOf(at({ pm25: 1500 })).pm25).toBeUndefined();
  expect(validity(at({ pm25: 1500 }), now).suspect).toBe(true);
});
test('a negative value is missing but not suspect', () => {
  expect(validity(at({ pm10: -1 }), now)).toEqual({
    location: true,
    stale: false,
    suspect: false,
    concentrations: { pm25: 88.29, no2: 79.09, co: 1.94, o3: 10.28 },
  });
});
test('validity returns the same usable values as concentrationsOf', () => {
  expect(validity(ucan!, now).concentrations).toEqual(concentrationsOf(ucan!));
});
test('isReporting needs a fresh reading but not a location', () => {
  expect(isReporting(at({ lat: null, lon: null }), now)).toBe(true);
  expect(isReporting(at({ last_seen: '2026-10-23T16:00:00+05:30' }), now)).toBe(false);
  expect(isReporting(at({ pm25: null, pm10: null, no2: null, co: null, o3: null }), now)).toBe(
    false,
  );
});
test('isValidForNearest rejects future, stale, location-less and reading-less stations', () => {
  expect(isValidForNearest(crri!, now)).toBe(true);
  expect(isValidForNearest(at({ last_seen: '2027-01-01T00:00:00+05:30' }), now)).toBe(false);
  expect(isValidForNearest(at({ last_seen: '2026-10-23T16:00:00+05:30' }), now)).toBe(false);
  expect(isValidForNearest(at({ lat: null }), now)).toBe(false);
  expect(
    isValidForNearest(at({ pm25: null, pm10: null, no2: null, co: null, o3: null }), now),
  ).toBe(false);
});

describe('parseProxyFeed (Task 11b D16)', () => {
  const cpcb = live.cpcb.stations[0]!;
  const aurassure = live.aurassure.stations[0]!;

  test('keeps valid stations of any provider in order and counts bad ones', () => {
    const f = parseProxyFeed({
      generatedAt: '2026-10-26T06:00:00.000Z',
      stations: [cpcb, { id: 1 }, aurassure, { ...cpcb, provider: 'nope' }],
    });
    expect(f.generatedAt).toBe('2026-10-26T06:00:00.000Z');
    expect(f.stations.map((s) => [s.provider, s.id])).toEqual([
      ['cpcb', cpcb.id],
      ['aurassure', aurassure.id],
    ]);
    expect(f.rejected).toBe(2);
  });

  test('keeps keys the schema does not name', () => {
    const f = parseProxyFeed({ generatedAt: 'x', stations: [cpcb] });
    expect(f.stations[0]).toHaveProperty('nox', null);
  });

  test.each([
    ['no stations', { generatedAt: 'x' }],
    ['no generatedAt', { stations: [] }],
    ['stations not an array', { generatedAt: 'x', stations: {} }],
    ['a direct feed envelope', live.cpcb],
    ['null', null],
  ])('throws a ZodError on %s', (_, json) => {
    expect(() => parseProxyFeed(json)).toThrow(ZodError);
  });

  test('a body with no stations parses to an empty list', () => {
    expect(parseProxyFeed({ generatedAt: 'x', stations: [] })).toEqual({
      generatedAt: 'x',
      stations: [],
      rejected: 0,
    });
  });
});
