import * as aqi from '@airtruth/aqi';
import { renderHook } from '@testing-library/react-native';

import { useAllStations } from '../src/api/queries';
import type { StationsResult } from '../src/api/stations';
import {
  snapshotOf,
  staleAlternative,
  useStaleAlternative,
  useStationsSnapshot,
} from '../src/hooks/useNearest';
import { useNow } from '../src/hooks/useNow';
import { HOME, MIN, northOf, NOW, result, seen, snap, station } from '../test/stations';

jest.mock('@airtruth/aqi', () => {
  const actual = jest.requireActual('@airtruth/aqi');
  return { ...actual, cityGroups: jest.fn(actual.cityGroups) };
});
jest.mock('../src/api/queries', () => ({ useAllStations: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));

const cityGroups = jest.mocked(aqi.cityGroups);
const mockedStations = jest.mocked(useAllStations);
const mockedNow = jest.mocked(useNow);
const now = new Date(NOW);

function serve(data: StationsResult | undefined) {
  mockedStations.mockReturnValue({ data } as ReturnType<typeof useAllStations>);
}

beforeEach(() => {
  cityGroups.mockClear();
  mockedNow.mockReturnValue(now);
});

test('a 100-minute-old station that is the only one in range has no alternative', () => {
  const stale = station({ last_seen: seen(100) });
  const alsoStale = station({ ...northOf(HOME, 3), last_seen: seen(100) });
  expect(staleAlternative(snap([stale]), stale, HOME, now)).toBeNull();
  expect(staleAlternative(snap([stale, alsoStale]), stale, HOME, now)).toBeNull();
});

test('the alternative skips the station itself and monitors 90–120 minutes old, and returns a live one', () => {
  const stale = station({ last_seen: seen(100) });
  const nearlyStale = station({ ...northOf(HOME, 1), last_seen: seen(95) });
  const live = station({ ...northOf(HOME, 6), last_seen: seen(5) });
  const quiet = station({ ...northOf(HOME, 2), last_seen: seen(5), pm25: null });
  const alt = staleAlternative(snap([stale, nearlyStale, quiet, live]), stale, HOME, now);
  expect(alt?.station).toBe(live);
  expect(alt?.distanceKm).toBeCloseTo(6, 6);
});

test('the alternative stays within 25 km', () => {
  const stale = station({ last_seen: seen(100) });
  const far = station({ ...northOf(HOME, 30), last_seen: seen(5) });
  expect(staleAlternative(snap([stale, far]), stale, HOME, now)).toBeNull();
});

test('the alternative uses the live clock, not the snapshot', () => {
  const asOf = NOW - 60 * MIN;
  const stale = station({ last_seen: seen(100, asOf) });
  // 30 minutes old at asOf, 90+ by now.
  const other = station({ ...northOf(HOME, 3), last_seen: seen(31, asOf) });
  const snapshot = snap([stale, other], asOf);
  expect(staleAlternative(snapshot, stale, HOME, new Date(asOf))?.station).toBe(other);
  expect(staleAlternative(snapshot, stale, HOME, now)).toBeNull();
});

test('a station place with location denied (at null) gets an alternative measured from the station', async () => {
  const stale = station({ ...northOf(HOME, 50), last_seen: seen(100) });
  const live = station({ ...northOf(HOME, 54), last_seen: seen(5) });
  serve(result([stale, live]));
  const { result: hook } = await renderHook(() => useStaleAlternative(stale, null));
  expect(hook.current?.station).toBe(live);
  expect(hook.current?.distanceKm).toBeCloseTo(4, 6);
});

test('useStaleAlternative is null for a null station, a fresh station, or with no position at all', async () => {
  const fresh = station();
  const unlocated = station({ lat: null, lon: null, last_seen: seen(100) });
  const live = station({ last_seen: seen(5) });
  serve(result([fresh, unlocated, live]));
  const { result: hook, rerender } = await renderHook(
    ({ s }: { s: aqi.Station | null }) => useStaleAlternative(s, null),
    { initialProps: { s: null as aqi.Station | null } },
  );
  expect(hook.current).toBeNull();
  await rerender({ s: fresh });
  expect(hook.current).toBeNull();
  await rerender({ s: unlocated });
  expect(hook.current).toBeNull();
});

test('useStationsSnapshot returns the same snapshot until the query data changes', async () => {
  const first = result([station()]);
  serve(first);
  const { result: hook, rerender } = await renderHook(() => useStationsSnapshot());
  const snapshot = hook.current.snapshot;
  expect(snapshot).toBe(snapshotOf(first));
  await rerender({});
  expect(hook.current.snapshot).toBe(snapshot);
  serve(result([station()]));
  await rerender({});
  expect(hook.current.snapshot).not.toBe(snapshot);
  serve(undefined);
  await rerender({});
  expect(hook.current.snapshot).toBeNull();
});

test('two hooks over the same query data get the same snapshot object and cityGroups runs once', async () => {
  serve(result([station(), station({ city: 'Agra', ...northOf(HOME, -180) })]));
  const { result: hook } = await renderHook(() => [useStationsSnapshot(), useStationsSnapshot()]);
  const [a, b] = hook.current;
  expect(a!.snapshot).not.toBeNull();
  expect(a!.snapshot).toBe(b!.snapshot);
  expect(cityGroups).toHaveBeenCalledTimes(1);
});

test('useStaleAlternative follows the clock: none while fresh, one once the station passes 90 minutes', async () => {
  const ageing = station({ last_seen: seen(85) });
  const live = station({ ...northOf(HOME, 4), last_seen: seen(5) });
  serve(result([ageing, live]));
  const { result: hook, rerender } = await renderHook(() => useStaleAlternative(ageing, HOME));
  expect(hook.current).toBeNull();
  mockedNow.mockReturnValue(new Date(NOW + 10 * MIN));
  await rerender({});
  expect(hook.current?.station).toBe(live);
});

test('useStaleAlternative follows the position it is measured from', async () => {
  const stale = station({ last_seen: seen(100) });
  const north = station({ ...northOf(HOME, 6), last_seen: seen(5) });
  const south = station({ ...northOf(HOME, -16), last_seen: seen(5) });
  serve(result([stale, north, south]));
  const { result: hook, rerender } = await renderHook(
    ({ at }: { at: aqi.LatLon }) => useStaleAlternative(stale, at),
    { initialProps: { at: HOME } },
  );
  expect(hook.current?.station).toBe(north);
  await rerender({ at: northOf(HOME, -14) });
  expect(hook.current?.station).toBe(south);
});
