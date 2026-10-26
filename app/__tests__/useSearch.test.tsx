import { renderHook } from '@testing-library/react-native';

import { useStationsSnapshot } from '../src/hooks/useNearest';
import { useSearch } from '../src/hooks/useSearch';
import { search, searchIndex } from '../src/search/index';
import { snap, station } from '../test/stations';

jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStationsSnapshot: jest.fn(),
}));
const mocked = jest.mocked(useStationsSnapshot);
type Query = ReturnType<typeof useStationsSnapshot>['query'];

const refetch = jest.fn();
function give(snapshot: ReturnType<typeof snap> | null, status: Query['status'] = 'success') {
  mocked.mockReturnValue({ snapshot, query: { status, refetch } as unknown as Query });
}

const kunj = station({ name: 'Vasant Kunj' });
const snapshot = snap([kunj, station({ name: 'Silk Board', city: 'Bengaluru' })]);

test('ready: the results of search over the snapshot’s index', async () => {
  give(snapshot);
  const { result } = await renderHook(() => useSearch('vasant'));
  const expected = search(searchIndex(snapshot), 'vasant');
  expect(result.current.status).toBe('ready');
  expect(result.current.stations).toEqual(expected.stations);
  expect(result.current.sections).toEqual(expected.sections);
});

test('loading before data, error when the first load failed; retry refetches', async () => {
  give(null, 'pending');
  const { result, rerender } = await renderHook(() => useSearch('vasant'));
  expect(result.current.status).toBe('loading');
  expect(result.current.stations).toEqual([]);
  give(null, 'error');
  await rerender({});
  expect(result.current.status).toBe('error');
  result.current.retry();
  expect(refetch).toHaveBeenCalledTimes(1);
});

test('the same query over the same snapshot returns the same result lists', async () => {
  give(snapshot);
  const { result, rerender } = await renderHook(() => useSearch('vasant'));
  const first = result.current.stations;
  await rerender({});
  expect(result.current.stations).toBe(first);
});

// Review pass 1, M5: a failed refresh over cached data, as Now's offline (Task 14, D8).
test('offline when the refetch failed with a snapshot shown, with its fetch time', async () => {
  give(snapshot, 'error');
  const { result, rerender } = await renderHook(() => useSearch('vasant'));
  expect(result.current.status).toBe('ready');
  expect(result.current.offline).toBe(true);
  expect(result.current.fetchedAt).toBe(snapshot.fetchedAt);
  give(snapshot, 'success');
  await rerender({});
  expect(result.current.offline).toBe(false);
});
