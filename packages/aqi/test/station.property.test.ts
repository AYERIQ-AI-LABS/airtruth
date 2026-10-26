import fc from 'fast-check';
import { test } from 'vitest';
import { CLOCK_SKEW_MINUTES, isStale, NOW_STALE_MINUTES, parseFeed, type Station } from '../src';
import live from './fixtures/live-2026-10-23.json';

const MINUTE = 60_000;
const now = new Date('2026-10-23T18:30:00+05:30');
const [crri] = parseFeed(live.cpcb).stations;
/** CRRI with last_seen `minutes` before `now` (negative: in the future), whole seconds. */
const seenAgo = (minutes: number): Station => ({
  ...crri!,
  last_seen: new Date(now.getTime() - minutes * MINUTE).toISOString(),
});

test('anything stale for validity is stale for the Now banner', () => {
  fc.assert(
    fc.property(fc.integer({ min: -60, max: 600 }), (minutes) => {
      const s = seenAgo(minutes);
      return !isStale(s, now) || isStale(s, now, NOW_STALE_MINUTES);
    }),
  );
});

test('the banner rule is exactly: older than 90 minutes, or more than 10 minutes ahead', () => {
  fc.assert(
    fc.property(fc.integer({ min: -60, max: 600 }), (minutes) => {
      const expected = minutes > NOW_STALE_MINUTES || -minutes > CLOCK_SKEW_MINUTES;
      return isStale(seenAgo(minutes), now, NOW_STALE_MINUTES) === expected;
    }),
  );
});
