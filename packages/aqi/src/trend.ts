import { CLOCK_SKEW_MINUTES } from './station';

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
