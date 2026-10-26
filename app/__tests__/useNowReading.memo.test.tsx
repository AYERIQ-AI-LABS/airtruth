import * as aqi from '@airtruth/aqi';
import { renderHook } from '@testing-library/react-native';

import { useAllStations } from '../src/api/queries';
import type { StationsResult } from '../src/api/stations';
import { useLocation } from '../src/hooks/useLocation';
import { useNow } from '../src/hooks/useNow';
import { useNowReading } from '../src/hooks/useNowReading';
import { usePlaces } from '../src/store/places';
import { HOME, MIN, northOf, NOW, result, seen, station } from '../test/stations';

// #67: whole-list passes run once per data update, never per render or tick.
jest.mock('@airtruth/aqi', () => {
  const actual = jest.requireActual('@airtruth/aqi');
  return {
    ...actual,
    cityGroups: jest.fn(actual.cityGroups),
    nearestStation: jest.fn(actual.nearestStation),
  };
});
jest.mock('../src/api/queries', () => ({ useAllStations: jest.fn() }));
jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));

const cityGroups = jest.mocked(aqi.cityGroups);
const nearestStation = jest.mocked(aqi.nearestStation);
const mockedStations = jest.mocked(useAllStations);
const mockedNow = jest.mocked(useNow);

function serve(data: StationsResult) {
  mockedStations.mockReturnValue({ data, status: 'success' } as ReturnType<typeof useAllStations>);
}
const feed = () =>
  result([
    station({ ...northOf(HOME, 3), last_seen: seen(80) }),
    station({ city: 'Agra', ...northOf(HOME, -180) }),
  ]);

beforeEach(() => {
  jest.mocked(useLocation).mockReturnValue({
    status: 'granted',
    coords: HOME,
    canAskAgain: true,
    locating: false,
    servicesEnabled: true,
    request: jest.fn(),
    refresh: jest.fn(),
  });
  mockedNow.mockReturnValue(new Date(NOW));
  serve(feed());
});
afterEach(() => usePlaces.setState({ places: [], selectedKey: null }));

async function mounted() {
  const view = await renderHook(() => useNowReading());
  expect(view.result.current.kind).toBe('reading');
  cityGroups.mockClear();
  nearestStation.mockClear();
  return view;
}

test('re-rendering with the same data, inputs and minute calls neither nearestStation nor cityGroups', async () => {
  const { result: hook, rerender } = await mounted();
  const before = hook.current;
  await rerender({});
  await rerender({});
  expect(nearestStation).not.toHaveBeenCalled();
  expect(cityGroups).not.toHaveBeenCalled();
  expect(hook.current).toBe(before);
});

test('a minute tick re-ages the reading without calling nearestStation or cityGroups', async () => {
  const { result: hook, rerender } = await mounted();
  expect(hook.current).toMatchObject({ stale: false });
  mockedNow.mockReturnValue(new Date(NOW + 11 * MIN));
  await rerender({});
  expect(hook.current).toMatchObject({ kind: 'reading', stale: true });
  expect(nearestStation).not.toHaveBeenCalled();
  expect(cityGroups).not.toHaveBeenCalled();
});

test('a new stations result calls cityGroups once and nearestStation once', async () => {
  const { rerender } = await mounted();
  serve(feed());
  await rerender({});
  expect(cityGroups).toHaveBeenCalledTimes(1);
  expect(nearestStation).toHaveBeenCalledTimes(1);
});

function locatedAt(coords: { lat: number; lon: number }) {
  jest.mocked(useLocation).mockReturnValue({
    status: 'granted',
    coords,
    canAskAgain: true,
    locating: false,
    servicesEnabled: true,
    request: jest.fn(),
    refresh: jest.fn(),
  });
}

test('a new fix re-resolves the current location once, to the monitor near it', async () => {
  const far = northOf(HOME, 200);
  const nearFar = station({ ...northOf(far, 2) });
  serve(result([station({ ...northOf(HOME, 3) }), nearFar]));
  const { result: hook, rerender } = await mounted();
  locatedAt(far);
  await rerender({});
  expect(nearestStation).toHaveBeenCalledTimes(1);
  expect(hook.current).toMatchObject({ kind: 'reading', station: nearFar });
});

test('a new fix does not re-resolve a point place, which ignores the user', async () => {
  const office = northOf(HOME, 50);
  const nearOffice = station({ ...northOf(office, 2) });
  serve(result([station({ ...northOf(HOME, 3) }), nearOffice]));
  usePlaces
    .getState()
    .select(
      usePlaces.getState().add({ kind: 'point', name: 'Office', alerts: false, ...office }).key,
    );
  const { result: hook, rerender } = await mounted();
  expect(hook.current).toMatchObject({ kind: 'reading', station: nearOffice });
  locatedAt(northOf(HOME, 1));
  await rerender({});
  expect(nearestStation).not.toHaveBeenCalled();
});
