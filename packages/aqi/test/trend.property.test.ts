import fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  bandFor,
  bestWindow,
  CLOCK_SKEW_MINUTES,
  recentPoints,
  summarize,
  trendArrow,
  type Point,
} from '../src';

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

const QUARTER = 15 * MINUTE;
const run = fc
  .array(fc.integer({ min: 0, max: 500 }), { minLength: 8, maxLength: 40 })
  .map((aqis) => aqis.map((aqi, i) => ({ t: new Date(now.getTime() + i * QUARTER), aqi })));

/** Naive oracle: lowest mean (cross-multiplied), then longest, then earliest. */
function core(pts: Point[]): { i: number; j: number; sum: number } {
  let best = { i: 0, j: 7, sum: pts.slice(0, 8).reduce((s, p) => s + p.aqi, 0) };
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 7; j < pts.length; j++) {
      const sum = pts.slice(i, j + 1).reduce((s, p) => s + p.aqi, 0);
      const len = j - i + 1;
      const bestLen = best.j - best.i + 1;
      const cmp = sum * bestLen - best.sum * len;
      if (cmp < 0 || (cmp === 0 && len > bestLen)) best = { i, j, sum };
    }
  }
  return best;
}

test('bestWindow contains the oracle core, grows only through its band, and stops at it', () => {
  fc.assert(
    fc.property(run, (pts) => {
      const result = bestWindow(pts);
      expect(result).not.toBeNull();
      const w = result!;
      const c = core(pts);
      const coreBand = bandFor(Math.round(c.sum / (c.j - c.i + 1)));
      expect(w.band).toBe(coreBand);
      expect(w.band).toBe(bandFor(w.meanAqi));
      const s = pts.findIndex((p) => p.t.getTime() === w.start.getTime());
      const e = pts.findIndex((p) => p.t.getTime() === w.end.getTime());
      expect(s).toBeLessThanOrEqual(c.i);
      expect(e).toBeGreaterThanOrEqual(c.j);
      for (let k = s; k <= e; k++) {
        if (k < c.i || k > c.j) expect(bandFor(pts[k]!.aqi)).toBe(coreBand);
      }
      if (s > 0) expect(bandFor(pts[s - 1]!.aqi)).not.toBe(coreBand);
      if (e < pts.length - 1) expect(bandFor(pts[e + 1]!.aqi)).not.toBe(coreBand);
    }),
  );
});

test('bestWindow does not depend on input order', () => {
  fc.assert(
    fc.property(withShuffle(run), ([pts, shuffled]) => {
      expect(bestWindow(shuffled)).toEqual(bestWindow(pts));
    }),
  );
});

test('summarize mean lies between the low and the peak', () => {
  fc.assert(
    fc.property(fc.array(point, { minLength: 1, maxLength: 60 }), (pts) => {
      const s = summarize(pts);
      if (s === null) return; // every point was an invalid date
      expect(s.low.aqi).toBeLessThanOrEqual(s.mean);
      expect(s.mean).toBeLessThanOrEqual(s.peak.aqi);
    }),
  );
});

test('trendArrow does not depend on input order', () => {
  fc.assert(
    fc.property(withShuffle(fc.array(point, { maxLength: 60 })), ([pts, shuffled]) => {
      expect(trendArrow(shuffled, now)).toBe(trendArrow(pts, now));
    }),
  );
});
