import { bandFor, bandIndex } from './aqi';
import type { Band } from './breakpoints';
import { CLOCK_SKEW_MINUTES, STALE_MINUTES } from './station';

/** One reading of a monitor's AQI at time `t`. Readings arrive on a 15-minute grid. */
export interface Point {
  t: Date;
  aqi: number;
}

const MINUTE_MS = 60_000;

/**
 * Valid points sorted by time, with one point per timestamp. A point with an invalid
 * date or a non-finite or negative AQI is dropped. Two points with the same time merge
 * into the higher AQI, so the result never depends on input order (and errs toward warning).
 */
function normalize(points: readonly Point[]): Point[] {
  const valid = points.filter(
    (p) => Number.isFinite(p.t.getTime()) && Number.isFinite(p.aqi) && p.aqi >= 0,
  );
  valid.sort((a, b) => a.t.getTime() - b.t.getTime() || b.aqi - a.aqi);
  let last = Number.NaN;
  return valid.filter((p) => {
    const keep = p.t.getTime() !== last;
    last = p.t.getTime();
    return keep;
  });
}

/**
 * The points from the last `hours` before `now`, normalised. OAQ's `last24h.json` holds a
 * station's last 96 readings, which can be days or months old, so every trend helper is fed
 * through this first. A point up to `CLOCK_SKEW_MINUTES` ahead of `now` still counts.
 */
export function recentPoints(points: readonly Point[], now: Date, hours = 24): Point[] {
  const from = now.getTime() - hours * 60 * MINUTE_MS;
  const to = now.getTime() + CLOCK_SKEW_MINUTES * MINUTE_MS;
  return normalize(points).filter((p) => p.t.getTime() > from && p.t.getTime() <= to);
}

/** Adjacent readings further apart than this are a data outage: a window never spans one. */
export const RUN_GAP_MINUTES = 30;

export interface BestWindow {
  start: Date;
  end: Date;
  /** The window's mean AQI, rounded. */
  meanAqi: number;
  /** `bandFor(meanAqi)`, so the number and the band never disagree. */
  band: Band;
}

/** Splits normalised points into runs wherever adjacent points are over `RUN_GAP_MINUTES` apart. */
function runs(points: readonly Point[]): Point[][] {
  const out: Point[][] = [];
  let current: Point[] = [];
  for (const p of points) {
    const prev = current.at(-1);
    if (prev && p.t.getTime() - prev.t.getTime() > RUN_GAP_MINUTES * MINUTE_MS) {
      out.push(current);
      current = [];
    }
    current.push(p);
  }
  if (current.length > 0) out.push(current);
  return out;
}

/**
 * The best time of day to be outside. The core is the lowest-mean window of at least
 * `minPoints` consecutive readings (8 readings 15 minutes apart = 2 hours) that does not span
 * an outage; ties go to the longest, then the earliest, so a refresh with the same data never
 * moves it. The core then grows outward while neighbouring readings share its band, so a dip
 * reads as one span ("1 pm to 4 pm, when it dipped to Moderate"). Null when no run of
 * readings reaches `minPoints`.
 */
export function bestWindow(points: readonly Point[], minPoints = 8): BestWindow | null {
  if (!Number.isInteger(minPoints) || minPoints < 1) {
    throw new RangeError(`Invalid minPoints: ${minPoints}`);
  }
  let best: { run: Point[]; i: number; j: number; sum: number } | null = null;
  for (const run of runs(normalize(points))) {
    const prefix = [0];
    for (const p of run) prefix.push((prefix.at(-1) ?? 0) + p.aqi);
    for (let i = 0; i + minPoints <= run.length; i++) {
      for (let j = i + minPoints - 1; j < run.length; j++) {
        const sum = (prefix[j + 1] ?? 0) - (prefix[i] ?? 0);
        const len = j - i + 1;
        if (!best) {
          best = { run, i, j, sum };
          continue;
        }
        // Compare means by cross-multiplying, so integer AQIs tie exactly.
        const bestLen = best.j - best.i + 1;
        const cmp = sum * bestLen - best.sum * len;
        if (cmp < 0 || (cmp === 0 && len > bestLen)) best = { run, i, j, sum };
      }
    }
  }
  if (!best) return null;

  const { run } = best;
  let { i, j, sum } = best;
  const band = bandFor(Math.round(sum / (j - i + 1)));
  const inBand = (p: Point | undefined): p is Point => p !== undefined && bandFor(p.aqi) === band;
  for (let p = run[i - 1]; inBand(p); p = run[i - 1]) {
    sum += p.aqi;
    i -= 1;
  }
  for (let p = run[j + 1]; inBand(p); p = run[j + 1]) {
    sum += p.aqi;
    j += 1;
  }
  const first = run[i];
  const last = run[j];
  if (!first || !last) return null;
  const meanAqi = Math.round(sum / (j - i + 1));
  return { start: first.t, end: last.t, meanAqi, band: bandFor(meanAqi) };
}

/**
 * When the air climbs out of the window's band: the first reading after `window.end` whose
 * band ranks above it. The search stops at the first outage (a gap over `RUN_GAP_MINUTES`),
 * so the card never says "it climbs after X" across missing data. Null when nothing climbs.
 */
export function climbAfter(
  points: readonly Point[],
  window: { end: Date; band: Band },
): Date | null {
  const limit = bandIndex(window.band);
  let prev = window.end.getTime();
  for (const p of normalize(points)) {
    const t = p.t.getTime();
    if (t <= window.end.getTime()) continue;
    if (t - prev > RUN_GAP_MINUTES * MINUTE_MS) return null;
    if (bandIndex(bandFor(p.aqi)) > limit) return p.t;
    prev = t;
  }
  return null;
}

/** How far from "three hours before the latest reading" the comparison reading may be. */
export const TREND_MATCH_MINUTES = 30;

/**
 * Peak, low and rounded mean of the valid points. On equal values the earliest reading is
 * the peak or the low. Null when no valid point remains.
 */
export function summarize(
  points: readonly Point[],
): { peak: Point; low: Point; mean: number } | null {
  const pts = normalize(points);
  const first = pts[0];
  if (!first) return null;
  let peak = first;
  let low = first;
  let sum = 0;
  for (const p of pts) {
    if (p.aqi > peak.aqi) peak = p;
    if (p.aqi < low.aqi) low = p;
    sum += p.aqi;
  }
  return { peak, low, mean: Math.round(sum / pts.length) };
}

/**
 * Whether the air is getting worse: the latest reading against the reading nearest `hours`
 * before it. The reference is the latest reading, not `now`, because CPCB publishes about an
 * hour behind. Worse at +10% or more, better at -10% or less, otherwise steady. Null when the
 * latest reading is more than `STALE_MINUTES` before `now`, or when no reading lies within
 * `TREND_MATCH_MINUTES` of the comparison time.
 */
export function trendArrow(
  points: readonly Point[],
  now: Date,
  hours = 3,
): 'worse' | 'better' | 'steady' | null {
  const pts = normalize(points);
  const latest = pts.at(-1);
  if (!latest || now.getTime() - latest.t.getTime() > STALE_MINUTES * MINUTE_MS) return null;
  const target = latest.t.getTime() - hours * 60 * MINUTE_MS;
  let base: Point | undefined;
  for (const p of pts) {
    // Points are ascending, so a strict `<` keeps the earlier of two equally near points.
    if (!base || Math.abs(p.t.getTime() - target) < Math.abs(base.t.getTime() - target)) base = p;
  }
  if (!base || Math.abs(base.t.getTime() - target) > TREND_MATCH_MINUTES * MINUTE_MS) return null;
  if (latest.aqi === base.aqi) return 'steady';
  if (latest.aqi * 10 >= base.aqi * 11) return 'worse';
  if (latest.aqi * 10 <= base.aqi * 9) return 'better';
  return 'steady';
}
