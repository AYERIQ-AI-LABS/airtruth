import { renderHook } from '@testing-library/react-native';

import { useLocation } from '../src/hooks/useLocation';
import { useStationsSnapshot } from '../src/hooks/useNearest';
import { useNow } from '../src/hooks/useNow';
import { readingAt, resolvePlaceReading, selectReading } from '../src/hooks/useNowReading';
import { usePlaceReading } from '../src/hooks/usePlaceReading';
import type { LocationSnapshot } from '../src/store/location';
import type { Place } from '../src/store/places';
import {
  cityPlace,
  HOME,
  MIN,
  northOf,
  NOW,
  pointPlace,
  snap,
  station,
  stationPlace,
} from '../test/stations';

// Task 15, D14 (#67): each row picks its monitor once per data update and
// position, and re-ages once per minute; every row shares the one snapshot.
jest.mock('../src/hooks/useNowReading', () => {
  const actual = jest.requireActual('../src/hooks/useNowReading');
  return {
    ...actual,
    selectReading: jest.fn(actual.selectReading),
    readingAt: jest.fn(actual.readingAt),
  };
});
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStationsSnapshot: jest.fn(),
}));
jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));

const select = jest.mocked(selectReading);
const age = jest.mocked(readingAt);
type Snapshot = ReturnType<typeof snap>;
type Query = ReturnType<typeof useStationsSnapshot>['query'];

const near = station({ name: 'CRRI Mathura Road', ...northOf(HOME, 1.8) });
const far = station({ name: 'Gurugram Sec 44', ...northOf(HOME, 20) });
const stations = [near, far];
let snapshot: Snapshot = snap(stations);

function give(over: {
  snapshot?: Snapshot | null;
  coords?: LocationSnapshot['coords'];
  now?: number;
}) {
  jest.mocked(useStationsSnapshot).mockReturnValue({
    snapshot: over.snapshot === undefined ? snapshot : over.snapshot,
    query: {} as Query,
  });
  jest.mocked(useLocation).mockReturnValue({
    status: 'granted',
    coords: over.coords === undefined ? HOME : over.coords,
    canAskAgain: true,
    locating: false,
    servicesEnabled: true,
    request: jest.fn(),
    refresh: jest.fn(),
  });
  jest.mocked(useNow).mockReturnValue(new Date(over.now ?? NOW));
}

beforeEach(() => {
  snapshot = snap(stations);
  give({});
  select.mockClear();
  age.mockClear();
});

const now = new Date(NOW);
test.each<[string, Place]>([
  ['a station place', stationPlace(far)],
  ['a point place', pointPlace(northOf(HOME, 19))],
  ['a city place', cityPlace('Delhi', HOME)],
])('%s reads what resolvePlaceReading gives', async (_, place) => {
  const { result } = await renderHook(() => usePlaceReading(place));
  expect(result.current).toEqual(resolvePlaceReading(place, snapshot, HOME, now));
});

test('the current location reads the nearest monitor to the fix', async () => {
  const { result } = await renderHook(() => usePlaceReading(null));
  expect(result.current).toEqual(resolvePlaceReading(null, snapshot, HOME, now));
  expect(result.current).toMatchObject({ kind: 'reading', station: near });
});

test('null before data, and for the current location without a fix', async () => {
  give({ snapshot: null });
  const before = await renderHook(() => usePlaceReading(stationPlace(near)));
  expect(before.result.current).toBeNull();
  give({ coords: null });
  const unplaced = await renderHook(() => usePlaceReading(null));
  expect(unplaced.result.current).toBeNull();
});

test('re-rendering with the same inputs selects once; a minute tick only re-ages', async () => {
  const place = pointPlace(HOME);
  const { result, rerender } = await renderHook(() => usePlaceReading(place));
  await rerender({});
  expect(select).toHaveBeenCalledTimes(1);
  expect(age).toHaveBeenCalledTimes(1);
  const first = result.current;
  give({ now: NOW + MIN });
  await rerender({});
  expect(select).toHaveBeenCalledTimes(1);
  expect(age).toHaveBeenCalledTimes(2);
  expect(result.current).not.toBe(first);
});

test('a new fix re-selects a station place and the current location, not a point or city', async () => {
  const rows = [stationPlace(near), null, pointPlace(HOME), cityPlace('Delhi', HOME)] as const;
  const hooks = [];
  for (const place of rows) hooks.push(await renderHook(() => usePlaceReading(place)));
  expect(select).toHaveBeenCalledTimes(4);
  give({ coords: northOf(HOME, 1) });
  for (const h of hooks) await h.rerender({});
  expect(select).toHaveBeenCalledTimes(6);
  expect(select.mock.calls.slice(4).map(([p]) => p?.kind ?? 'current')).toEqual([
    'station',
    'current',
  ]);
});

test('a new stations result re-selects once', async () => {
  const place = pointPlace(HOME);
  const { rerender } = await renderHook(() => usePlaceReading(place));
  snapshot = snap([...stations]);
  give({});
  await rerender({});
  await rerender({});
  expect(select).toHaveBeenCalledTimes(2);
});
