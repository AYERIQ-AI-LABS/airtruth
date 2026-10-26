import { describe, expect, test } from 'vitest';
import { CLIMB_WITHIN_MINUTES, trendDay, type Point } from '../src';
import { climbAfter } from '../src/trend';

// Owner decision, 26 October (Task 17 review 2): "It climbs sharply after X" is said only when
// the climb comes within CLIMB_WITHIN_MINUTES of the window's end; a climb hours later is not
// the story of that window.

const QUARTER = 15 * 60_000;
const at = (hhmm: string) => new Date(`2026-10-24T${hhmm}:00+05:30`);

/** 08:00 onward every 15 minutes: Moderate 150 until `climbAt`, Poor 250 from it. */
function day(climbAt: string, until = '20:00'): Point[] {
  const pts: Point[] = [];
  for (let t = at('08:00').getTime(); t <= at(until).getTime(); t += QUARTER) {
    pts.push({ t: new Date(t), aqi: t >= at(climbAt).getTime() ? 250 : 150 });
  }
  return pts;
}
const window = { end: at('10:00'), band: 'moderate' as const };

describe('climbAfter within CLIMB_WITHIN_MINUTES of the window end', () => {
  test('the limit is 3 hours', () => {
    expect(CLIMB_WITHIN_MINUTES).toBe(180);
  });

  test('a climb exactly 3 hours after the window end is reported', () => {
    expect(climbAfter(day('13:00'), window)).toEqual(at('13:00'));
  });

  test('a climb just over 3 hours after it is not', () => {
    expect(climbAfter(day('13:15'), window)).toBeNull();
  });

  test('a climb soon after the window is reported', () => {
    expect(climbAfter(day('10:15'), window)).toEqual(at('10:15'));
  });

  test('trendDay applies it: a late climb gives climb null', () => {
    // a 2-hour dip at 08:00-09:45, Moderate until 15:00, Poor after
    const pts = day('15:00').map((p) => (p.t < at('10:00') ? { ...p, aqi: 110 } : p));
    const result = trendDay(pts, at('20:05'));
    expect(result.window?.end).toEqual(at('09:45'));
    expect(result.climb).toBeNull();
  });
});
