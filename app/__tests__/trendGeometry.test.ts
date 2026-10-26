import { BANDS, CLOCK_SKEW_MINUTES, RUN_GAP_MINUTES, splitRuns, type Point } from '@airtruth/aqi';
import fc from 'fast-check';

import {
  chartFrame,
  labelledThresholds,
  linePaths,
  nearestIndex,
  thresholds,
  ticks,
  xOf,
  yDomain,
  yOf,
} from '../src/trend/geometry';
import { ist } from '../test/trendFixtures';

const MIN = 60_000;
const now = ist('23:50');
const pt = (hhmm: string, aqi: number, date?: string): Point => ({ t: ist(hhmm, date), aqi });

describe('yDomain and thresholds (D12)', () => {
  test('the mockup day (186 to 412) spans 100 to 500 with lines at 200, 300 and 400', () => {
    const points = [pt('07:00', 412), pt('14:00', 186), pt('20:00', 300)];
    expect(yDomain(points)).toEqual({ lo: 100, hi: 500 });
    const frame = chartFrame(points, now, 220, 90);
    expect(thresholds(frame).map(({ aqi, band }) => [aqi, band])).toEqual([
      [200, 'poor'],
      [300, 'very_poor'],
      [400, 'severe'],
    ]);
  });

  test('a flat day on a boundary still gets a band of height', () => {
    expect(yDomain([pt('10:00', 100), pt('11:00', 100)])).toEqual({ lo: 100, hi: 200 });
    expect(yDomain([pt('10:00', 500)])).toEqual({ lo: 400, hi: 500 });
    expect(yDomain([pt('10:00', 0)])).toEqual({ lo: 0, hi: 50 });
    expect(yDomain([pt('10:00', 150)])).toEqual({ lo: 100, hi: 200 });
  });

  test('no points: the whole scale', () => {
    expect(yDomain([])).toEqual({ lo: 0, hi: 500 });
  });
});

describe('ticks (D12)', () => {
  test('whole IST hours 18, 12 and 6 hours before now', () => {
    expect(ticks(ist('02:37', '2026-10-24'))).toEqual([ist('08:00'), ist('14:00'), ist('20:00')]);
    expect(ticks(ist('14:00'))).toEqual([ist('20:00', '2026-10-22'), ist('02:00'), ist('08:00')]);
  });
});

describe('linePaths (D12)', () => {
  const frame = (points: Point[]) => chartFrame(points, now, 240, 100);

  test('one path per run; an outage over RUN_GAP_MINUTES breaks the line', () => {
    const points = [
      pt('10:00', 150),
      pt('10:15', 160),
      pt('10:30', 170),
      // 45 minutes later: an outage
      pt('11:15', 180),
      pt('11:30', 190),
    ];
    const paths = linePaths(frame(points), points);
    expect(paths).toHaveLength(2);
    expect(paths[0]!.line.match(/[ML]/g)).toEqual(['M', 'L', 'L']);
    expect(paths[1]!.line.match(/[ML]/g)).toEqual(['M', 'L']);
    expect(paths[0]!.area.endsWith('Z')).toBe(true);
    expect(paths.every((p) => p.dot === null)).toBe(true);
  });

  test('a gap of exactly RUN_GAP_MINUTES is one missed reading and stays joined', () => {
    const points = [pt('10:00', 150), pt('10:30', 160)];
    expect(RUN_GAP_MINUTES).toBe(30);
    expect(linePaths(frame(points), points)).toHaveLength(1);
  });

  test('a lone reading is a dot', () => {
    const points = [pt('10:00', 150), pt('12:00', 160), pt('12:15', 170)];
    const paths = linePaths(frame(points), points);
    // Path coordinates are rounded to 0.1.
    expect(paths[0]!.dot?.x).toBeCloseTo(xOf(frame(points), ist('10:00')), 1);
    expect(paths[0]!.dot?.y).toBeCloseTo(yOf(frame(points), 150), 1);
    expect(paths[1]!.dot).toBeNull();
  });
});

describe('nearestIndex (D13)', () => {
  test('picks the reading nearest in x, -1 with none', () => {
    const points = [pt('10:00', 150), pt('14:00', 186), pt('20:00', 300)];
    const f = chartFrame(points, now, 240, 100);
    expect(nearestIndex(f, points, xOf(f, ist('13:00')))).toBe(1);
    expect(nearestIndex(f, points, -50)).toBe(0);
    expect(nearestIndex(f, points, 10_000)).toBe(2);
    expect(nearestIndex(f, [], 50)).toBe(-1);
  });
});

// Points as trendDay can return them: inside (now - 24 h, now + skew], AQI 0..500.
const recentPoint: fc.Arbitrary<Point> = fc.record({
  t: fc
    .integer({ min: -24 * 60 + 1, max: CLOCK_SKEW_MINUTES })
    .map((m) => new Date(now.getTime() + m * MIN)),
  aqi: fc.integer({ min: 0, max: 500 }),
});
const sorted = (pts: Point[]) => [...pts].sort((a, b) => a.t.getTime() - b.t.getTime());

describe('chart scaling over any point set', () => {
  test('every point maps inside the frame', () => {
    fc.assert(
      fc.property(
        fc.array(recentPoint, { minLength: 1, maxLength: 120 }),
        fc.integer({ min: 1, max: 2000 }),
        fc.integer({ min: 20, max: 600 }),
        (pts, width, height) => {
          const f = chartFrame(pts, now, width, height);
          for (const p of pts) {
            const x = xOf(f, p.t);
            const y = yOf(f, p.aqi);
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(width);
            expect(y).toBeGreaterThanOrEqual(f.top);
            expect(y).toBeLessThanOrEqual(f.bottom);
          }
          expect(f.lo).toBeLessThanOrEqual(Math.min(...pts.map((p) => p.aqi)));
          expect(f.hi).toBeGreaterThanOrEqual(Math.max(...pts.map((p) => p.aqi)));
          expect(f.hi).toBeGreaterThan(f.lo);
        },
      ),
    );
  });

  test('x grows with time and y falls as AQI rises', () => {
    fc.assert(
      fc.property(fc.array(recentPoint, { minLength: 2, maxLength: 60 }), (pts) => {
        const f = chartFrame(pts, now, 300, 120);
        const s = sorted(pts);
        for (let i = 1; i < s.length; i += 1) {
          expect(xOf(f, s[i]!.t)).toBeGreaterThanOrEqual(xOf(f, s[i - 1]!.t));
        }
        const byAqi = [...pts].sort((a, b) => a.aqi - b.aqi);
        for (let i = 1; i < byAqi.length; i += 1) {
          expect(yOf(f, byAqi[i]!.aqi)).toBeLessThanOrEqual(yOf(f, byAqi[i - 1]!.aqi));
        }
      }),
    );
  });

  test('every path coordinate is a finite number inside the frame', () => {
    fc.assert(
      fc.property(fc.array(recentPoint, { maxLength: 96 }), (pts) => {
        const s = sorted(pts);
        const f = chartFrame(s, now, 320, 140);
        for (const p of linePaths(f, s)) {
          const nums = `${p.line} ${p.area}`.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
          for (const n of nums) {
            expect(Number.isFinite(n)).toBe(true);
            expect(n).toBeGreaterThanOrEqual(0);
            expect(n).toBeLessThanOrEqual(320);
          }
        }
      }),
    );
  });

  test('nearestIndex always returns a reading no further than any other', () => {
    fc.assert(
      fc.property(
        fc.array(recentPoint, { minLength: 1, maxLength: 60 }),
        fc.double({ min: -100, max: 500, noNaN: true }),
        (pts, x) => {
          const s = sorted(pts);
          const f = chartFrame(s, now, 400, 100);
          const i = nearestIndex(f, s, x);
          const best = Math.abs(xOf(f, s[i]!.t) - x);
          for (const p of s) expect(best).toBeLessThanOrEqual(Math.abs(xOf(f, p.t) - x));
        },
      ),
    );
  });
});

describe('shared domain rules (review item 6)', () => {
  test('the y axis snaps to the edges in BANDS', () => {
    // A day spanning exactly one band shows exactly that band.
    for (const b of BANDS) {
      const day = [
        { t: now, aqi: b.min },
        { t: now, aqi: b.max },
      ];
      expect(yDomain(day)).toEqual({ lo: b.min === 0 ? 0 : b.min - 1, hi: b.max });
    }
  });

  test('the line breaks exactly where splitRuns (bestWindow’s split) does', () => {
    fc.assert(
      fc.property(fc.array(recentPoint, { maxLength: 96 }), (pts) => {
        const s = sorted(pts).filter(
          (p, i, all) => i === 0 || p.t.getTime() !== all[i - 1]!.t.getTime(),
        );
        const f = chartFrame(s, now, 320, 140);
        expect(linePaths(f, s)).toHaveLength(splitRuns(s).length);
      }),
    );
  });
});

describe('label gutter and label spacing (review 2, items 2 and 4)', () => {
  test('with a left gutter, every reading maps right of it and the line spans the rest', () => {
    fc.assert(
      fc.property(
        fc.array(recentPoint, { minLength: 1, maxLength: 96 }),
        fc.integer({ min: 0, max: 120 }),
        (pts, left) => {
          const f = chartFrame(pts, now, 320, 140, left);
          for (const p of pts) {
            expect(xOf(f, p.t)).toBeGreaterThanOrEqual(left);
            expect(xOf(f, p.t)).toBeLessThanOrEqual(320);
          }
          expect(xOf(f, new Date(now.getTime() - 24 * 60 * MIN))).toBe(left);
          expect(xOf(f, now)).toBe(320);
        },
      ),
    );
  });

  test('a label whose box would overlap the one above it is skipped; the lines stay', () => {
    // 20..450 on a 140-high plot: 0..500 range, 50 and 100 only ~13 apart
    const pts = [
      { t: ist('10:00'), aqi: 20 },
      { t: ist('11:00'), aqi: 450 },
    ];
    const f = chartFrame(pts, now, 240, 140);
    const lines = thresholds(f);
    expect(lines.map((l) => l.aqi)).toEqual([50, 100, 200, 300, 400]);
    const shown = labelledThresholds(lines, 15).map((l) => l.aqi);
    expect(shown).toEqual([100, 200, 300, 400]);
    // a small font fits them all
    expect(labelledThresholds(lines, 10).map((l) => l.aqi)).toEqual([50, 100, 200, 300, 400]);
  });

  test('property: kept labels never overlap, and the top one is always kept', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.double({ min: 0, max: 400, noNaN: true }), { maxLength: 8 }),
        fc.double({ min: 1, max: 60, noNaN: true }),
        (ys, h) => {
          const lines = ys.map((y, i) => ({ aqi: i, y, band: 'poor' as const }));
          const kept = labelledThresholds(lines, h);
          const sortedY = kept.map((l) => l.y).sort((a, b) => a - b);
          for (let i = 1; i < sortedY.length; i += 1) {
            expect(sortedY[i]! - sortedY[i - 1]!).toBeGreaterThanOrEqual(h);
          }
          if (ys.length > 0) expect(sortedY[0]).toBe(Math.min(...ys));
        },
      ),
    );
  });
});
