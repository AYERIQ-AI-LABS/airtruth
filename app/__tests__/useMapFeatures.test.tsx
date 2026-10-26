import { renderHook } from '@testing-library/react-native';

import { useAllStations } from '../src/api/queries';
import type { StationsResult } from '../src/api/stations';
import { useNow } from '../src/hooks/useNow';
import * as features from '../src/map/features';
import { useMapFeatures } from '../src/map/useMapFeatures';
import { MIN, NOW, result, seen, station } from '../test/stations';

// #67, Task 16 part (D6): the collection is built once per stations result,
// parameter and minute, never on a re-render (a pan, a sheet, a theme change).
jest.mock('../src/map/features', () => {
  const actual = jest.requireActual('../src/map/features');
  return { ...actual, toFeatureCollection: jest.fn(actual.toFeatureCollection) };
});
jest.mock('../src/api/queries', () => ({ useAllStations: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));

const build = jest.mocked(features.toFeatureCollection);
const mockedNow = jest.mocked(useNow);

function serve(data: StationsResult | undefined) {
  jest
    .mocked(useAllStations)
    .mockReturnValue({ data, status: data ? 'success' : 'pending' } as ReturnType<
      typeof useAllStations
    >);
}
const feed = () =>
  result([station({ pm25: 50 }), station({ pm25: null, pm10: 80 }), station({ lat: null })]);

beforeEach(() => {
  build.mockClear();
  mockedNow.mockReturnValue(new Date(NOW));
});

test('counts the located stations and those with a value for the parameter', async () => {
  serve(feed());
  const { result: hook } = await renderHook(() => useMapFeatures('pm25'));
  expect(hook.current.features.features).toHaveLength(2);
  expect(hook.current.total).toBe(2);
  expect(hook.current.withValue).toBe(1);
});

test('before any data: an empty collection, nothing built', async () => {
  serve(undefined);
  const { result: hook } = await renderHook(() => useMapFeatures('pm25'));
  expect(hook.current).toEqual({
    features: { type: 'FeatureCollection', features: [] },
    total: 0,
    withValue: 0,
  });
  expect(build).not.toHaveBeenCalled();
});

test('re-rendering with the same data, parameter and minute builds nothing again', async () => {
  serve(feed());
  const { result: hook, rerender } = await renderHook(
    ({ param }: { param: features.MapParam }) => useMapFeatures(param),
    { initialProps: { param: 'pm25' } },
  );
  const first = hook.current.features;
  expect(build).toHaveBeenCalledTimes(1);
  await rerender({ param: 'pm25' });
  await rerender({ param: 'pm25' });
  expect(build).toHaveBeenCalledTimes(1);
  expect(hook.current.features).toBe(first);
});

test('a new stations result or a parameter change builds once each', async () => {
  serve(feed());
  const { rerender } = await renderHook(
    ({ param }: { param: features.MapParam }) => useMapFeatures(param),
    { initialProps: { param: 'pm25' } },
  );
  expect(build).toHaveBeenCalledTimes(1);

  serve(feed());
  await rerender({ param: 'pm25' });
  expect(build).toHaveBeenCalledTimes(2);

  await rerender({ param: 'pm10' });
  expect(build).toHaveBeenCalledTimes(3);
  expect(build).toHaveBeenLastCalledWith(expect.any(Array), 'pm10', new Date(NOW));
});

// Review pass 1, M1: MapLibre re-sends the whole collection to native whenever it
// changes, so a minute tick reuses it unless a marker's stale state changed.
test('a minute tick that changes no stale state keeps the same collection', async () => {
  serve(result([station({ last_seen: seen(10) }), station({ last_seen: seen(200) })]));
  const { result: hook, rerender } = await renderHook(() => useMapFeatures('pm25'));
  const first = hook.current.features;
  expect(build).toHaveBeenCalledTimes(1);
  for (let m = 1; m <= 5; m++) {
    mockedNow.mockReturnValue(new Date(NOW + m * MIN));
    await rerender({});
  }
  expect(build).toHaveBeenCalledTimes(1);
  expect(hook.current.features).toBe(first);
});

test('a minute tick that turns a station stale rebuilds once, with it faded', async () => {
  serve(result([station({ last_seen: seen(119) })]));
  const { result: hook, rerender } = await renderHook(() => useMapFeatures('pm25'));
  expect(hook.current.features.features[0]!.properties.opacity).toBe(1);
  mockedNow.mockReturnValue(new Date(NOW + 2 * MIN));
  await rerender({});
  await rerender({});
  expect(build).toHaveBeenCalledTimes(2);
  expect(hook.current.features.features[0]!.properties.opacity).toBe(0.4);
});
