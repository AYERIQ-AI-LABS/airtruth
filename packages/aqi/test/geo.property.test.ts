import fc from 'fast-check';
import { test } from 'vitest';
import { haversineKm, nearestCity, type CityGroup } from '../src';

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
