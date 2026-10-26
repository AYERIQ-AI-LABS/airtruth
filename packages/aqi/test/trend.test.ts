import { describe, expect, test } from 'vitest';
import * as api from '../src';
import { recentPoints, trendArrow, trendDay, type Point } from '../src';
import { bestWindow, climbAfter, summarize } from '../src/trend';

test('the package exports trendDay, not the helpers that skip the 24-hour cut (D10)', () => {
  expect(api).toHaveProperty('trendDay');
  for (const name of ['bestWindow', 'climbAfter', 'summarize']) {
    expect(api).not.toHaveProperty(name);
  }
});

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
const toMinutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
/** `{ 'HH:MM': aqi }` for every 15-minute slot from `from` to `to`, inclusive. */
function dip(aqi: number, from: string, to: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (let m = toMinutes(from); m <= toMinutes(to); m += 15) out[hhmm(m)] = aqi;
  return out;
}
/** True when `p` falls from `from` to `to` (inclusive) on 23 October. */
const between = (p: Point, from: string, to: string) =>
  p.t.getTime() >= at(from).getTime() && p.t.getTime() <= at(to).getTime();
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

  test('rejects hours NaN, 0 and -1', () => {
    for (const hours of [Number.NaN, 0, -1]) {
      expect(() => recentPoints([], now, hours)).toThrow(RangeError);
    }
  });
});

describe('bestWindow', () => {
  test('finds the 13:00–16:00 dip and returns all of it', () => {
    expect(bestWindow(day(300, dip(150, '13:00', '16:00')))).toEqual({
      start: at('13:00'),
      end: at('16:00'),
      meanAqi: 150,
      band: 'moderate',
    });
  });

  test('is null with fewer than 8 points', () => {
    expect(bestWindow(day(100).slice(0, 7))).toBeNull();
  });

  test('takes exactly 8 points when that is all there is', () => {
    expect(bestWindow(day(100).slice(0, 8))).toEqual({
      start: at('00:00'),
      end: at('01:45'),
      meanAqi: 100,
      band: 'satisfactory',
    });
  });

  test('a 30-minute gap (one missed reading) does not break a run', () => {
    const pts = day(100)
      .slice(0, 9)
      .filter((p) => !between(p, '01:00', '01:00'));
    expect(bestWindow(pts)).toMatchObject({ start: at('00:00'), end: at('02:00') });
  });

  test('a 3-hour outage splits the day; the window never spans it', () => {
    // Joined across the hole, 10:00-16:45 would hold 16 points at 100; split, each side has 8.
    const pts = day(300, { ...dip(100, '10:00', '11:45'), ...dip(100, '15:00', '16:45') }).filter(
      (p) => between(p, '06:00', '17:00') && !between(p, '12:00', '14:45'),
    );
    // equal means and lengths on both sides: the earliest wins
    expect(bestWindow(pts)).toEqual({
      start: at('10:00'),
      end: at('11:45'),
      meanAqi: 100,
      band: 'satisfactory',
    });
  });

  test('on equal means the longer window wins, even when it is later (D3)', () => {
    // two dips at 100 split by poor air, so neither grows into the other: 8 points, then 9
    const pts = day(300, { ...dip(100, '02:00', '03:45'), ...dip(100, '10:00', '12:00') });
    expect(bestWindow(pts)).toMatchObject({ start: at('10:00'), end: at('12:00'), meanAqi: 100 });
  });

  test('rounds the mean and bands the rounded value', () => {
    // seven points at 100 and one at 103: mean 100.375, and bandFor(100.375) would be moderate
    const pts = day(100, { '01:45': 103 }).slice(0, 8);
    expect(bestWindow(pts)).toMatchObject({ meanAqi: 100, band: 'satisfactory' });
  });

  test('rejects minPoints 0 and 2.5', () => {
    expect(() => bestWindow(day(100), 0)).toThrow(RangeError);
    expect(() => bestWindow(day(100), 2.5)).toThrow(RangeError);
  });

  test('does not grow through same-band neighbours worse than the core’s worst (D9, revised 26 Oct)', () => {
    // core: 13:00-14:45 at 150; 12:45 = 190 and 15:00-16:00 = 180 are moderate too, but worse
    // than 150, the core's worst reading, so the window stays the core (owner decision)
    const pts = day(300, {
      '12:45': 190,
      ...dip(150, '13:00', '14:45'),
      ...dip(180, '15:00', '16:00'),
    });
    expect(bestWindow(pts)).toEqual({
      start: at('13:00'),
      end: at('14:45'),
      meanAqi: 150,
      band: 'moderate',
    });
  });

  test('stops at a neighbour worse than the core’s worst, even with cleaner air beyond it (D9, revised 26 Oct)', () => {
    // 300 ×4, 150 ×8 (the core), 200 ×5, then one 90 at 04:15 (satisfactory), then 300.
    // 200 is worse than the core's worst (150), so growth stops at 02:45 (owner decision).
    const pts = day(300, {
      ...dip(150, '01:00', '02:45'),
      ...dip(200, '03:00', '04:00'),
      '04:15': 90,
    });
    expect(bestWindow(pts)).toEqual({
      start: at('01:00'),
      end: at('02:45'),
      meanAqi: 150,
      band: 'moderate',
    });
    // the climb is still the first reading out of the window's band
    expect(climbAfter(pts, bestWindow(pts)!)).toEqual(at('04:30'));
  });
});

describe('climbAfter', () => {
  test('returns the first later point above the window band', () => {
    // the window ends at 16:00 (190 is worse than its 150s); 190 is still moderate, 210 is poor
    const pts = day(300, { ...dip(150, '13:00', '16:00'), '16:15': 190, '16:30': 210 });
    expect(climbAfter(pts, bestWindow(pts)!)).toEqual(at('16:30'));
  });

  test('is null when the window runs to the end of the data', () => {
    const pts = day(300, dip(150, '16:00', '23:45'));
    expect(climbAfter(pts, bestWindow(pts)!)).toBeNull();
  });

  test('does not reach across an outage', () => {
    const pts = day(150, { ...dip(120, '13:00', '16:00'), ...dip(300, '19:15', '23:45') }).filter(
      (p) => !between(p, '16:15', '19:00'),
    );
    expect(climbAfter(pts, bestWindow(pts)!)).toBeNull();
  });
});

describe('summarize', () => {
  test('on the mockup day: peak 412 at 07:00, low 186 at 14:00', () => {
    // 94 × 250 + 412 + 186 = 24098 over 96 points = 251.02
    expect(summarize(day(250, { '07:00': 412, '14:00': 186 }))).toEqual({
      peak: pt('07:00', 412),
      low: pt('14:00', 186),
      mean: 251,
    });
  });

  test('picks the earliest of equal peaks and lows', () => {
    const s = summarize(day(200, { '03:00': 90, '05:00': 300, '09:00': 90, '11:00': 300 }));
    expect(s?.peak).toEqual(pt('05:00', 300));
    expect(s?.low).toEqual(pt('03:00', 90));
  });

  test('is null for no points', () => {
    expect(summarize([])).toBeNull();
  });
});

describe('trendDay', () => {
  const now = at('23:50');

  test('cuts to the last 24 hours once and feeds every helper from that', () => {
    const today = day(300, { ...dip(150, '13:00', '16:00'), '16:15': 190, '16:30': 210 });
    const old = day(50, {}, '2026-03-20');
    const recent = recentPoints(today, now);
    const window = bestWindow(recent);
    expect(trendDay([...old, ...today], now)).toEqual({
      points: recent,
      window,
      climb: climbAfter(recent, window!),
      summary: summarize(recent),
    });
    // 16:15 (190) is worse than the core's worst (150), so the window ends at 16:00 (D9 revised)
    expect(window).toMatchObject({ start: at('13:00'), end: at('16:00') });
  });

  test('drops invalid points before summarising', () => {
    const pts = [{ t: new Date('x'), aqi: 100 }, pt('09:00', Number.NaN)];
    expect(trendDay(pts, now)).toEqual({ points: [], window: null, climb: null, summary: null });
  });

  test('has no climb when there is no window', () => {
    const pts = day(100).slice(0, 7);
    expect(trendDay(pts, at('02:00'))).toMatchObject({ window: null, climb: null });
  });
});

describe('trendArrow', () => {
  const arrow = (pts: Record<string, number>, nowAt = '12:00') =>
    trendArrow(
      Object.entries(pts).map(([t, aqi]) => pt(t, aqi)),
      at(nowAt),
    );

  test('worse when 338 vs 300 three hours earlier', () => {
    expect(arrow({ '09:00': 300, '12:00': 338 })).toBe('worse');
  });

  test('steady within ±10%', () => {
    expect(arrow({ '09:00': 300, '12:00': 320 })).toBe('steady');
  });

  test('thresholds are inclusive', () => {
    expect(arrow({ '09:00': 300, '12:00': 330 })).toBe('worse');
    expect(arrow({ '09:00': 300, '12:00': 270 })).toBe('better');
  });

  test('anchors on the latest reading, not now (CPCB lag)', () => {
    // 12:00 vs 09:00 is worse; 12:00 vs 10:00 (now - 3 h) would be steady
    expect(arrow({ '09:00': 300, '10:00': 338, '12:00': 338 }, '13:00')).toBe('worse');
  });

  test('null when the latest reading is over 120 minutes old', () => {
    expect(arrow({ '06:00': 300, '09:00': 338 }, '11:01')).toBeNull();
    expect(arrow({ '06:00': 300, '09:00': 338 }, '11:00')).toBe('worse');
  });

  test('null when nothing is within 30 minutes of three hours earlier', () => {
    expect(arrow({ '08:29': 300, '12:00': 338 })).toBeNull();
    expect(arrow({ '08:30': 300, '12:00': 338 })).toBe('worse');
  });

  test('from a base of 0', () => {
    expect(arrow({ '09:00': 0, '12:00': 0 })).toBe('steady');
    expect(arrow({ '09:00': 0, '12:00': 5 })).toBe('worse');
  });

  test('null for no points', () => {
    expect(trendArrow([], at('12:00'))).toBeNull();
  });

  test('ignores a reading more than 10 minutes ahead of now, like recentPoints', () => {
    // 15:00 is three hours in the future (an IST time misread as UTC): it is not the latest
    expect(arrow({ '06:00': 100, '09:00': 100, '12:00': 100, '15:00': 300 })).toBe('steady');
    // 12:10 is within the skew allowance, so it still counts as the latest reading
    expect(arrow({ '09:10': 300, '12:10': 338 })).toBe('worse');
  });

  test('rejects hours NaN, 0 and -1', () => {
    const pts = [pt('09:00', 300), pt('12:00', 338)];
    for (const hours of [Number.NaN, 0, -1]) {
      expect(() => trendArrow(pts, at('12:00'), hours)).toThrow(RangeError);
    }
  });
});

test('months-old data gives nothing once cut to the last 24 hours (Review Focus 1)', () => {
  const old = day(150, dip(100, '13:00', '16:00'), '2026-03-20');
  const now = at('09:00', '2026-10-24');
  const recent = recentPoints(old, now);
  expect(bestWindow(recent)).toBeNull();
  expect(summarize(recent)).toBeNull();
  expect(trendArrow(recent, now)).toBeNull();
  // the public calls cut by themselves, so raw points are safe too
  expect(trendDay(old, now)).toEqual({ points: [], window: null, climb: null, summary: null });
  expect(trendArrow(old, now)).toBeNull();
});
