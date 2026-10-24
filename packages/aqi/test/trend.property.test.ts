import fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  bandFor,
  bandIndex,
  BANDS,
  CLOCK_SKEW_MINUTES,
  recentPoints,
  RUN_GAP_MINUTES,
  trendArrow,
  trendDay,
  type Point,
} from '../src';
import { bestWindow, climbAfter, summarize } from '../src/trend';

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
/**
 * An AQI, often one of a few values per band, so flat stretches and band changes next to the
 * best window (the D9 grow rule's cases) come up often. Random integers alone rarely reach them.
 */
const aqi = fc.oneof(fc.integer({ min: 0, max: 500 }), fc.constantFrom(40, 90, 150, 200, 300, 450));
/** Gap-free readings on the 15-minute grid, starting 12 hours before `now`. */
const run = fc
  .array(aqi, { minLength: 8, maxLength: 40 })
  .map((aqis) =>
    aqis.map((aqi, i) => ({ t: new Date(now.getTime() - 48 * QUARTER + i * QUARTER), aqi })),
  );

/**
 * Normalised readings with gaps. Most steps are 15 or 30 minutes (30 is a missed reading and
 * keeps the run); some are 45 minutes (just over `RUN_GAP_MINUTES`) or a 3-hour outage. So runs
 * of 8 or more are common, often hold a 30-minute step, and split right at the boundary.
 */
const gappy = fc
  .array(
    fc.record({
      aqi,
      step: fc.oneof(
        { arbitrary: fc.constantFrom(1, 2), weight: 8 },
        { arbitrary: fc.constantFrom(3, 12), weight: 1 },
      ),
    }),
    { maxLength: 60 },
  )
  .map((steps) => {
    let t = now.getTime() - 23 * 60 * MINUTE;
    return steps.map(({ aqi, step }) => ({ t: new Date((t += step * QUARTER)), aqi }));
  });

/** Naive oracle for the outage rule: consecutive readings at most `RUN_GAP_MINUTES` apart. */
function splitRuns(pts: Point[]): Point[][] {
  const out: Point[][] = [];
  for (const [k, p] of pts.entries()) {
    const gap = k > 0 ? p.t.getTime() - pts[k - 1]!.t.getTime() : Infinity;
    if (gap > RUN_GAP_MINUTES * MINUTE) out.push([p]);
    else out.at(-1)!.push(p);
  }
  return out;
}

interface Core {
  i: number;
  j: number;
  sum: number;
  len: number;
  /** The start time, so cores from different runs order by time. */
  t: number;
}

/** D3's ranking as one sort order: lowest mean (cross-multiplied), then longest, then earliest. */
const byRank = (a: Core, b: Core) => a.sum * b.len - b.sum * a.len || b.len - a.len || a.t - b.t;

/** Naive oracle: every window of at least 8 points of one run, ranked, and the first taken. */
function core(pts: Point[]): Core {
  const windows: Core[] = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 7; j < pts.length; j++) {
      const sum = pts.slice(i, j + 1).reduce((s, p) => s + p.aqi, 0);
      windows.push({ i, j, sum, len: j - i + 1, t: pts[i]!.t.getTime() });
    }
  }
  return windows.sort(byRank)[0]!;
}

/**
 * Checks `bestWindow(pts)` against the oracle core of one run: it contains the core, grows
 * only through readings in the core's band or a better one, stops at the first worse one, and
 * reports the rounded mean of exactly the readings it spans.
 */
function expectGrownCore(pts: Point[], c: Core) {
  const w = bestWindow(pts);
  expect(w).not.toBeNull();
  const coreBand = bandIndex(bandFor(Math.round(c.sum / c.len)));
  // growing never lowers the mean (the core is the minimum) or lifts it past the core's band
  expect(bandIndex(w!.band)).toBe(coreBand);
  expect(w!.band).toBe(bandFor(w!.meanAqi));
  const s = pts.findIndex((p) => p.t.getTime() === w!.start.getTime());
  const e = pts.findIndex((p) => p.t.getTime() === w!.end.getTime());
  const span = pts.slice(s, e + 1);
  expect(w!.meanAqi).toBe(Math.round(span.reduce((sum, p) => sum + p.aqi, 0) / span.length));
  expect(s).toBeLessThanOrEqual(c.i);
  expect(e).toBeGreaterThanOrEqual(c.j);
  for (let k = s; k <= e; k++) {
    expect(bandIndex(bandFor(pts[k]!.aqi)) <= coreBand || (k >= c.i && k <= c.j)).toBe(true);
  }
  if (s > 0) expect(bandIndex(bandFor(pts[s - 1]!.aqi))).toBeGreaterThan(coreBand);
  if (e < pts.length - 1) expect(bandIndex(bandFor(pts[e + 1]!.aqi))).toBeGreaterThan(coreBand);
}

test('bestWindow contains the oracle core, grows through its band or better, and stops after', () => {
  fc.assert(
    fc.property(run, (pts) => expectGrownCore(pts, core(pts))),
    { numRuns: 1000 },
  );
});

test('bestWindow never spans an outage and picks the best core across runs', () => {
  fc.assert(
    fc.property(gappy, (pts) => {
      const [best] = splitRuns(pts)
        .filter((r) => r.length >= 8)
        .map((r) => ({ r, c: core(r) }))
        .sort((a, b) => byRank(a.c, b.c));
      if (!best) {
        expect(bestWindow(pts)).toBeNull();
        return;
      }
      // The window lies inside the best run, so checking it against that run alone is exact.
      const w = bestWindow(pts)!;
      expect(bestWindow(best.r)).toEqual(w);
      expectGrownCore(best.r, best.c);
    }),
    { numRuns: 1000 },
  );
});

test('climbAfter is the first worse-band reading after the window end, stopping at an outage', () => {
  const band = fc.constantFrom(...BANDS.map((b) => b.band));
  fc.assert(
    fc.property(gappy, fc.nat(), band, (pts, k, b) => {
      if (pts.length === 0) return;
      const end = pts[k % pts.length]!.t;
      const later = pts.filter((x) => x.t.getTime() > end.getTime());
      const before = [end, ...later.map((x) => x.t)];
      // the first later reading that opens an outage, and the first in a worse band
      const outage = later.findIndex(
        (x, n) => x.t.getTime() - before[n]!.getTime() > RUN_GAP_MINUTES * MINUTE,
      );
      const worse = later.findIndex((x) => bandIndex(bandFor(x.aqi)) > bandIndex(b));
      const expected = worse >= 0 && (outage < 0 || worse < outage) ? later[worse]!.t : null;
      expect(climbAfter(pts, { end, band: b })).toEqual(expected);
    }),
  );
});

test('trendDay does not depend on input order', () => {
  const day = fc.oneof(run, gappy);
  fc.assert(
    fc.property(withShuffle(day), ([pts, shuffled]) => {
      expect(trendDay(shuffled, now)).toEqual(trendDay(pts, now));
    }),
  );
});

test('summarize mean lies between the low and the peak', () => {
  fc.assert(
    fc.property(fc.array(point, { minLength: 1, maxLength: 60 }), (pts) => {
      const s = summarize(recentPoints(pts, now));
      if (s === null) return; // no point was valid and inside the last 24 hours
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
