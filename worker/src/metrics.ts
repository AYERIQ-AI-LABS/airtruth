// Workers Analytics Engine datapoints (O2).
import type { Env } from './env';

export type MetricName =
  | 'cron_run'
  | 'digest_sent'
  | 'threshold_sent'
  | 'feed_ok'
  | 'feed_fail'
  | 'push_fail'
  | 'request'
  | 'rate_limited';

export interface MetricDims {
  route?: string;
  status?: string;
  provider?: string;
  reason?: string;
}

export type RouteLabel = 'session' | 'aqi' | 'alerts' | 'feeds' | 'config' | 'health' | 'other';

/**
 * One Analytics Engine data point: the name as the index, then fixed blob
 * positions (blob1 route, blob2 status, blob3 provider, blob4 reason) and
 * doubles (double1 value, double2 durationMs). A no-op without the binding,
 * and never throws: a metric must not fail a request or the cron.
 */
export function metric(
  env: Pick<Env, 'METRICS'>,
  name: MetricName,
  dims: MetricDims = {},
  value = 1,
  durationMs = 0,
): void {
  try {
    env.METRICS?.writeDataPoint({
      indexes: [name],
      blobs: [dims.route ?? '', dims.status ?? '', dims.provider ?? '', dims.reason ?? ''],
      doubles: [value, durationMs],
    });
  } catch {
    // Over quota or unavailable: the request goes on without it.
  }
}

const EXACT = new Set<RouteLabel>(['session', 'config', 'health']);
const PREFIX = new Set<RouteLabel>(['aqi', 'alerts', 'feeds']);

/** A fixed label for a request path, so no metric ever carries an install id. */
export function routeLabel(path: string): RouteLabel {
  const m = /^\/v1\/([a-z]+)(\/.*)?$/.exec(path);
  if (!m) return 'other';
  const name = m[1] as RouteLabel;
  if (m[2] === undefined ? EXACT.has(name) : PREFIX.has(name)) return name;
  return 'other';
}
