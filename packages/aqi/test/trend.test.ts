import { describe, expect, test } from 'vitest';
import { recentPoints, type Point } from '../src/trend';

const at = (hhmm: string, date = '2026-10-23') => new Date(`${date}T${hhmm}:00+05:30`);
const pt = (hhmm: string, aqi: number, date?: string): Point => ({ t: at(hhmm, date), aqi });
const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
/** 96 points, 00:00..23:45 IST on `date`, every value `base` unless overridden by `{ 'HH:MM': aqi }`. */
function day(base: number, overrides: Record<string, number> = {}, date = '2026-10-23'): Point[] {
  return Array.from({ length: 96 }, (_, i) => {
    const time = hhmm(i * 15);
    return pt(time, overrides[time] ?? base, date);
  });
}
/** A copy that shares nothing with the input (structuredClone is not in lib ES2022). */
const snapshot = (pts: Point[]) => pts.map((p) => ({ t: new Date(p.t.getTime()), aqi: p.aqi }));

describe('recentPoints', () => {
  const now = at('09:00', '2026-10-24');
  const today = '2026-10-24';

  test('keeps the last 24 hours, sorted', () => {
    const pts = [pt('08:45', 120, today), pt('09:15', 100), pt('09:00', 90)];
    // 09:00 yesterday is exactly 24 h old: out
    expect(recentPoints(pts, now).map((x) => x.aqi)).toEqual([100, 120]);
  });

  test('drops months-old readings (F2)', () => {
    expect(recentPoints(day(150, {}, '2026-03-20'), now)).toEqual([]);
  });

  test('allows 10 minutes of clock skew, not 11', () => {
    const pts = [pt('09:10', 1, today), pt('09:11', 2, today)];
    expect(recentPoints(pts, now)).toEqual([pt('09:10', 1, today)]);
  });

  test('drops NaN, negative, infinite and invalid-date points', () => {
    const pts = [
      pt('08:00', Number.NaN, today),
      pt('08:15', -1, today),
      pt('08:30', Number.POSITIVE_INFINITY, today),
      { t: new Date('x'), aqi: 100 },
      pt('08:45', 120, today),
    ];
    expect(recentPoints(pts, now)).toEqual([pt('08:45', 120, today)]);
  });

  test('merges equal timestamps into the higher AQI, in any order', () => {
    const merged = [pt('08:00', 140, today)];
    expect(recentPoints([pt('08:00', 100, today), pt('08:00', 140, today)], now)).toEqual(merged);
    expect(recentPoints([pt('08:00', 140, today), pt('08:00', 100, today)], now)).toEqual(merged);
  });

  test('does not mutate its input', () => {
    const pts = [pt('08:45', 120, today), pt('08:00', 90, today)];
    const before = snapshot(pts);
    recentPoints(pts, now);
    expect(pts).toEqual(before);
  });
});
