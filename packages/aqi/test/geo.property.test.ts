import fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  cityGroups,
  cityKey,
  cityLookup,
  cityRows,
  findCity,
  hasLocation,
  haversineKm,
  nearestCity,
  type CityGroup,
  type Station,
} from '../src';

const indiaPoint = fc.record({
  lat: fc.double({ min: 6, max: 37, noNaN: true }),
  lon: fc.double({ min: 68, max: 98, noNaN: true }),
});

test('nearestCity distance is the minimum haversine over all groups', () => {
  fc.assert(
    fc.property(
      fc.array(indiaPoint, { minLength: 1, maxLength: 30 }),
      indiaPoint,
      (centroids, at) => {
        const groups: CityGroup[] = centroids.map((c, i) => ({
          city: `c${i}`,
          centroid: c,
          stations: [],
        }));
        const best = nearestCity(groups, at);
        if (best === null) return false;
        return (
          best.distanceKm === haversineKm(at, best.group.centroid) &&
          groups.every((g) => best.distanceKm <= haversineKm(at, g.centroid))
        );
      },
    ),
  );
});

// Task 15, D5, D6: Search's city rows and the row each station is filed under.
const cityName = fc.constantFrom('Delhi', 'delhi ', 'New Delhi', 'Kolar', 'Aurangabad');
const nowMs = Date.parse('2026-10-26T12:00:00Z');
const stationArb = fc
  .record({
    id: fc.uuid(),
    city: cityName,
    // Unlocated stations too, so the hasLocation skips are exercised (review pass 2, N-N4).
    lat: fc.option(fc.double({ min: 12, max: 30, noNaN: true }), { nil: null }),
    lon: fc.option(fc.double({ min: 75, max: 85, noNaN: true }), { nil: null }),
    minutesAgo: fc.constantFrom(5, 200),
    pm25: fc.option(fc.integer({ min: 0, max: 500 }), { nil: null }),
  })
  .map(({ id, city, lat, lon, minutesAgo, pm25 }): Station => ({
    id,
    name: id.slice(0, 6),
    city,
    lat,
    lon,
    provider: 'cpcb',
    type: 'Reference Station',
    last_seen: new Date(nowMs - minutesAgo * 60_000).toISOString(),
    pm25,
  }));

test('every located station has a same-name row, the nearest one; rows are reporting first', () => {
  fc.assert(
    fc.property(fc.array(stationArb, { maxLength: 40 }), (stations) => {
      const now = new Date(nowMs);
      const reporting = cityGroups(stations, now);
      const rows = cityRows(stations, now, reporting);
      const lookup = cityLookup(rows);
      // Reporting rows first, each with its average; then rows with no counterpart.
      const firstQuiet = rows.findIndex((r) => r.average === null);
      const quiet = firstQuiet === -1 ? [] : rows.slice(firstQuiet);
      expect(rows.slice(0, reporting.length).map((r) => r.group)).toEqual(reporting);
      expect(quiet).toHaveLength(rows.length - reporting.length);
      for (const r of quiet) {
        expect(r.average).toBeNull();
        expect(findCity(reporting, r.group.city, r.group.centroid)).toBeNull();
      }
      for (const s of stations) {
        if (!hasLocation(s)) continue;
        const row = lookup(s);
        expect(row).not.toBeNull();
        expect(cityKey(row!.group.city)).toBe(cityKey(s.city));
        const same = rows.filter((r) => cityKey(r.group.city) === cityKey(s.city));
        const best = Math.min(...same.map((r) => haversineKm(s, r.group.centroid)));
        expect(haversineKm(s, row!.group.centroid)).toBe(best);
      }
    }),
  );
});

test('cityRows and cityLookup ignore stations without a location', () => {
  fc.assert(
    fc.property(fc.array(stationArb, { maxLength: 40 }), (stations) => {
      const now = new Date(nowMs);
      const rows = cityRows(stations, now);
      const placed = rows.flatMap((r) => r.group.stations);
      expect(placed.every((s) => hasLocation(s))).toBe(true);
      // Dropping the unlocated stations changes nothing.
      expect(
        cityRows(
          stations.filter((s) => hasLocation(s)),
          now,
        ),
      ).toEqual(rows);
    }),
  );
});
