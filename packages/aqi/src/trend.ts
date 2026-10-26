import { bandFor, bandIndex, computeAqi } from './aqi';
import { POLLUTANTS, type Band, type Pollutant } from './breakpoints';
import { CLOCK_SKEW_MINUTES, parseTimestamp, screen, STALE_MINUTES } from './station';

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
function normalize<P extends Point>(points: readonly P[]): P[] {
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

/** The latest time a reading may carry: up to `CLOCK_SKEW_MINUTES` ahead of `now`. */
const latestAllowed = (now: Date) => now.getTime() + CLOCK_SKEW_MINUTES * MINUTE_MS;

function checkHours(hours: number): void {
  if (!Number.isFinite(hours) || hours <= 0) throw new RangeError(`Invalid hours: ${hours}`);
}

/**
 * The points from the last `hours` before `now`, normalised. OAQ's `last24h.json` holds a
 * station's last 96 readings, which can be days or months old, so `trendDay` cuts with this
 * before anything else. A point up to `CLOCK_SKEW_MINUTES` ahead of `now` still counts.
 */
export function recentPoints<P extends Point>(points: readonly P[], now: Date, hours = 24): P[] {
  checkHours(hours);
  const from = now.getTime() - hours * 60 * MINUTE_MS;
  const to = latestAllowed(now);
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

/**
 * Splits points sorted by time (`recentPoints` or `trendDay` output) into runs wherever adjacent
 * readings are over `RUN_GAP_MINUTES` apart. `bestWindow` searches within these runs, and the
 * app's chart breaks its line at the same places, so the two can never disagree about an outage.
 */
export function splitRuns<P extends Point>(points: readonly P[]): P[][] {
  const out: P[][] = [];
  let current: P[] = [];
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
 * The best time of day to be outside, from `recentPoints` output (sorted, one point per
 * timestamp). The core is the lowest-mean window of at least `minPoints` consecutive readings
 * (8 readings 15 minutes apart = 2 hours) that does not span an outage; ties go to the longest,
 * then the earliest, so a refresh with the same data never moves it. The core then grows
 * outward while each neighbouring reading is no worse (AQI at most) than the core's own worst
 * reading, so a dip reads as one span ("1 pm to 4 pm, when it dipped to Moderate") without
 * swallowing the rest of a day that stays in the same band. Owner decision, 26 October (Task 5
 * D9 revised): growing through the whole band turned a Greater Noida day that was Moderate from
 * 7:45 pm to 2 pm into an 18-hour "best window". `band` is the band of the grown window's mean.
 * Null when no run of readings reaches `minPoints`. The app calls `trendDay`.
 */
export function bestWindow(points: readonly Point[], minPoints = 8): BestWindow | null {
  if (!Number.isInteger(minPoints) || minPoints < 1) {
    throw new RangeError(`Invalid minPoints: ${minPoints}`);
  }
  interface Span {
    run: Point[];
    i: number;
    j: number;
    sum: number;
    first: Point;
    last: Point;
  }
  let best: Span | null = null;
  for (const run of splitRuns(points)) {
    const prefix = [0];
    for (const p of run) prefix.push((prefix.at(-1) ?? 0) + p.aqi);
    for (const [i, first] of run.entries()) {
      for (const [j, last] of run.entries()) {
        const len = j - i + 1;
        if (len < minPoints) continue;
        const sum = (prefix[j + 1] ?? 0) - (prefix[i] ?? 0);
        if (!best) {
          best = { run, i, j, sum, first, last };
          continue;
        }
        // Compare means by cross-multiplying, so integer AQIs tie exactly.
        const bestLen = best.j - best.i + 1;
        const cmp = sum * bestLen - best.sum * len;
        if (cmp < 0 || (cmp === 0 && len > bestLen)) best = { run, i, j, sum, first, last };
      }
    }
  }
  if (!best) return null;

  const { run } = best;
  let { i, j, sum, first, last } = best;
  let limit = 0;
  for (let k = i; k <= j; k++) limit = Math.max(limit, run[k]?.aqi ?? 0);
  const fits = (p: Point | undefined): p is Point => p !== undefined && p.aqi <= limit;
  for (let p = run[i - 1]; fits(p); p = run[i - 1]) {
    sum += p.aqi;
    i -= 1;
    first = p;
  }
  for (let p = run[j + 1]; fits(p); p = run[j + 1]) {
    sum += p.aqi;
    j += 1;
    last = p;
  }
  const meanAqi = Math.round(sum / (j - i + 1));
  return { start: first.t, end: last.t, meanAqi, band: bandFor(meanAqi) };
}

/**
 * How soon after the best window a climb must come to be reported. Owner decision, 26 October
 * (Task 17 review 2): with the window kept to its dip (D9 revised), the first worse-band reading
 * could be 9.5 hours later, after the air had already worsened within the band, so "It climbs
 * sharply after 2:15 pm" misdescribed a 3 am window. Inclusive: exactly 3 hours still counts.
 */
export const CLIMB_WITHIN_MINUTES = 180;

/**
 * When the air climbs out of the window's band: the first reading after `window.end` whose
 * band ranks above it, from `recentPoints` output, if it comes within `CLIMB_WITHIN_MINUTES` of
 * the window's end. The search stops at the first outage (a gap over `RUN_GAP_MINUTES`), so the
 * card never says "it climbs after X" across missing data. Null when nothing climbs in time.
 */
export function climbAfter(
  points: readonly Point[],
  window: { end: Date; band: Band },
): Date | null {
  const limit = bandIndex(window.band);
  let prev = window.end.getTime();
  for (const p of points) {
    const t = p.t.getTime();
    if (t <= window.end.getTime()) continue;
    if (t - window.end.getTime() > CLIMB_WITHIN_MINUTES * MINUTE_MS) return null;
    if (t - prev > RUN_GAP_MINUTES * MINUTE_MS) return null;
    if (bandIndex(bandFor(p.aqi)) > limit) return p.t;
    prev = t;
  }
  return null;
}

export interface TrendSummary<P extends Point = Point> {
  peak: P;
  low: P;
  /** The mean AQI, rounded. */
  mean: number;
}

/**
 * Peak, low and rounded mean of `recentPoints` output. On equal values the earliest reading
 * is the peak or the low. Null when there are no points.
 */
export function summarize<P extends Point>(points: readonly P[]): TrendSummary<P> | null {
  const first = points[0];
  if (!first) return null;
  let peak = first;
  let low = first;
  let sum = 0;
  for (const p of points) {
    if (p.aqi > peak.aqi) peak = p;
    if (p.aqi < low.aqi) low = p;
    sum += p.aqi;
  }
  return { peak, low, mean: Math.round(sum / points.length) };
}

/** Everything the Trend tab shows for one station's day. */
export interface TrendDay<P extends Point = Point> {
  /** `recentPoints(points, now)`: the last 24 hours, normalised. Each is one of the input objects. */
  points: P[];
  window: BestWindow | null;
  /** When the air climbs after the window; null when there is no window or nothing climbs. */
  climb: Date | null;
  summary: TrendSummary<P> | null;
}

/**
 * The Trend tab's data from a station's raw `last24h.json` points. It cuts them to the last
 * 24 hours once and feeds every helper from that, so readings days or months old are never
 * shown as today's, and the points are sorted only once. Generic so that a `SeriesPoint`'s
 * `capped` and `complete` flags reach the screen: the result holds the input objects.
 */
export function trendDay<P extends Point>(points: readonly P[], now: Date): TrendDay<P> {
  const recent = recentPoints(points, now);
  const window = bestWindow(recent);
  return {
    points: recent,
    window,
    climb: window && climbAfter(recent, window),
    summary: summarize(recent),
  };
}

/** How far from "three hours before the latest reading" the comparison reading may be. */
export const TREND_MATCH_MINUTES = 30;

/**
 * Whether the air is getting worse: the latest reading against the reading nearest `hours`
 * before it. The reference is the latest reading, not `now`, because CPCB publishes about an
 * hour behind. Worse at +10% or more, better at -10% or less, otherwise steady. Takes raw
 * points: a reading more than `CLOCK_SKEW_MINUTES` ahead of `now` is dropped, as in
 * `recentPoints`. Null when the latest reading is more than `STALE_MINUTES` before `now`, or
 * when no reading lies within `TREND_MATCH_MINUTES` of the comparison time.
 */
export function trendArrow(
  points: readonly Point[],
  now: Date,
  hours = 3,
): 'worse' | 'better' | 'steady' | null {
  checkHours(hours);
  const pts = normalize(points).filter((p) => p.t.getTime() <= latestAllowed(now));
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

/** A point computed from one row of a station's series, with how far to trust its AQI. */
export interface SeriesPoint extends Point {
  /** A pollutant is beyond the scale: the AQI is 500 and reads "500+". */
  capped: boolean;
  /** `computeAqi`'s `complete`: false means the reading is partial and is labelled so. */
  complete: boolean;
}

const POLLUTANT_SET: ReadonlySet<string> = new Set(POLLUTANTS);
const isPollutant = (column: string): column is Pollutant => POLLUTANT_SET.has(column);

/**
 * AQI points from a station's series file (`last24h.json`): `columns[0]` names the time
 * (`timestamp_ist`) and the rest name each row's values. Pollutant columns are screened as a
 * station's are (null and negative missing, implausible dropped) and go through `computeAqi`;
 * other columns (`temp`, `rf`, `nox`, ...) are ignored. A row with an unreadable time or no
 * usable value is dropped, so a chart shows a gap there, never a 0. Pass the result to
 * `trendDay` or `trendArrow`, which keep only the recent points.
 */
export function pointsFromRows(
  columns: readonly string[],
  rows: readonly (readonly [string, ...(number | null)[]])[],
): SeriesPoint[] {
  const used = columns.flatMap((name, index) =>
    index > 0 && isPollutant(name) ? [{ name, index }] : [],
  );
  const out: SeriesPoint[] = [];
  for (const row of rows) {
    const ms = parseTimestamp(row[0]);
    if (ms === null) continue;
    const values: Partial<Record<Pollutant, number | null>> = {};
    for (const { name, index } of used) {
      const value = row[index];
      values[name] = typeof value === 'number' ? value : null;
    }
    const result = computeAqi(screen(values).usable);
    if (result === null) continue;
    out.push({
      t: new Date(ms),
      aqi: result.aqi,
      capped: result.capped,
      complete: result.complete,
    });
  }
  return out;
}

/** India Standard Time, UTC+05:30, with no daylight saving. Every OAQ station is in India. */
export const IST_OFFSET_MINUTES = 330;

/**
 * The IST wall clock at `t`. `day` numbers IST calendar days (days since 1 January 1970 IST),
 * so two instants are on the same Indian day exactly when their `day`s are equal. The Trend tab
 * shows station-local times whatever zone the phone is in (Task 17, D4).
 */
export function istClock(t: Date): { day: number; hour: number; minute: number } {
  const minutes = Math.floor(t.getTime() / MINUTE_MS) + IST_OFFSET_MINUTES;
  const day = Math.floor(minutes / 1440);
  const inDay = minutes - day * 1440;
  return { day, hour: Math.floor(inDay / 60), minute: inDay % 60 };
}

export type DayPeriod = 'morning' | 'early_afternoon' | 'afternoon' | 'evening' | 'night';

/**
 * The part of the day an instant falls in, by its IST hour: 05-11 morning, 12-13 early
 * afternoon, 14-16 afternoon, 17-20 evening, 21-04 night (Task 17, D5). The best-window
 * sentence names the period of the window's start ("Plan outdoor time for early afternoon").
 */
export function dayPeriod(t: Date): DayPeriod {
  const { hour } = istClock(t);
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 14) return 'early_afternoon';
  if (hour >= 14 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}
