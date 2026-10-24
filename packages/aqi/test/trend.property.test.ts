import fc from 'fast-check';
import { expect, test } from 'vitest';
import { CLOCK_SKEW_MINUTES } from '../src/station';
import { recentPoints, type Point } from '../src/trend';

const MINUTE = 60_000;
const now = new Date('2026-10-24T09:00:00+05:30');

// Dates within ±3 days of `now`, on a 15-minute grid so duplicate timestamps are common;
// fc.date also yields invalid dates by default.
const point: fc.Arbitrary<Point> = fc.record({
  t: fc.oneof(
    fc.integer({ min: -3 * 96, max: 3 * 96 }).map((k) => new Date(now.getTime() + k * 15 * MINUTE)),
    fc.date({
      min: new Date(now.getTime() - 3 * 1440 * MINUTE),
      max: new Date(now.getTime() + 3 * 1440 * MINUTE),
    }),
  ),
  aqi: fc.integer({ min: 0, max: 500 }),
});

/** An array together with a full-length shuffle of it. */
const withShuffle = <T>(arb: fc.Arbitrary<T[]>) =>
  arb.chain((a) =>
    fc.tuple(fc.constant(a), fc.shuffledSubarray(a, { minLength: a.length, maxLength: a.length })),
  );

test('recentPoints output is strictly ascending, inside the bounds, and order-independent', () => {
  fc.assert(
    fc.property(withShuffle(fc.array(point, { maxLength: 60 })), ([pts, shuffled]) => {
      const out = recentPoints(pts, now);
      for (let i = 1; i < out.length; i++) {
        expect(out[i]!.t.getTime()).toBeGreaterThan(out[i - 1]!.t.getTime());
      }
      for (const p of out) {
        expect(p.t.getTime()).toBeGreaterThan(now.getTime() - 24 * 60 * MINUTE);
        expect(p.t.getTime()).toBeLessThanOrEqual(now.getTime() + CLOCK_SKEW_MINUTES * MINUTE);
      }
      expect(recentPoints(shuffled, now)).toEqual(out);
    }),
  );
});

test('recentPoints keeps a point for every distinct valid timestamp in range', () => {
  fc.assert(
    fc.property(fc.array(point, { maxLength: 60 }), (pts) => {
      const lo = now.getTime() - 24 * 60 * MINUTE;
      const hi = now.getTime() + CLOCK_SKEW_MINUTES * MINUTE;
      const times = new Set(
        pts.map((p) => p.t.getTime()).filter((t) => Number.isFinite(t) && t > lo && t <= hi),
      );
      expect(recentPoints(pts, now)).toHaveLength(times.size);
    }),
  );
});
