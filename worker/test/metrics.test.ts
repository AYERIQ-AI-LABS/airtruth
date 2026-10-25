import { env } from 'cloudflare:workers';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { log } from '../src/log';
import { metric, routeLabel } from '../src/metrics';
import { metricsSpy } from './fixtures';

describe('log', () => {
  let lines: unknown[];
  beforeEach(() => {
    lines = [];
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
      lines.push(line);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('log writes one JSON line with the event and fields', () => {
    log('x', { a: 1 });
    log('y');
    expect(lines).toEqual(['{"event":"x","a":1}', '{"event":"y"}']);
  });
});

describe('metric', () => {
  test('metric writes name as index, fixed blob positions and doubles', () => {
    const m = metricsSpy();
    metric({ METRICS: m.binding }, 'feed_fail', { provider: 'cpcb', reason: 'timeout' });
    metric({ METRICS: m.binding }, 'request', { route: 'aqi', status: '200' }, 1, 12);
    expect(m.points).toEqual([
      { indexes: ['feed_fail'], blobs: ['', '', 'cpcb', 'timeout'], doubles: [1, 0] },
      { indexes: ['request'], blobs: ['aqi', '200', '', ''], doubles: [1, 12] },
    ]);
  });

  test('metric is a no-op without the binding and swallows a throwing one', () => {
    expect(() => metric({}, 'cron_run')).not.toThrow();
    const throwing: AnalyticsEngineDataset = {
      writeDataPoint: () => {
        throw new Error('quota');
      },
    };
    expect(() => metric({ METRICS: throwing }, 'cron_run')).not.toThrow();
  });
});

describe('routeLabel', () => {
  test('routeLabel maps every v1 route and never returns the path', () => {
    expect(routeLabel('/v1/session')).toBe('session');
    expect(routeLabel('/v1/aqi/cpcb/103')).toBe('aqi');
    expect(routeLabel('/v1/alerts/abcdefghijklmnop0123')).toBe('alerts');
    expect(routeLabel('/v1/feeds/latest')).toBe('feeds');
    expect(routeLabel('/v1/config')).toBe('config');
    expect(routeLabel('/v1/health')).toBe('health');
    expect(routeLabel('/v2/session')).toBe('other');
    expect(routeLabel('/v1/sessionx')).toBe('other');
    expect(routeLabel('/')).toBe('other');
    const labels = ['session', 'aqi', 'alerts', 'feeds', 'config', 'health', 'other'];
    fc.assert(
      fc.property(fc.string(), (path) => {
        expect(labels).toContain(routeLabel(path));
      }),
    );
  });
});

test('wrangler.toml binds METRICS, RL_ALERTS and RL_READ', () => {
  expect(typeof env.METRICS?.writeDataPoint).toBe('function');
  expect(typeof env.RL_ALERTS?.limit).toBe('function');
  expect(typeof env.RL_READ?.limit).toBe('function');
});
