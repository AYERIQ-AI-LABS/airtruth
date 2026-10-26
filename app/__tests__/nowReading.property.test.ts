import {
  CLOCK_SKEW_MINUTES,
  haversineKm,
  NEAREST_MAX_KM,
  NOW_STALE_MINUTES,
  STALE_MINUTES,
  type LatLon,
} from '@airtruth/aqi';
import fc from 'fast-check';

import { readingAt, resolvePlaceReading, selectReading } from '../src/hooks/useNowReading';
import { HOME, MIN, northOf, NOW, seen, snap, station, stationPlace } from '../test/stations';

const now = new Date(NOW);

test('distance: one reporting station d km away → reading iff haversine <= 25, else no_monitor', () => {
  fc.assert(
    fc.property(fc.double({ min: 0, max: 60, noNaN: true }), (d) => {
      const s = station({ ...northOf(HOME, d) });
      const r = resolvePlaceReading(null, snap([s]), HOME, now);
      const km = haversineKm(HOME, s as LatLon);
      if (km > NEAREST_MAX_KM) return r.kind === 'no_monitor';
      return r.kind === 'reading' && r.distanceKm === km;
    }),
  );
});

test('the 25 km boundary is inclusive: the last position within 25 km is a reading, the next is not', () => {
  // Bisect on latitude down to adjacent doubles around exactly 25 km.
  let inside = northOf(HOME, 24.9).lat;
  let outside = northOf(HOME, 25.1).lat;
  const km = (lat: number) => haversineKm(HOME, { lat, lon: HOME.lon });
  for (let i = 0; i < 200; i += 1) {
    const mid = (inside + outside) / 2;
    if (mid === inside || mid === outside) break;
    if (km(mid) <= NEAREST_MAX_KM) inside = mid;
    else outside = mid;
  }
  expect(km(inside)).toBeLessThanOrEqual(NEAREST_MAX_KM);
  expect(km(outside)).toBeGreaterThan(NEAREST_MAX_KM);
  const at = (lat: number) =>
    resolvePlaceReading(null, snap([station({ lat, lon: HOME.lon })]), HOME, now).kind;
  expect(at(inside)).toBe('reading');
  expect(at(outside)).toBe('no_monitor');
});

test('age: a station a minutes old at asOf is chosen iff a <= 120, and stale iff its age at now > 90', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 240 }), fc.integer({ min: 0, max: 180 }), (a, later) => {
      const s = station({ last_seen: seen(a) });
      const r = resolvePlaceReading(null, snap([s]), HOME, new Date(NOW + later * MIN));
      if (a > STALE_MINUTES) return r.kind !== 'reading';
      const staleAtNow = a + later > NOW_STALE_MINUTES;
      return r.kind === 'reading' && r.stale === staleAtNow;
    }),
  );
});

test('clock skew: last_seen up to 10 minutes ahead reads as age 0; further ahead is never chosen', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 30 }), (ahead) => {
      const s = station({ last_seen: seen(-ahead) });
      const r = resolvePlaceReading(null, snap([s]), HOME, now);
      if (ahead > CLOCK_SKEW_MINUTES) return r.kind === 'no_monitor';
      return r.kind === 'reading' && r.ageMinutes === 0 && !r.stale;
    }),
  );
});

test('ageMinutes in a reading is never negative or NaN', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -30, max: 600 }),
      fc.integer({ min: 0, max: 600 }),
      (a, later) => {
        const s = station({ last_seen: seen(a) });
        const snapshot = snap([s]);
        const r = resolvePlaceReading(stationPlace(s), snapshot, null, new Date(NOW + later * MIN));
        return r.kind === 'reading' && !Number.isNaN(r.ageMinutes) && r.ageMinutes >= 0;
      },
    ),
  );
});

test('the clock only re-ages: the station chosen never depends on `now`', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          km: fc.double({ min: 0, max: 40, noNaN: true }),
          age: fc.integer({ min: 0, max: 200 }),
        }),
        {
          minLength: 1,
          maxLength: 6,
        },
      ),
      fc.integer({ min: 0, max: 24 * 60 }),
      (specs, later) => {
        const snapshot = snap(
          specs.map(({ km, age }) => station({ ...northOf(HOME, km), last_seen: seen(age) })),
        );
        // Resolved afresh at two clocks: selection runs as of the snapshot only.
        const early = resolvePlaceReading(null, snapshot, HOME, now);
        const late = resolvePlaceReading(null, snapshot, HOME, new Date(NOW + later * MIN));
        // And the memoised path agrees with it.
        const aged = readingAt(selectReading(null, snapshot, HOME), new Date(NOW + later * MIN));
        const pick = (r: typeof early) => ('station' in r ? r.station : null);
        return late.kind === early.kind && pick(late) === pick(early) && pick(aged) === pick(early);
      },
    ),
  );
});
