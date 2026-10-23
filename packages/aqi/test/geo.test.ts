import { expect, test } from 'vitest';
import {
  cityAverage,
  cityCentroid,
  haversineKm,
  nearestStation,
  parseFeed,
  type Station,
} from '../src';
import live from './fixtures/live-2026-10-23.json';

const now = new Date('2026-10-23T18:30:00+05:30');
const cpcb = parseFeed(live.cpcb).stations;
const [crri, burari, northCampus] = cpcb; // 103, 104, 105, all city 'Delhi'
const [rkPuram] = parseFeed(live.airview).stations; // 11978, 8.86 km from 103
const atCrri = { lat: 28.5512005, lon: 77.2735737 };
const stale = (s: Station): Station => ({ ...s, last_seen: '2026-10-23T15:00:00+05:30' });

test('haversine Delhi to Bengaluru is 1740 km (±10), zero to itself, symmetric', () => {
  const del = { lat: 28.6139, lon: 77.209 },
    blr = { lat: 12.9716, lon: 77.5946 };
  expect(Math.abs(haversineKm(del, blr) - 1740)).toBeLessThan(10);
  expect(haversineKm(del, del)).toBe(0);
  expect(haversineKm(blr, del)).toBeCloseTo(haversineKm(del, blr), 9);
});
test('nearestStation picks the closest valid station and reports distance', () => {
  const n = nearestStation([burari!, northCampus!, rkPuram!, crri!], atCrri, now);
  expect(n?.station.id).toBe('103');
  expect(n?.distanceKm).toBeCloseTo(0, 6);
});
test('nearestStation ignores stale and location-less stations even if closer', () => {
  expect(nearestStation([stale(crri!), rkPuram!], atCrri, now)).toMatchObject({
    station: { id: '11978' },
  });
  expect(
    nearestStation([{ ...crri!, lat: null, lon: null }, northCampus!], atCrri, now)?.station.id,
  ).toBe('105');
  expect(nearestStation([rkPuram!], atCrri, now)?.distanceKm).toBeCloseTo(8.86, 1);
});
test('nearestStation skips a closer station with no reading', () => {
  const empty = { ...crri!, pm25: null, pm10: null, no2: null, co: null, o3: null };
  expect(nearestStation([empty, rkPuram!], atCrri, now)?.station.id).toBe('11978');
});
test('nearestStation returns null when the nearest valid station is 26 km away', () => {
  const north = { lat: 28.7256504 + 0.234, lon: 77.2011573 }; // 26.02 km north of 104
  expect(nearestStation([burari!], north, now)).toBeNull();
  expect(nearestStation([burari!], north, now, 30)?.distanceKm).toBeCloseTo(26.02, 1);
  expect(nearestStation([], atCrri, now)).toBeNull();
});
test('nearestStation keeps input order on equal distance', () => {
  expect(
    nearestStation([northCampus!, { ...northCampus!, id: 'twin' }], atCrri, now)?.station.id,
  ).toBe('105');
});
test('cityCentroid is the mean of valid stations only, with forgiving city matching', () => {
  const c = cityCentroid(cpcb, 'Delhi', now)!;
  expect(c.lat).toBeCloseTo(28.6555916, 6);
  expect(c.lon).toBeCloseTo(77.229664, 6);
  const noCrri = cityCentroid([stale(crri!), burari!, northCampus!], ' delhi ', now)!;
  expect(noCrri.lat).toBeCloseTo(28.7077872, 6);
  expect(cityCentroid(cpcb, 'Leh', now)).not.toBeNull(); // feed says "Leh "
  expect(cityCentroid(cpcb, 'Atlantis', now)).toBeNull();
  expect(cityCentroid(cpcb.map(stale), 'Delhi', now)).toBeNull();
});
test('cityAverage returns mean AQI, count, min, max; null for unknown city', () => {
  expect(cityAverage(cpcb, 'Delhi', now)).toEqual({
    aqi: {
      aqi: 192,
      band: 'moderate',
      dominant: 'pm25',
      capped: false,
      complete: true,
      subIndices: {},
    },
    count: 3,
    min: 179,
    max: 201,
  });
  expect(cityAverage(cpcb, 'Atlantis', now)).toBeNull();
});
test('cityAverage is incomplete when any averaged station is', () => {
  const r = cityAverage([...cpcb, { ...rkPuram!, city: 'Delhi' }], 'Delhi', now)!;
  expect(r).toMatchObject({ count: 4, min: 74, max: 201, aqi: { aqi: 162, complete: false } });
});
test('cityAverage is capped only when the mean is 500 and a station was capped', () => {
  const hot = { ...crri!, pm25: 900 };
  expect(cityAverage([hot, { ...hot, id: 'h2' }], 'Delhi', now)?.aqi).toMatchObject({
    aqi: 500,
    capped: true,
  });
  expect(cityAverage([hot, burari!], 'Delhi', now)?.aqi.capped).toBe(false);
});

test('nearestStation returns null for a non-finite position or radius', () => {
  expect(nearestStation(cpcb, { lat: NaN, lon: NaN }, now)).toBeNull();
  expect(nearestStation(cpcb, { lat: Number(undefined), lon: 77.27 }, now)).toBeNull();
  expect(nearestStation(cpcb, atCrri, now, NaN)).toBeNull();
});

test('cityAverage leaves out stale, location-less and reading-less stations', () => {
  const others = [
    stale({ ...burari!, pm25: 900 }),
    { ...burari!, id: 'nowhere', lat: null, lon: null, pm25: 900 },
    { ...burari!, id: 'empty', pm25: null, pm10: null, no2: null, co: null, o3: null },
  ];
  expect(cityAverage([crri!, ...others], 'Delhi', now)).toMatchObject({
    count: 1,
    min: 195,
    max: 195,
    aqi: { aqi: 195 },
  });
});
