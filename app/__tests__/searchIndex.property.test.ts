import { hasLocation, type Station } from '@airtruth/aqi';
import fc from 'fast-check';

import { matchRank, normalise, search, SEARCH_MAX, searchIndex } from '../src/search/index';
import { HOME, northOf, seen, snap, station } from '../test/stations';

// Task 15, D4: matching and capping over random names, cities and queries. A small
// alphabet makes collisions, shared prefixes and over-full result lists common.
const word = fc.string({ unit: fc.constantFrom('a', 'b', 'c', 'A', 'B', ' '), maxLength: 8 });
const query = fc.string({
  unit: fc.constantFrom('a', 'b', 'c', 'B', ' '),
  minLength: 1,
  maxLength: 3,
});
const city = fc.constantFrom('Delhi', 'New Delhi', 'abc', 'Cab', 'Regional');

const stationArb = fc
  .record({
    name: word.filter((w) => w.trim() !== ''),
    city,
    km: fc.double({ min: 0, max: 120, noNaN: true }),
    minutesAgo: fc.constantFrom(5, 60, 200),
    located: fc.boolean(),
  })
  .map(({ name, city: c, km, minutesAgo, located }) =>
    station({
      name,
      city: c,
      ...(located ? northOf(HOME, km) : { lat: null, lon: null }),
      last_seen: seen(minutesAgo),
    }),
  );

const contains = (s: Station, q: string) =>
  normalise(s.name).includes(q) || normalise(s.city).includes(q);

test('results match the query, are capped, unique, ranked, and complete under the cap', () => {
  fc.assert(
    fc.property(fc.array(stationArb, { maxLength: 60 }), query, (stations, raw) => {
      const q = normalise(raw);
      const index = searchIndex(snap(stations));
      const r = search(index, raw);
      if (q === '') return r.stations.length === 0 && r.cities.length === 0;
      // Every station result contains the query in its name or city, case-blind.
      expect(r.stations.every((s) => contains(s.station, q))).toBe(true);
      expect(r.stations.length).toBeLessThanOrEqual(SEARCH_MAX);
      expect(r.cities.length).toBeLessThanOrEqual(SEARCH_MAX);
      expect(new Set(r.stations.map((s) => s.key)).size).toBe(r.stations.length);
      expect(new Set(r.cities.map((c) => c.key)).size).toBe(r.cities.length);
      // Ranks never get better further down the list.
      const ranks = r.stations.map((s) =>
        Math.min(
          matchRank(normalise(s.station.name), q) ?? 9,
          matchRank(normalise(s.station.city), q) ?? 9,
        ),
      );
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      // Nothing that matches is dropped while the cap is not reached.
      const matching = stations.filter((s) => hasLocation(s) && contains(s, q));
      expect(r.stations).toHaveLength(Math.min(matching.length, SEARCH_MAX));
      // Sections hold exactly the station results, each under its own city.
      const sectioned = r.sections.flatMap((s) => s.stations);
      expect(sectioned.map((s) => s.key).sort()).toEqual(r.stations.map((s) => s.key).sort());
      expect(r.sections.every((s) => s.stations.every((x) => x.city === s.city))).toBe(true);
      return true;
    }),
  );
});

test('upper- and lower-case queries give the same results', () => {
  fc.assert(
    fc.property(fc.array(stationArb, { maxLength: 40 }), query, (stations, raw) => {
      const index = searchIndex(snap(stations));
      expect(search(index, raw.toUpperCase())).toEqual(search(index, raw.toLowerCase()));
    }),
  );
});

test('matchRank: null when absent, 0 at the start, at most 1 after a space, else 2', () => {
  fc.assert(
    fc.property(word, word, query, (before, after, raw) => {
      const q = normalise(raw);
      fc.pre(q !== '');
      const field = normalise(before + after);
      const r = matchRank(field, q);
      if (!field.includes(q)) expect(r).toBeNull();
      else if (field.startsWith(q)) expect(r).toBe(0);
      else if (field.includes(` ${q}`)) expect(r).toBe(1);
      // The alphabet has letters and spaces only, so any other match is inside a word.
      else expect(r).toBe(2);
    }),
  );
});

// Review pass 1, N5: the Cities section lists the name matches by rank, then the
// cities of the stations found, each once.
test('cities: name matches by rank first, then the matched stations’ cities', () => {
  fc.assert(
    fc.property(fc.array(stationArb, { maxLength: 60 }), query, (stations, raw) => {
      const q = normalise(raw);
      fc.pre(q !== '');
      const r = search(searchIndex(snap(stations)), raw);
      const ranks = r.cities.map((c) => matchRank(normalise(c.group.city), q));
      const firstOther = ranks.findIndex((x) => x === null);
      const named = firstOther === -1 ? ranks : ranks.slice(0, firstOther);
      const others = firstOther === -1 ? [] : r.cities.slice(firstOther);
      expect(named).toEqual([...named].sort((a, b) => (a ?? 9) - (b ?? 9)));
      // After the first city that does not match by name, none does.
      expect(others.every((c) => matchRank(normalise(c.group.city), q) === null)).toBe(true);
      // Each of those is the city of a station result.
      const stationCities = new Set(r.stations.map((s) => s.city));
      expect(others.every((c) => stationCities.has(c))).toBe(true);
    }),
  );
});
