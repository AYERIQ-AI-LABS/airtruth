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
  // The air leaves the band at 14:15, 9.5 hours after the window: too late to say "it climbs
  // sharply after" about a 3 am window, so no climb (CLIMB_WITHIN_MINUTES, owner, 26 October).
  expect(day.climb).toBeNull();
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

// The window property (contains the core, every reading ≤ the core's max, worse readings just
// outside) lives in trend.property.test.ts, whose oracle also checks the mean and outages.
