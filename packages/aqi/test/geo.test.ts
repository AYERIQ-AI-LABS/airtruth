import { describe, expect, test } from 'vitest';
import {
  cityAverage,
  cityGroups,
  cityKey,
  cityLookup,
  cityRows,
  computeAqi,
  concentrationsOf,
  findCity,
  haversineKm,
  isStale,
  nearestCity,
  nearestStation,
  parseFeed,
  sameCity,
  worstStation,
  type CityGroup,
  type Located,
  type Station,
} from '../src';
import live from './fixtures/live-2026-10-23.json';

const now = new Date('2026-10-23T18:30:00+05:30');
const cpcb = parseFeed(live.cpcb).stations;
const [crri, burari, northCampus] = cpcb; // 103, 104, 105, all city 'Delhi'
const [rkPuram] = parseFeed(live.airview).stations; // 11978, 8.86 km from 103
const atCrri = { lat: 28.5512005, lon: 77.2735737 };
const stale = (s: Station): Station => ({ ...s, last_seen: '2026-10-23T15:00:00+05:30' });
const empty = (s: Station): Station => ({
  ...s,
  pm25: null,
  pm10: null,
  no2: null,
  co: null,
  o3: null,
});
/** A copy of `s` moved `km` due north (1° of latitude is 111.195 km on the mean sphere). */
const north = (s: Station, id: string, km: number): Station => ({
  ...s,
  id,
  lat: s.lat! + km / 111.195,
});

test('haversine Delhi to Bengaluru is 1740 km (±10), zero to itself, symmetric', () => {
  const del = { lat: 28.6139, lon: 77.209 },
    blr = { lat: 12.9716, lon: 77.5946 };
  expect(Math.abs(haversineKm(del, blr) - 1740)).toBeLessThan(10);
  expect(haversineKm(del, del)).toBe(0);
  expect(haversineKm(blr, del)).toBeCloseTo(haversineKm(del, blr), 9);
});
test('haversine is half the circumference for an antipodal pair whose rounding overshoots', () => {
  // For this pair the unclamped formula gets h = 1.0000000000000004, and asin(sqrt(h)) is NaN.
  const a = { lat: 51.199680536796194, lon: 109.82106335513078 };
  const b = { lat: -51.19968053676134, lon: -70.17893664486922 };
  expect(haversineKm(a, b)).toBeCloseTo(Math.PI * 6371.0088, 3);
});
test('nearestStation picks the closest valid station and reports distance', () => {
  const n = nearestStation([burari!, northCampus!, rkPuram!, crri!], atCrri, now);
  expect(n?.station.id).toBe('103');
  expect(n?.distanceKm).toBeCloseTo(0, 6);
  // `station` is `Located`, so its coordinates need no null check.
  expect(n?.station.lat.toFixed(2)).toBe('28.55');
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
  expect(nearestStation([empty(crri!), rkPuram!], atCrri, now)?.station.id).toBe('11978');
});
test('nearestStation returns null when the nearest valid station is 26 km away', () => {
  const at = { lat: 28.7256504 + 0.234, lon: 77.2011573 }; // 26.02 km north of 104
  expect(nearestStation([burari!], at, now)).toBeNull();
  expect(nearestStation([burari!], at, now, { maxKm: 30 })?.distanceKm).toBeCloseTo(26.02, 1);
  expect(nearestStation([], atCrri, now)).toBeNull();
});
test('nearestStation with maxKm Infinity finds the closest at any distance', () => {
  const bengaluru = { lat: 12.9716, lon: 77.5946 };
  const n = nearestStation([burari!], bengaluru, now, { maxKm: Infinity });
  expect(n?.station.id).toBe('104');
  expect(n?.distanceKm).toBeGreaterThan(1700);
});
test('nearestStation keeps input order on equal distance', () => {
  expect(
    nearestStation([northCampus!, { ...northCampus!, id: 'twin' }], atCrri, now)?.station.id,
  ).toBe('105');
});
test('nearestStation returns null for a non-finite position or radius', () => {
  expect(nearestStation(cpcb, { lat: NaN, lon: NaN }, now)).toBeNull();
  expect(nearestStation(cpcb, { lat: Number(undefined), lon: 77.27 }, now)).toBeNull();
  expect(nearestStation(cpcb, atCrri, now, { maxKm: NaN })).toBeNull();
});
test('nearestStation with accept finds a fresh monitor that has no reading (Now: no_reading)', () => {
  const stations = [empty(crri!), rkPuram!];
  const fresh = (s: Located, at: Date) => !isStale(s, at);
  expect(nearestStation(stations, atCrri, now, { accept: fresh })?.station.id).toBe('103');
});

test('cityGroups: one group per city, centroid the mean of its stations, name trimmed', () => {
  const groups = cityGroups(cpcb, now);
  expect(groups.map((g) => [g.city, g.stations.length])).toEqual([
    ['Delhi', 3],
    ['Leh', 1], // feed says "Leh "
  ]);
  expect(groups[0]!.centroid.lat).toBeCloseTo(28.6555916, 6);
  expect(groups[0]!.centroid.lon).toBeCloseTo(77.229664, 6);
  expect(cityGroups(cpcb.map(stale), now)).toEqual([]);
});
test('cityGroups leaves out stale, location-less and reading-less stations', () => {
  const groups = cityGroups(
    [
      stale(crri!),
      burari!,
      northCampus!,
      { ...burari!, id: 'nowhere', lat: null, lon: null },
      { ...empty(burari!), id: 'ghost', city: 'Ghost Town' },
    ],
    now,
  );
  expect(groups.map((g) => [g.city, g.stations.map((s) => s.id)])).toEqual([
    ['Delhi', ['104', '105']],
  ]);
  expect(groups[0]!.centroid.lat).toBeCloseTo(28.7077872, 6);
});
test('every city group has an average, so a city with a centroid always has a reading', () => {
  const all = [...cpcb, ...parseFeed(live.airview).stations, ...parseFeed(live.aurassure).stations];
  for (const g of cityGroups(all, now)) expect(cityAverage(g)).not.toBeNull();
});
test('cityGroups matches names trimmed and case-blind', () => {
  const groups = cityGroups([crri!, { ...burari!, city: ' delhi ' }], now);
  expect(groups.map((g) => [g.city, g.stations.length])).toEqual([['Delhi', 2]]);
});
test('cityGroups splits same-name stations over 50 km apart and keeps a chain together', () => {
  const twoDelhis = cityGroups([crri!, north(crri!, 'far', 1000)], now);
  expect(twoDelhis.map((g) => g.stations.map((s) => s.id))).toEqual([['103'], ['far']]);
  const chain = cityGroups([crri!, north(crri!, 'c80', 80), north(crri!, 'c40', 40)], now);
  expect(chain.map((g) => g.stations.map((s) => s.id))).toEqual([['103', 'c80', 'c40']]);
  const gap = cityGroups([crri!, north(crri!, 'c51', 51)], now);
  expect(gap).toHaveLength(2);
});
test('cityGroups with an accept-all filter places a city whose monitors are all stale', () => {
  const allStale = cpcb.map(stale);
  expect(cityGroups(allStale, now)).toEqual([]);
  const placed = cityGroups(allStale, now, () => true);
  expect(placed.map((g) => [g.city, g.stations.length])).toEqual([
    ['Delhi', 3],
    ['Leh', 1],
  ]);
  expect(placed[0]!.centroid.lat).toBeCloseTo(28.6555916, 6);
});

test('findCity picks the same-name group nearest the saved centroid, within 50 km', () => {
  const far = north(crri!, 'far', 1000);
  const groups = cityGroups([crri!, burari!, northCampus!, far], now);
  const home = groups[0]!.centroid;
  expect(findCity(groups, ' delhi', home)?.stations).toHaveLength(3);
  expect(findCity(groups, 'Delhi', { lat: far.lat!, lon: far.lon! })?.stations[0]!.id).toBe('far');
  expect(findCity(groups, 'Delhi', { lat: home.lat + 60 / 111.195, lon: home.lon })).toBeNull();
  expect(findCity(groups, 'Atlantis', home)).toBeNull();
  expect(findCity(groups, 'Delhi', { lat: NaN, lon: home.lon })).toBeNull();
});
test('findCity takes the closer of two same-name groups that are both within 50 km', () => {
  // 70 km apart, so two groups; the farther one comes first in the feed.
  const groups = cityGroups([north(crri!, 's40', -40), north(crri!, 'n30', 30)], now);
  expect(groups).toHaveLength(2);
  expect(findCity(groups, 'Delhi', atCrri)?.stations[0]!.id).toBe('n30');
});

const averageOf = (stations: Station[]) => cityAverage(cityGroups(stations, now)[0]!);

test('cityAverage returns mean AQI, count, min, max', () => {
  expect(averageOf(cpcb)).toEqual({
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
    maxCapped: false,
  });
});
test('cityAverage is incomplete when any averaged station is', () => {
  const r = averageOf([...cpcb, { ...rkPuram!, city: 'Delhi' }]);
  expect(r).toMatchObject({ count: 4, min: 74, max: 201, aqi: { aqi: 162, complete: false } });
});
test('cityAverage is capped only when every station is; maxCapped marks a capped worst station', () => {
  const hot = { ...crri!, pm25: 900 };
  expect(averageOf([hot, { ...hot, id: 'h2' }])).toMatchObject({
    aqi: { aqi: 500, capped: true },
    maxCapped: true,
  });
  const at499 = { ...empty(crri!), id: 'h499', pm25: 498 };
  expect(computeAqi({ pm25: 498 })).toMatchObject({ aqi: 499, capped: false });
  expect(averageOf([hot, at499])).toMatchObject({
    aqi: { aqi: 500, capped: false },
    max: 500,
    maxCapped: true,
  });
  expect(averageOf([hot, burari!])).toMatchObject({
    aqi: { capped: false },
    max: 500,
    maxCapped: true,
  });
});
test('cityAverage names dominant from the earlier station when the worst AQI ties', () => {
  const a = { ...empty(crri!), id: 'a', pm25: 30 };
  const b = { ...empty(burari!), id: 'b', pm10: 50 };
  expect([computeAqi({ pm25: 30 })?.aqi, computeAqi({ pm10: 50 })?.aqi]).toEqual([50, 50]);
  expect(averageOf([a, b])?.aqi.dominant).toBe('pm25');
  expect(averageOf([b, a])?.aqi.dominant).toBe('pm10');
});
test('cityAverage is null for a hand-built group with no reading', () => {
  const s = empty(crri!) as Located;
  expect(cityAverage({ city: 'Delhi', centroid: atCrri, stations: [s] })).toBeNull();
});

test.each([
  ['the same name and spot', 'Delhi', 28.61, 77.21, true],
  ['case and spaces differ, as findCity ignores them', ' delhi ', 28.637, 77.21, true],
  ['the same name 200 km away', 'Delhi', 30.41, 77.21, false],
  ['another name at the same spot', 'Noida', 28.61, 77.21, false],
] as const)('sameCity: %s', (_, city, lat, lon, expected) => {
  expect(sameCity({ city: 'Delhi', lat: 28.61, lon: 77.21 }, { city, lat, lon })).toBe(expected);
});

const groupAt = (city: string, lat: number, lon: number): CityGroup => ({
  city,
  centroid: { lat, lon },
  stations: [],
});

test('nearestCity picks the group whose centroid is closest and reports the distance', () => {
  const near = groupAt('Noida', atCrri.lat + 20 / 111.195, atCrri.lon);
  const far = groupAt('Gurugram', atCrri.lat - 40 / 111.195, atCrri.lon);
  const best = nearestCity([far, near], atCrri);
  expect(best?.group).toBe(near);
  expect(best?.distanceKm).toBeCloseTo(20, 1);
});
test('nearestCity finds a group at any distance', () => {
  const blr = groupAt('Bengaluru', 12.9716, 77.5946);
  expect(nearestCity([blr], atCrri)?.distanceKm).toBeGreaterThan(1700);
});
test('nearestCity keeps input order on equal distance', () => {
  const a = groupAt('A', atCrri.lat + 0.1, atCrri.lon);
  const b = groupAt('B', atCrri.lat + 0.1, atCrri.lon);
  expect(nearestCity([a, b], atCrri)?.group).toBe(a);
  expect(nearestCity([b, a], atCrri)?.group).toBe(b);
});
test('nearestCity returns null for no groups or a non-finite position', () => {
  expect(nearestCity([], atCrri)).toBeNull();
  const g = groupAt('Delhi', atCrri.lat, atCrri.lon);
  expect(nearestCity([g], { lat: NaN, lon: atCrri.lon })).toBeNull();
  expect(nearestCity([g], { lat: atCrri.lat, lon: Infinity })).toBeNull();
});

// Task 17, D3: a city place's Trend follows its worst station.
describe('worstStation', () => {
  const group = (stations: Located[]): CityGroup => ({
    city: 'Delhi',
    centroid: atCrri,
    stations,
  });
  const located = (s: Station) => s as Located;

  test('picks the station with the highest AQI', () => {
    const g = group(cpcb.map(located));
    const aqis = cpcb.map((s) => computeAqi(concentrationsOf(s))!.aqi);
    const worst = worstStation(g);
    expect(computeAqi(concentrationsOf(worst!))!.aqi).toBe(Math.max(...aqis));
  });

  test('the earlier station wins a tie', () => {
    const a = located({ ...crri!, id: 'a' });
    const b = located({ ...crri!, id: 'b' });
    expect(worstStation(group([a, b]))?.id).toBe('a');
    expect(worstStation(group([b, a]))?.id).toBe('b');
  });

  test('skips stations with no value, and is null when none has one', () => {
    const quiet = located(empty(crri!));
    const live = located({ ...burari!, pm25: 10 });
    expect(worstStation(group([quiet, live]))?.id).toBe(burari!.id);
    expect(worstStation(group([quiet]))).toBeNull();
  });
});

test('cityKey trims and lowercases, the rule cityGroups and findCity group by', () => {
  expect(cityKey(' Leh ')).toBe('leh');
  expect(cityKey('New Delhi')).toBe(cityKey('new delhi '));
  expect(cityKey('New Delhi')).not.toBe(cityKey('Delhi'));
});

describe('cityRows and cityLookup (Search, Task 15)', () => {
  const kolar = (id: string, lat: number): Station => ({
    ...stale(crri!),
    id,
    city: 'Kolar',
    lat,
    lon: 78.1,
  });

  test('reporting groups with their averages, then stale-only cities with none', () => {
    const rows = cityRows([crri!, burari!, kolar('k1', 13.1), kolar('k2', 13.2)], now);
    expect(rows.map((r) => [r.group.city, r.average === null])).toEqual([
      ['Delhi', false],
      ['Kolar', true],
    ]);
    expect(rows[0]!.average).toEqual(cityAverage(rows[0]!.group));
    // The stale stations place it, so it can be saved and findCity picks it up later.
    expect(rows[1]!.group.centroid.lat).toBeCloseTo(13.15, 6);
  });

  test('a stale station of a reporting city adds no second row', () => {
    const rows = cityRows([crri!, burari!, stale(northCampus!)], now);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.group.stations).toHaveLength(2);
  });

  test('the reporting groups passed in are used as they are', () => {
    const reporting = cityGroups([crri!], now);
    expect(cityRows([crri!], now, reporting)[0]!.group).toBe(reporting[0]);
  });

  test('cityLookup files a station under the nearest same-name row', () => {
    const far = north(crri!, 'far', 1000);
    const rows = cityRows([crri!, burari!, far, kolar('k1', 13.1)], now);
    const lookup = cityLookup(rows);
    expect(lookup(crri! as Located)?.group.stations).toContain(crri);
    expect(lookup(far as Located)?.group.stations[0]!.id).toBe('far');
    // A stale Delhi station joins the reporting Delhi row; a stale Kolar one its own.
    expect(lookup(stale(northCampus!) as Located)?.group.city).toBe('Delhi');
    expect(lookup({ ...kolar('k9', 13.3), city: ' KOLAR' } as Located)?.group.city).toBe('Kolar');
    expect(lookup({ ...crri!, city: 'Atlantis' } as Located)).toBeNull();
  });
});
