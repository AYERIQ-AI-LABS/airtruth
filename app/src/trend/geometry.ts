// Pure geometry for the trend chart (Task 17, D12, D13): scales, paths, thresholds and ticks.
// It positions what @airtruth/aqi computed; it decides no AQI, band or window itself.
import {
  bandFor,
  BANDS,
  IST_OFFSET_MINUTES,
  splitRuns,
  type Band,
  type Point,
} from '@airtruth/aqi';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * The band boundaries of the Indian AQI, from `BANDS` (0, 50, 100, 200, 300, 400, 500);
 * the y axis starts and ends on one of them.
 */
const BOUNDARIES: readonly number[] = [0, ...BANDS.map((b) => b.max)];

/** The chart's drawing box and the data range it shows. */
export interface Frame {
  width: number;
  height: number;
  /** x of `now - 24 h`: the plot starts after the label gutter (review 2, item 2). */
  left: number;
  /** The y of `hi`; the y of `lo` is `bottom`. */
  top: number;
  bottom: number;
  /** Epoch ms at x = 0 (now - 24 h) and x = width (now). */
  from: number;
  to: number;
  lo: number;
  hi: number;
}

/**
 * The y range: from the highest band boundary at or below the lowest reading to the lowest
 * at or above the highest, one band wider when they meet. The whole scale with no points.
 */
export function yDomain(points: readonly Point[]): { lo: number; hi: number } {
  if (points.length === 0) return { lo: 0, hi: 500 };
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    min = Math.min(min, p.aqi);
    max = Math.max(max, p.aqi);
  }
  let lo: number = [...BOUNDARIES].reverse().find((b) => b <= min) ?? 0;
  let hi: number = BOUNDARIES.find((b) => b >= max) ?? 500;
  if (hi === lo) {
    const i = BOUNDARIES.indexOf(lo);
    if (i < BOUNDARIES.length - 1) hi = BOUNDARIES[i + 1] ?? 500;
    else lo = BOUNDARIES[i - 1] ?? 0;
  }
  return { lo, hi };
}

/** Room above and below the line, so the stroke and the marker are not clipped. */
const PAD_Y = 6;

export function chartFrame(
  points: readonly Point[],
  now: Date,
  width: number,
  height: number,
  left = 0,
): Frame {
  const { lo, hi } = yDomain(points);
  const to = now.getTime();
  return {
    width,
    height,
    left: Math.min(left, width),
    top: PAD_Y,
    bottom: height - PAD_Y,
    from: to - DAY_MS,
    to,
    lo,
    hi,
  };
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/**
 * x of an instant, from `left` (now - 24 h) to `width` (now); a reading up to the clock-skew
 * allowance ahead of now sits on the edge.
 */
export function xOf(frame: Frame, t: Date): number {
  const share = (t.getTime() - frame.from) / (frame.to - frame.from);
  return clamp(frame.left + share * (frame.width - frame.left), frame.left, frame.width);
}

/** y of an AQI: `hi` at the top, `lo` at the bottom. */
export function yOf(frame: Frame, aqi: number): number {
  const share = (frame.hi - clamp(aqi, frame.lo, frame.hi)) / (frame.hi - frame.lo);
  return frame.top + share * (frame.bottom - frame.top);
}

/** The band boundaries strictly inside the range, each with the band above it (its label). */
export function thresholds(frame: Frame): { aqi: number; y: number; band: Band }[] {
  return BOUNDARIES.filter((b) => b > frame.lo && b < frame.hi).map((aqi) => ({
    aqi,
    y: yOf(frame, aqi),
    band: bandFor(aqi + 1),
  }));
}

/** The whole IST hours 18, 12 and 6 hours before now's hour; the axis ends with "now". */
export function ticks(now: Date): Date[] {
  const offset = IST_OFFSET_MINUTES * MINUTE_MS;
  const hour = Math.floor((now.getTime() + offset) / HOUR_MS) * HOUR_MS - offset;
  return [18, 12, 6].map((h) => new Date(hour - h * HOUR_MS));
}

const round = (v: number) => Math.round(v * 10) / 10;

export interface LinePath {
  /** The stroke, "M x,y L x,y …". */
  line: string;
  /** The same run closed down to the bottom, for the gradient fill. */
  area: string;
  /** A run of one reading is drawn as a dot instead. */
  dot: { x: number; y: number } | null;
}

/**
 * One path per run of readings, from points sorted by time (`trendDay` output). An outage
 * (a gap over `RUN_GAP_MINUTES`, split by `splitRuns` exactly as `bestWindow` splits) breaks the line, so the chart never draws data that is not
 * there; a gap of exactly that is one missed reading and stays joined.
 */
export function linePaths(frame: Frame, points: readonly Point[]): LinePath[] {
  return splitRuns(points).map((run) => {
    const xy = run.map((p) => ({ x: round(xOf(frame, p.t)), y: round(yOf(frame, p.aqi)) }));
    const [first] = xy;
    if (xy.length === 1 && first) return { line: '', area: '', dot: first };
    const line = xy.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
    const last = xy.at(-1) ?? first;
    const bottom = round(frame.bottom);
    const area = `${line} L${last?.x ?? 0},${bottom} L${first?.x ?? 0},${bottom} Z`;
    return { line, area, dot: null };
  });
}

/** The index of the reading nearest to `x` (the earlier on a tie); -1 with no readings. */
export function nearestIndex(frame: Frame, points: readonly Point[], x: number): number {
  let best = -1;
  let bestDistance = Infinity;
  points.forEach((p, i) => {
    const d = Math.abs(xOf(frame, p.t) - x);
    if (d < bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}

/**
 * The threshold lines whose labels fit: a label sits just above its line and is `labelHeight`
 * tall, so going down from the top, a label is kept only when its line is at least
 * `labelHeight` below the last kept one. The skipped lines are still drawn; only their label
 * goes (review 2, item 4: at large fonts the 50 and 100 labels overlapped).
 */
export function labelledThresholds<L extends { y: number }>(
  lines: readonly L[],
  labelHeight: number,
): L[] {
  const kept = new Set<L>();
  let lastY = -Infinity;
  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    if (line.y - lastY >= labelHeight) {
      kept.add(line);
      lastY = line.y;
    }
  }
  // In the order given, so the caller's order (by AQI) holds.
  return lines.filter((line) => kept.has(line));
}
