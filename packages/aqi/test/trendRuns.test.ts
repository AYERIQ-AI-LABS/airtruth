import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  computeAqi,
  pointsFromRows,
  RUN_GAP_MINUTES,
  splitRuns,
  trendDay,
  type Point,
} from '../src';
import live from './fixtures/last24h-cpcb-103.json';

const MINUTE = 60_000;
const at = (hhmm: string) => new Date(`2026-10-23T${hhmm}:00+05:30`);
const pt = (hhmm: string, aqi = 100): Point => ({ t: at(hhmm), aqi });

describe('splitRuns (Task 17 review, item 6)', () => {
  test('splits where adjacent readings are over RUN_GAP_MINUTES apart', () => {
    const runs = splitRuns([pt('10:00'), pt('10:15'), pt('11:00'), pt('11:30'), pt('12:01')]);
    expect(runs.map((r) => r.map((p) => p.t))).toEqual([
      [at('10:00'), at('10:15')],
      [at('11:00'), at('11:30')],
      [at('12:01')],
    ]);
  });

  test('no points, no runs', () => {
    expect(splitRuns([])).toEqual([]);
  });

  test('bestWindow uses the same runs: a window never crosses a split', () => {
    // Two 2-hour stretches 45 minutes apart; the cleaner one is split from the rest.
    const pts: Point[] = [];
    for (let m = 0; m < 8 * 15; m += 15)
      pts.push({ t: new Date(at('08:00').getTime() + m * MINUTE), aqi: 300 });
    for (let m = 0; m < 8 * 15; m += 15)
      pts.push({ t: new Date(at('10:30').getTime() + m * MINUTE), aqi: 120 });
    const day = trendDay(pts, at('23:00'));
    const runs = splitRuns(day.points);
    expect(runs).toHaveLength(2);
    expect(day.window?.start).toEqual(runs[1]![0]!.t);
    expect(day.window?.end).toEqual(runs[1]!.at(-1)!.t);
  });

  test('property: runs concatenate to the input, gaps inside ≤ the limit, between > the limit', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 90 }), { maxLength: 60 }), (steps) => {
        let t = at('00:00').getTime();
        const pts = steps.map((s) => {
          t += s * MINUTE;
          return { t: new Date(t), aqi: 100 };
        });
        const runs = splitRuns(pts);
        expect(runs.flat()).toEqual(pts);
        const limit = RUN_GAP_MINUTES * MINUTE;
        for (const run of runs) {
          expect(run.length).toBeGreaterThan(0);
          for (let i = 1; i < run.length; i += 1) {
            expect(run[i]!.t.getTime() - run[i - 1]!.t.getTime()).toBeLessThanOrEqual(limit);
          }
        }
        for (let i = 1; i < runs.length; i += 1) {
          expect(runs[i]![0]!.t.getTime() - runs[i - 1]!.at(-1)!.t.getTime()).toBeGreaterThan(
            limit,
          );
        }
      }),
    );
  });
});

describe('pointsFromRows on the live CPCB 103 file (review item 7d)', () => {
  type Row = [string, ...(number | null)[]];
  const rows = live.data as Row[];
  const points = pointsFromRows(live.meta.columns, rows);

  test('every row gives a finite point at its own time', () => {
    expect(points).toHaveLength(rows.length);
    points.forEach((p, i) => {
      expect(Number.isFinite(p.aqi)).toBe(true);
      expect(p.t.getTime()).toBe(Date.parse(rows[i]![0]));
    });
  });

  test('AQI and complete follow the pollutant columns present (PM2.5, PM10, NO2, CO, O3)', () => {
    const col = (name: string) => live.meta.columns.indexOf(name);
    points.forEach((p, i) => {
      const r = rows[i]!;
      const value = (name: string) => r[col(name)] as number | null;
      const expected = computeAqi({
        pm25: value('pm25'),
        pm10: value('pm10'),
        no2: value('no2'),
        so2: value('so2'),
        co: value('co'),
        o3: value('o3'),
        nh3: value('nh3'),
      });
      expect(p).toMatchObject({ aqi: expected!.aqi, capped: expected!.capped, complete: true });
    });
  });
});
