import fc from 'fast-check';
import { expect, test } from 'vitest';
import { trendDay, type Point } from '../src';
import { bestWindow, climbAfter } from '../src/trend';

// Owner decision, 26 October (Task 5 D9 revised): the core grows only through readings no worse
// than the core's own worst reading, not through its whole band.

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`);

test('a steady Moderate day keeps the window at the dip, not the whole day (Greater Noida, device check)', () => {
  // 16:15 on the 23rd to 16:00 on the 24th: Poor until 19:30, then Moderate (101-200) from
  // 19:45 to 14:00 with a dip from 03:00 to 04:45, then Poor again.
  const start = at('2026-10-23', '16:15').getTime();
  const dip = [112, 115, 113, 118, 116, 114, 117, 115];
  const pts: Point[] = Array.from({ length: 96 }, (_, k) => {
    const t = new Date(start + k * QUARTER);
    const mins = k * 15 + 16 * 60 + 15; // minutes since 00:00 on the 23rd
    let aqi: number;
    if (mins < 19 * 60 + 45 || mins > 24 * 60 + 14 * 60) aqi = 240;
    else if (mins >= 27 * 60 && mins < 29 * 60) aqi = dip[(mins - 27 * 60) / 15]!;
    else aqi = 150 + ((k * 37) % 50); // 150..199, always Moderate
    return { t, aqi };
  });
  const now = at('2026-10-24', '16:05');
  const day = trendDay(pts, now);
  expect(day.window).toEqual({
    start: at('2026-10-24', '03:00'),
    end: at('2026-10-24', '04:45'),
    meanAqi: 115,
    band: 'moderate',
  });
  // climbAfter still names when the air leaves the window's band: Poor from 14:15.
  expect(day.climb).toEqual(at('2026-10-24', '14:15'));
});

test('grows through neighbours no worse than the core’s worst reading, and stops at the first worse', () => {
  const base = at('2026-10-23', '10:00').getTime();
  // 160, then 120 ×8 with a worst of 130, then 125, 130, 131
  const aqis = [160, 120, 125, 130, 118, 120, 122, 119, 121, 125, 130, 131];
  const pts = aqis.map((aqi, k) => ({ t: new Date(base + k * QUARTER), aqi }));
  const w = bestWindow(pts)!;
  // the core is k = 1..8 (mean 121.9, worst 130); growth adds k = 9 and 10 (125, 130) and
  // stops at 160 before and 131 after, though both are Moderate like the core
  expect(w.start).toEqual(pts[1]!.t);
  expect(w.end).toEqual(pts[10]!.t);
  expect(climbAfter(pts, w)).toBeNull(); // 131 is still Moderate
});

const aqi = fc.oneof(fc.integer({ min: 0, max: 500 }), fc.constantFrom(40, 90, 150, 200, 300, 450));
const run = fc.array(aqi, { minLength: 8, maxLength: 40 }).map((aqis) => {
  const t0 = at('2026-10-24', '00:00').getTime();
  return aqis.map((a, k) => ({ t: new Date(t0 + k * QUARTER), aqi: a }));
});

/** Naive oracle: the lowest-mean window of 8+ points, longest then earliest on ties. */
function core(pts: Point[]): { i: number; j: number } {
  let best: { i: number; j: number; sum: number; len: number } | null = null;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 7; j < pts.length; j++) {
      const sum = pts.slice(i, j + 1).reduce((s, p) => s + p.aqi, 0);
      const len = j - i + 1;
      if (
        !best ||
        sum * best.len < best.sum * len ||
        (sum * best.len === best.sum * len && len > best.len)
      ) {
        best = { i, j, sum, len };
      }
    }
  }
  return best!;
}

test('property: the window contains the core, every reading in it is ≤ the core’s max, and it stops at a worse one', () => {
  fc.assert(
    fc.property(run, (pts) => {
      const c = core(pts);
      const coreMax = Math.max(...pts.slice(c.i, c.j + 1).map((p) => p.aqi));
      const w = bestWindow(pts)!;
      const s = pts.findIndex((p) => p.t.getTime() === w.start.getTime());
      const e = pts.findIndex((p) => p.t.getTime() === w.end.getTime());
      expect(s).toBeLessThanOrEqual(c.i);
      expect(e).toBeGreaterThanOrEqual(c.j);
      for (let k = s; k <= e; k++) expect(pts[k]!.aqi).toBeLessThanOrEqual(coreMax);
      if (s > 0) expect(pts[s - 1]!.aqi).toBeGreaterThan(coreMax);
      if (e < pts.length - 1) expect(pts[e + 1]!.aqi).toBeGreaterThan(coreMax);
    }),
    { numRuns: 1000 },
  );
});
