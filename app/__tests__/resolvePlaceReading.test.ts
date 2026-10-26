import * as aqi from '@airtruth/aqi';

import { snapshotOf, staleAlternative, stationKey } from '../src/hooks/useNearest';
import { readingAt, resolvePlaceReading, selectReading } from '../src/hooks/useNowReading';
import {
  cityPlace,
  HOME,
  MIN,
  northOf,
  NOW,
  pointPlace,
  result,
  seen,
  silent,
  snap,
  station,
  stationPlace,
} from '../test/stations';

const now = new Date(NOW);

test('current location with a reporting monitor 3 km away → reading with distance, kind, AQI and age', () => {
  const s = station({ ...northOf(HOME, 3), last_seen: seen(14) });
  const r = resolvePlaceReading(null, snap([s]), HOME, now);
  expect(r).toMatchObject({
    kind: 'reading',
    place: null,
    station: s,
    stationKind: 'reference',
    at: HOME,
    aqi: aqi.computeAqi({ pm25: 50 }),
    stale: false,
  });
  if (r.kind !== 'reading') throw new Error('kind');
  expect(r.distanceKm).toBeCloseTo(3, 6);
  expect(r.ageMinutes).toBeCloseTo(14, 6);
});

test('the only fresh monitor within 25 km has every pollutant null → no_reading for it, not no_monitor', () => {
  const quiet = silent({ ...northOf(HOME, 5) });
  const far = station({ ...northOf(HOME, 40) });
  const r = resolvePlaceReading(null, snap([quiet, far]), HOME, now);
  expect(r).toMatchObject({ kind: 'no_reading', station: quiet, at: HOME });
  if (r.kind !== 'no_reading') throw new Error('kind');
  expect(r.distanceKm).toBeCloseTo(5, 6);
  expect(r.ageMinutes).toBeCloseTo(10, 6);
});

test('nothing within 25 km → no_monitor with the nearest city, its distance and its average', () => {
  const agra = station({ city: 'Agra', ...northOf(HOME, -180), pm25: 90 });
  const jaipur = station({ city: 'Jaipur', ...northOf(HOME, -240) });
  const r = resolvePlaceReading(null, snap([jaipur, agra]), HOME, now);
  expect(r).toMatchObject({ kind: 'no_monitor', at: HOME, nearestCity: { city: 'Agra' } });
  if (r.kind !== 'no_monitor') throw new Error('kind');
  expect(r.nearestCity?.distanceKm).toBeCloseTo(180, 6);
  expect(r.nearestCity?.group.stations).toEqual([agra]);
  // The city's average, as cityAverage gives it (one station: AQI 200, no per-pollutant split).
  expect(r.nearestCity?.aqi).toEqual(aqi.cityAverage(r.nearestCity!.group)?.aqi);
  expect(r.nearestCity?.aqi.aqi).toBe(aqi.computeAqi({ pm25: 90 })?.aqi);
});

test('no city anywhere → no_monitor with nearestCity null', () => {
  expect(resolvePlaceReading(null, snap([]), HOME, now)).toEqual({
    kind: 'no_monitor',
    place: null,
    at: HOME,
    nearestCity: null,
  });
});

test('a point place resolves from the point, not from the user', () => {
  const office = northOf(HOME, 100);
  const nearUser = station({ ...northOf(HOME, 1) });
  const nearOffice = station({ ...northOf(office, 2) });
  const place = pointPlace(office);
  const r = resolvePlaceReading(place, snap([nearUser, nearOffice]), HOME, now);
  expect(r).toMatchObject({ kind: 'reading', place, station: nearOffice, at: office });
  if (r.kind !== 'reading') throw new Error('kind');
  expect(r.distanceKm).toBeCloseTo(2, 6);
});

test('a station place gets that station even when another is closer', () => {
  const chosen = station({ ...northOf(HOME, 12) });
  const closer = station({ ...northOf(HOME, 1) });
  const r = resolvePlaceReading(stationPlace(chosen), snap([closer, chosen]), HOME, now);
  expect(r).toMatchObject({ kind: 'reading', station: chosen });
});

test('a station place 3 hours old with a value → reading, stale, the number kept', () => {
  const old = station({ last_seen: seen(180), pm25: 120 });
  const r = resolvePlaceReading(stationPlace(old), snap([old]), null, now);
  expect(r).toMatchObject({ kind: 'reading', stale: true, aqi: aqi.computeAqi({ pm25: 120 }) });
  if (r.kind !== 'reading') throw new Error('kind');
  expect(r.ageMinutes).toBeCloseTo(180, 6);
});

test('a station place with no usable value → no_reading with the station', () => {
  // A PM2.5 of 6,000 is implausible (A7), so it is dropped, not shown as Severe.
  const broken = station({ pm25: 6000 });
  const r = resolvePlaceReading(stationPlace(broken), snap([broken]), null, now);
  expect(r).toMatchObject({
    kind: 'no_reading',
    station: broken,
    at: { lat: broken.lat, lon: broken.lon },
    distanceKm: null,
  });
});

test('a station place missing from the feed → no_reading with station null, at its saved position', () => {
  const gone = station({ ...northOf(HOME, 40) });
  const place = stationPlace(gone);
  const r = resolvePlaceReading(place, snap([station()]), HOME, now);
  expect(r).toMatchObject({
    kind: 'no_reading',
    place,
    station: null,
    at: { lat: place.lat, lon: place.lon },
    ageMinutes: null,
  });
  // Measured to the saved position, so the header still says how far it is.
  if (r.kind !== 'no_reading') throw new Error('kind');
  expect(r.distanceKm).toBeCloseTo(40, 6);
});

test('a station place is at the station; its distance is from the user, or null without coords', () => {
  const s = station({ ...northOf(HOME, 7) });
  const snapshot = snap([s]);
  const withUser = resolvePlaceReading(stationPlace(s), snapshot, HOME, now);
  const without = resolvePlaceReading(stationPlace(s), snapshot, null, now);
  if (withUser.kind !== 'reading' || without.kind !== 'reading') throw new Error('kind');
  expect(withUser.distanceKm).toBeCloseTo(7, 6);
  expect(without.distanceKm).toBeNull();
  // `at` is the station, so its stale alternative is near the station.
  expect(withUser.at).toEqual({ lat: s.lat, lon: s.lon });
  expect(without.at).toEqual({ lat: s.lat, lon: s.lon });
});

test('a stale station place 500 km away is offered the live monitor near it, not near the user', () => {
  const mumbai = station({ ...northOf(HOME, -500), last_seen: seen(100) });
  const nearUser = station({ ...northOf(HOME, 3), last_seen: seen(5) });
  const nearStation = station({ ...northOf(HOME, -497), last_seen: seen(5) });
  const snapshot = snap([mumbai, nearUser, nearStation]);
  const r = resolvePlaceReading(stationPlace(mumbai), snapshot, HOME, now);
  if (r.kind !== 'reading') throw new Error('kind');
  expect(r.stale).toBe(true);
  expect(r.distanceKm).toBeCloseTo(500, 6);
  expect(staleAlternative(snapshot, r.station, r.at, now)?.station).toBe(nearStation);
});

test('a saved station whose feed record lost its location is measured at its saved position, never NaN', () => {
  const s = station({ lat: null, lon: null });
  const saved = northOf(HOME, 11);
  const place = { ...stationPlace(s), ...saved };
  const r = resolvePlaceReading(place, snap([s]), HOME, now);
  expect(r).toMatchObject({ kind: 'reading', station: s, at: saved });
  if (r.kind !== 'reading') throw new Error('kind');
  expect(r.distanceKm).toBeCloseTo(11, 6);
  expect(resolvePlaceReading(place, snap([s]), null, now)).toMatchObject({ distanceKm: null });
});

test("a city place → city with findCity's group and its average; ageMinutes is the oldest member's", () => {
  const a = station({ last_seen: seen(10), pm25: 40 });
  const b = station({ ...northOf(HOME, 4), last_seen: seen(55), pm25: 80 });
  const snapshot = snap([a, b]);
  const group = snapshot.groups[0]!;
  const r = resolvePlaceReading(cityPlace('Delhi', group.centroid), snapshot, null, now);
  expect(r).toMatchObject({
    kind: 'city',
    city: 'Delhi',
    group,
    average: aqi.cityAverage(group),
  });
  if (r.kind !== 'city') throw new Error('kind');
  expect(r.ageMinutes).toBeCloseTo(55, 6);
});

test('a city place with no reporting group within 50 km → city with group and average null', () => {
  const far = station({ ...northOf(HOME, 300) });
  const place = cityPlace('Delhi', HOME);
  expect(resolvePlaceReading(place, snap([far]), null, now)).toEqual({
    kind: 'city',
    place,
    city: 'Delhi',
    group: null,
    average: null,
    ageMinutes: null,
  });
});

test.each([
  [89, false],
  [90, false],
  [91, true],
])('a reading %i minutes old is stale %s', (minutes, stale) => {
  const s = station({ last_seen: seen(minutes) });
  expect(resolvePlaceReading(null, snap([s]), HOME, now)).toMatchObject({ kind: 'reading', stale });
});

test('a station place 3 hours in the future is stale with ageMinutes Infinity; such a station is never nearest', () => {
  const future = station({ last_seen: seen(-180) });
  const snapshot = snap([future]);
  expect(resolvePlaceReading(stationPlace(future), snapshot, null, now)).toMatchObject({
    kind: 'reading',
    stale: true,
    ageMinutes: Infinity,
  });
  expect(resolvePlaceReading(null, snapshot, HOME, now).kind).toBe('no_monitor');
});

test('selection is as of the snapshot: a 20-hour-old cache still resolves, stale, with its true age', () => {
  const asOf = NOW - 20 * 60 * MIN;
  const s = station({ last_seen: seen(10, asOf) });
  const r = resolvePlaceReading(null, snap([s], asOf), HOME, now);
  expect(r).toMatchObject({ kind: 'reading', station: s, stale: true });
  if (r.kind !== 'reading') throw new Error('kind');
  expect(r.ageMinutes).toBeCloseTo(20 * 60 + 10, 6);
});

test('readingAt only re-ages: the same selection at a later minute changes ageMinutes and stale, not the station', () => {
  const s = station({ last_seen: seen(80) });
  const selection = selectReading(null, snap([s]), HOME);
  const early = readingAt(selection, now);
  const late = readingAt(selection, new Date(NOW + 20 * MIN));
  if (early.kind !== 'reading' || late.kind !== 'reading') throw new Error('kind');
  expect([early.stale, late.stale]).toEqual([false, true]);
  expect(late.ageMinutes - early.ageMinutes).toBeCloseTo(20, 6);
  expect(late.station).toBe(early.station);
});

test('snapshotOf groups as of fetchedAt, and caches per result object', () => {
  const asOf = NOW - 3 * 60 * MIN;
  // Fresh as of asOf, stale by NOW: it must still be in the groups.
  const r = result([station({ last_seen: seen(10, asOf) })], asOf);
  const first = snapshotOf(r);
  expect(first.asOf).toEqual(new Date(asOf));
  expect(first.groups).toHaveLength(1);
  expect(snapshotOf(r)).toBe(first);
  expect(snapshotOf({ ...r })).not.toBe(first);
});

test('snapshotOf indexes stations by provider and id', () => {
  const a = station({ provider: 'cpcb', id: '103' });
  const b = station({ provider: 'airnet', id: '103' });
  const { byId } = snap([a, b]);
  expect(byId.get(stationKey('cpcb', '103'))).toBe(a);
  expect(byId.get(stationKey('airnet', '103'))).toBe(b);
  expect(byId.size).toBe(2);
});

test('selectReading(null, snapshot, null) throws', () => {
  expect(() => selectReading(null, snap([]), null)).toThrow();
});
