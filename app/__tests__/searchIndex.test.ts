import { cityAverage, cityRows, computeAqi, type Station } from '@airtruth/aqi';

import { matchRank, normalise, search, SEARCH_MAX, searchIndex } from '../src/search/index';
import { HOME, northOf, seen, silent, snap, station } from '../test/stations';

// Spied, so the index can be shown to do its station pass once per snapshot (D14).
jest.mock('@airtruth/aqi', () => {
  const actual = jest.requireActual('@airtruth/aqi');
  return {
    ...actual,
    cityRows: jest.fn(actual.cityRows),
    computeAqi: jest.fn(actual.computeAqi),
  };
});

const BENGALURU = { lat: 12.97, lon: 77.59 };

const delhi = (name: string, km: number, over: Partial<Station> = {}) =>
  station({ name, city: 'Delhi', ...northOf(HOME, km), ...over });
const bengaluru = (name: string, km: number, over: Partial<Station> = {}) =>
  station({ name, city: 'Bengaluru', ...northOf(BENGALURU, km), ...over });

const kunj = delhi('Vasant Kunj', 9, { pm25: 160 });
const viharA = delhi('Vasant Vihar, Sector A', 8, { provider: 'airview', type: 'Sensor' });
const viharB = delhi('Vasant Vihar, Paschimi Marg', 7, { provider: 'airview', type: 'Sensor' });
const crri = delhi('CRRI Mathura Road', 2);
const lodhi = station({ name: 'Lodhi Road', city: 'New Delhi', ...northOf(HOME, 3) });
const silk = bengaluru('Silk Board', 1);
const hebbal = bengaluru('Hebbal', 10);
const ALL = [kunj, viharA, viharB, crri, lodhi, silk, hebbal];

const names = (r: { station: Station }[]) => r.map((s) => s.station.name);

beforeEach(() => {
  jest.mocked(cityRows).mockClear();
  jest.mocked(computeAqi).mockClear();
});

test('normalise trims, lowercases and collapses white space', () => {
  expect(normalise('  Vasant   VIHAR\t')).toBe('vasant vihar');
  expect(normalise('   ')).toBe('');
});

test('"vasant" returns the Delhi stations grouped under Delhi, and no Bengaluru one', () => {
  const r = search(searchIndex(snap(ALL)), 'vasant');
  expect(names(r.stations).sort()).toEqual(
    ['Vasant Kunj', 'Vasant Vihar, Paschimi Marg', 'Vasant Vihar, Sector A'].sort(),
  );
  expect(r.stations.every((s) => s.station.city === 'Delhi')).toBe(true);
  expect(r.sections).toHaveLength(1);
  expect(r.sections[0]!.city.group.city).toBe('Delhi');
  expect(r.sections[0]!.stations).toHaveLength(3);
  // Cities list only name matches: the section heading already names a station's
  // city (device check F7, coordinator call).
  expect(r.cities).toEqual([]);
});

test('matching ignores case and outer or repeated spaces', () => {
  const index = searchIndex(snap(ALL));
  const base = search(index, 'Delhi');
  expect(search(index, 'DELHI')).toEqual(base);
  expect(search(index, '  delhi ')).toEqual(base);
  expect(names(search(index, 'vasant   vihar').stations)).toHaveLength(2);
});

test('"delhi" lists Delhi and New Delhi as two cities, and their stations by city name', () => {
  const r = search(searchIndex(snap(ALL)), 'delhi');
  expect(r.cities.map((c) => c.group.city)).toEqual(['Delhi', 'New Delhi']);
  expect(r.stations).toHaveLength(5);
  expect(r.sections.map((s) => s.city.group.city)).toEqual(['Delhi', 'New Delhi']);
});

test('a start match ranks before a word-start match, and both before any other match', () => {
  const stations = [
    delhi('Okhlavihar', 1),
    delhi('Vasant Vihar', 2),
    delhi('Viharpur', 3),
    delhi('Zoo Vihar Gate', 4),
  ];
  const r = search(searchIndex(snap(stations)), 'vihar');
  expect(names(r.stations)).toEqual(['Viharpur', 'Vasant Vihar', 'Zoo Vihar Gate', 'Okhlavihar']);
});

test('the city name counts as a match for a station, at its own rank', () => {
  const r = search(searchIndex(snap([crri, silk])), 'beng');
  expect(names(r.stations)).toEqual(['Silk Board']);
});

test(`at most ${SEARCH_MAX} stations come back`, () => {
  const many = Array.from({ length: 40 }, (_, i) => delhi(`Ward ${i}`, i / 10));
  expect(search(searchIndex(snap(many)), 'ward').stations).toHaveLength(SEARCH_MAX);
});

test('an empty or blank query lists nothing', () => {
  const index = searchIndex(snap(ALL));
  for (const q of ['', '   ']) {
    expect(search(index, q)).toEqual({ cities: [], stations: [], sections: [] });
  }
});

test('a reporting station has its AQI; a stale or silent one has none', () => {
  const stale = delhi('Vasant Stale', 5, { last_seen: seen(200), pm25: 300 });
  const quiet = silent({ name: 'Vasant Quiet', ...northOf(HOME, 4) });
  const r = search(searchIndex(snap([kunj, stale, quiet])), 'vasant');
  const byName = new Map(r.stations.map((s) => [s.station.name, s.aqi]));
  expect(byName.get('Vasant Kunj')).toEqual(computeAqi({ pm25: 160 }));
  expect(byName.get('Vasant Stale')).toBeNull();
  expect(byName.get('Vasant Quiet')).toBeNull();
});

test('a station without coordinates is not listed', () => {
  const lost = delhi('Vasant Lost', 0, { lat: null, lon: null });
  expect(names(search(searchIndex(snap([kunj, lost])), 'vasant').stations)).toEqual([
    'Vasant Kunj',
  ]);
});

test('a city whose monitors are all stale is listed with no reading at their centroid', () => {
  const a = station({ name: 'Kolar A', city: 'Kolar', lat: 13.1, lon: 78.1, last_seen: seen(200) });
  const b = station({ name: 'Kolar B', city: 'Kolar', lat: 13.2, lon: 78.2, last_seen: seen(300) });
  const r = search(searchIndex(snap([a, b, crri])), 'kolar');
  expect(r.cities).toHaveLength(1);
  const [kolar] = r.cities;
  expect(kolar!.aqi).toBeNull();
  expect(kolar!.count).toBe(0);
  expect(kolar!.group.centroid.lat).toBeCloseTo(13.15);
  expect(kolar!.group.centroid.lon).toBeCloseTo(78.15);
  expect(r.sections[0]!.city).toBe(kolar);
});

test('a reporting city carries cityAverage’s AQI and count', () => {
  const index = searchIndex(snap(ALL));
  const [city] = search(index, 'delhi').cities;
  const average = cityAverage(city!.group)!;
  expect(city!.aqi).toEqual(average.aqi);
  expect(city!.count).toBe(4);
  expect(city!.near).toBeNull();
});

test('two Aurangabads 1,086 km apart are two rows, told apart by a station name', () => {
  const maharashtra = station({
    name: 'Rachnakar Colony',
    city: 'Aurangabad',
    lat: 19.88,
    lon: 75.34,
  });
  const bihar = station({ name: 'Gurdeo Nagar', city: 'Aurangabad', lat: 24.75, lon: 84.37 });
  const r = search(searchIndex(snap([maharashtra, bihar])), 'aurangabad');
  expect(r.cities.map((c) => c.near).sort()).toEqual(['Gurdeo Nagar', 'Rachnakar Colony']);
  expect(new Set(r.cities.map((c) => c.key)).size).toBe(2);
  // Each station sits under its own Aurangabad.
  for (const s of r.stations) expect(s.city.group.stations).toContain(s.station);
});

test('a stale station of a reporting city is listed under that city', () => {
  const old = delhi('Vasant Old', 6, { last_seen: seen(200) });
  const r = search(searchIndex(snap([kunj, crri, old])), 'vasant old');
  expect(r.stations).toHaveLength(1);
  expect(r.stations[0]!.city.group.city).toBe('Delhi');
  expect(r.stations[0]!.city.aqi).not.toBeNull();
});

test('the index is built once per snapshot; a new query re-runs no station pass', () => {
  const snapshot = snap(ALL);
  jest.mocked(cityRows).mockClear();
  jest.mocked(computeAqi).mockClear();
  const index = searchIndex(snapshot);
  expect(searchIndex(snapshot)).toBe(index);
  expect(jest.mocked(cityRows)).toHaveBeenCalledTimes(1);
  const built = jest.mocked(computeAqi).mock.calls.length;
  expect(built).toBeGreaterThan(0);
  search(index, 'vasant');
  search(index, 'delhi');
  search(index, 'd');
  expect(jest.mocked(cityRows)).toHaveBeenCalledTimes(1);
  expect(jest.mocked(computeAqi)).toHaveBeenCalledTimes(built);
  expect(searchIndex(snap(ALL))).not.toBe(index);
});

// Review pass 1, N3: a word starts after a character that is not a letter, mark or
// number in any script, so an uncased script such as Devanagari ranks right.
test.each([
  ['दिल्ली', 'ल्ली', 2], // inside the word, after a vowel sign
  ['नई दिल्ली', 'दिल्ली', 1], // after a space
  ['आनंद विहार', 'विहार', 1],
  ['sector 62', '2', 2], // inside a number
  ['vasant vihar, sector a', 'sector', 1],
  ['okhlavihar', 'vihar', 2],
])('matchRank(%s, %s) is %d', (field, q, rank) => {
  expect(matchRank(normalise(field), normalise(q))).toBe(rank);
});
