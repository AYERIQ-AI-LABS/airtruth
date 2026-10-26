import type * as Aqi from '@airtruth/aqi';
import { cityGroups, pointsFromRows, type Station } from '@airtruth/aqi';
import {
  QueryClientProvider,
  useIsFetching,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';

import { OAQ_BASE } from '../src/api/config';
import { ApiDepsContext } from '../src/api/context';
import type { ApiDeps } from '../src/api/deps';
import { createQueryClient } from '../src/api/queryClient';
import { useAllStations } from '../src/api/queries';
import type { Last24h } from '../src/api/schemas';
import { useNow } from '../src/hooks/useNow';
import { useNowReading, type NowState } from '../src/hooks/useNowReading';
import {
  deriveTrend,
  trendSubjectOf,
  useTrend,
  type TrendSubjectResult,
} from '../src/hooks/useTrend';
import { json, makeDeps, NOW_SEC, signature, status, type Answer } from '../test/apiFakes';
import { cityPlace, HOME, NOW, pointPlace, station, stationPlace } from '../test/stations';
import { DIP_NOW, dipDay, ist, last24h, PM_MODERATE } from '../test/trendFixtures';

jest.mock('../src/hooks/useNowReading', () => ({
  ...jest.requireActual('../src/hooks/useNowReading'),
  useNowReading: jest.fn(),
}));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));
// Wrapped, not replaced, so the memo test can count calls (review item 12).
jest.mock('@airtruth/aqi', () => {
  const actual = jest.requireActual<typeof Aqi>('@airtruth/aqi');
  return { ...actual, pointsFromRows: jest.fn(actual.pointsFromRows) };
});

const mockedNowReading = jest.mocked(useNowReading);
const mockedNow = jest.mocked(useNow);

const common = { offline: false, failedProviders: [], fetchedAt: NOW } as const;
const crri = station({ id: '103', name: 'CRRI Mathura Road', pm25: 120 });

function readingState(s: Station = crri): NowState {
  return {
    kind: 'reading',
    place: null,
    station: s,
    stationKind: 'reference',
    at: HOME,
    distanceKm: 1,
    aqi: {
      aqi: 300,
      band: 'poor',
      dominant: 'pm25',
      capped: false,
      complete: false,
      subIndices: {},
    },
    ageMinutes: 10,
    stale: false,
    ...common,
  };
}

function cityState(stations: Station[] | null): NowState {
  const group = stations ? (cityGroups(stations, new Date(NOW))[0] ?? null) : null;
  return {
    kind: 'city',
    place: cityPlace('Delhi', HOME),
    city: 'Delhi',
    group,
    average: null,
    ageMinutes: group ? 10 : null,
    ...common,
  };
}

// --- trendSubjectOf: which station Trend shows (D3, D10) --------------------------

describe('trendSubjectOf', () => {
  test('loading and error pass through', () => {
    expect(trendSubjectOf({ kind: 'loading' })).toEqual({ kind: 'loading' });
    expect(trendSubjectOf({ kind: 'error', message: 'errors.noData' })).toEqual({ kind: 'error' });
  });

  test.each(['denied', 'services_off', 'no_fix'] as const)(
    'denied (%s) is empty with no_location',
    (reason) => {
      expect(trendSubjectOf({ kind: 'denied', reason, canAskAgain: true })).toEqual({
        kind: 'empty',
        reason: 'no_location',
      });
    },
  );

  test('no_monitor is empty with no_monitor', () => {
    const state: NowState = {
      kind: 'no_monitor',
      place: null,
      at: HOME,
      nearestCity: null,
      ...common,
    };
    expect(trendSubjectOf(state)).toEqual({ kind: 'empty', reason: 'no_monitor' });
  });

  test('a reading gives its station and place', () => {
    const place = stationPlace(crri);
    expect(trendSubjectOf({ ...readingState(), place } as NowState)).toEqual({
      kind: 'subject',
      subject: { place, station: crri, city: null },
    });
  });

  test('no_reading with a station still shows its history; without one it is no_monitor', () => {
    const place = pointPlace(HOME);
    const base = { kind: 'no_reading', place, at: HOME, distanceKm: 1, ageMinutes: 5, ...common };
    expect(trendSubjectOf({ ...base, station: crri } as NowState)).toEqual({
      kind: 'subject',
      subject: { place, station: crri, city: null },
    });
    expect(trendSubjectOf({ ...base, station: null } as NowState)).toEqual({
      kind: 'empty',
      reason: 'no_monitor',
    });
  });

  test('a city place uses the station with the highest AQI in its group', () => {
    const low = station({ id: 'low', pm25: 20 });
    const high = station({ id: 'high', pm25: 200 });
    const mid = station({ id: 'mid', pm25: 90 });
    const result = trendSubjectOf(cityState([low, high, mid]));
    expect(result).toMatchObject({
      kind: 'subject',
      subject: { station: { id: 'high' }, city: 'Delhi', place: { kind: 'city' } },
    });
  });

  test('a city place with a null group is empty', () => {
    expect(trendSubjectOf(cityState(null))).toEqual({ kind: 'empty', reason: 'no_monitor' });
  });
});

// --- deriveTrend: every status (D10) ---------------------------------------------

describe('deriveTrend', () => {
  const subject: TrendSubjectResult = {
    kind: 'subject',
    subject: { place: null, station: crri, city: null },
  };
  const none = { status: 'pending', data: undefined } as const;

  test('loading, error and empty subjects need no history', () => {
    expect(deriveTrend({ kind: 'loading' }, none, DIP_NOW)).toMatchObject({
      status: 'loading',
      points: [],
      window: null,
      subject: null,
    });
    expect(deriveTrend({ kind: 'error' }, none, DIP_NOW).status).toBe('error');
    expect(deriveTrend({ kind: 'empty', reason: 'no_location' }, none, DIP_NOW)).toMatchObject({
      status: 'empty',
      reason: 'no_location',
    });
  });

  test('history pending is loading; failed with no data is error', () => {
    expect(deriveTrend(subject, none, DIP_NOW)).toMatchObject({
      status: 'loading',
      subject: subject.kind === 'subject' ? subject.subject : null,
    });
    expect(deriveTrend(subject, { status: 'error', data: undefined }, DIP_NOW).status).toBe(
      'error',
    );
  });

  test('the 96-point fixture gives the 13:00-16:00 window, a climb at 16:15 and the summary', () => {
    const r = deriveTrend(subject, { status: 'success', data: dipDay() }, DIP_NOW);
    expect(r.status).toBe('ready');
    expect(r.reason).toBeNull();
    expect(r.offline).toBe(false);
    expect(r.points).toHaveLength(96);
    expect(r.window).toMatchObject({ start: ist('13:00'), end: ist('16:00'), band: 'moderate' });
    expect(r.climb).toEqual(ist('16:15'));
    expect(r.summary).toMatchObject({ peak: { aqi: 350 }, low: { aqi: 149, t: ist('13:00') } });
    expect(r.now).toBe(DIP_NOW);
  });

  test('an empty feed is empty with no_history', () => {
    const r = deriveTrend(subject, { status: 'success', data: last24h([]) }, DIP_NOW);
    expect(r).toMatchObject({ status: 'empty', reason: 'no_history', points: [], window: null });
  });

  test('a feed whose readings are weeks old is empty, never shown as today (Review Focus 1)', () => {
    const old = dipDay('2026-09-07');
    expect(deriveTrend(subject, { status: 'success', data: old }, DIP_NOW)).toMatchObject({
      status: 'empty',
      reason: 'no_history',
      summary: null,
    });
  });

  test('a failed refresh beside weeks-old data is empty, not offline: no history is shown (review 2)', () => {
    const r = deriveTrend(subject, { status: 'error', data: dipDay('2026-09-07') }, DIP_NOW);
    expect(r).toMatchObject({ status: 'empty', reason: 'no_history', offline: false });
  });

  test('a failed refresh beside cached data is ready and offline', () => {
    const r = deriveTrend(subject, { status: 'error', data: dipDay() }, DIP_NOW);
    expect(r).toMatchObject({ status: 'ready', offline: true });
  });

  test('a short day has points but no window', () => {
    const data = last24h([
      [ist('22:00'), PM_MODERATE],
      [ist('22:15'), PM_MODERATE],
    ]);
    const r = deriveTrend(subject, { status: 'success', data }, DIP_NOW);
    expect(r).toMatchObject({ status: 'ready', window: null, climb: null });
    expect(r.points).toHaveLength(2);
  });
});

// --- useTrend end to end --------------------------------------------------------

const clients: QueryClient[] = [];
afterEach(() => {
  clients.splice(0).forEach((c) => c.clear());
  jest.restoreAllMocks();
});

/** A fetch answer held back until `release()`, so a test can see the loading state. */
function held() {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release: () => release() };
}

function setup(answer: (url: string) => Answer | Promise<Answer> = () => json(dipDay())) {
  const deps = makeDeps((url) => answer(url), { workerUrl: null });
  deps.store.set(
    'session',
    JSON.stringify({ baseUrl: OAQ_BASE, signature: signature('s'), expiresAt: NOW_SEC + 86_400 }),
  );
  const client = createQueryClient();
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(ApiDepsContext.Provider, { value: deps as ApiDeps }, children),
    );
  return { deps, client, wrapper };
}

describe('useTrend', () => {
  beforeEach(() => {
    mockedNow.mockReturnValue(DIP_NOW);
  });

  test('fetches the Now station’s last 24 hours and returns the trend', async () => {
    mockedNowReading.mockReturnValue(readingState());
    const gate = held();
    const { deps, wrapper } = setup(() => gate.wait.then(() => json(dipDay())));
    const { result } = await renderHook(() => useTrend(), { wrapper });
    expect(result.current.status).toBe('loading');
    gate.release();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(String(deps.fetch.mock.calls[0]![0])).toContain(
      'provider=cpcb/live/sensors/103/last24h.json',
    );
    expect(result.current.window).toMatchObject({ start: ist('13:00'), end: ist('16:00') });
    expect(result.current.subject?.station.id).toBe('103');
  });

  test('a city place fetches its worst station', async () => {
    mockedNowReading.mockReturnValue(
      cityState([station({ id: 'a', pm25: 20 }), station({ id: 'worst', pm25: 250 })]),
    );
    const { deps, wrapper } = setup();
    const { result } = await renderHook(() => useTrend(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(String(deps.fetch.mock.calls[0]![0])).toContain('/sensors/worst/last24h.json');
    expect(result.current.subject?.city).toBe('Delhi');
  });

  test('no station: no history request, even on refresh', async () => {
    mockedNowReading.mockReturnValue({ kind: 'denied', reason: 'denied', canAskAgain: true });
    const { deps, wrapper } = setup();
    const { result } = await renderHook(() => useTrend(), { wrapper });
    expect(result.current).toMatchObject({ status: 'empty', reason: 'no_location' });
    await act(async () => {
      result.current.refresh();
    });
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  test('Now error: refresh refetches the stations feed, as the copy promises (review item 1)', async () => {
    mockedNowReading.mockReturnValue({ kind: 'error', message: 'errors.noData' });
    const { deps, wrapper } = setup(() => status(404));
    const feeds = () =>
      deps.fetch.mock.calls.filter((c) => String(c[0]).includes('all_stations_latest')).length;
    // useNowReading's own useAllStations observer, as in the app.
    const { result } = await renderHook(
      () => {
        const stations = useAllStations();
        void stations.status;
        return useTrend();
      },
      { wrapper },
    );
    await waitFor(() => expect(feeds()).toBe(5));
    expect(result.current.status).toBe('error');
    await act(async () => {
      result.current.refresh();
    });
    await waitFor(() => expect(feeds()).toBe(10));
    expect(deps.fetch.mock.calls.some((c) => String(c[0]).includes('last24h'))).toBe(false);
  });

  test('refreshing is the pull only, not a background refetch (review item 3)', async () => {
    mockedNowReading.mockReturnValue(readingState());
    let gate = held();
    const { wrapper } = setup(() => gate.wait.then(() => json(dipDay())));
    const { result } = await renderHook(
      () => ({ trend: useTrend(), client: useQueryClient(), fetching: useIsFetching() }),
      { wrapper },
    );
    gate.release();
    await waitFor(() => expect(result.current.trend.status).toBe('ready'));

    // A focus or mount refetch: no pull spinner.
    gate = held();
    let background: Promise<unknown> = Promise.resolve();
    await act(async () => {
      background = result.current.client.refetchQueries({ queryKey: ['last24h'] });
    });
    // Wait for the render that sees the refetch.
    await waitFor(() => expect(result.current.fetching).toBe(1));
    expect(result.current.trend.refreshing).toBe(false);
    gate.release();
    await act(async () => {
      await background;
    });

    // The pull: the spinner shows until the refetch settles.
    gate = held();
    await act(async () => {
      result.current.trend.refresh();
    });
    expect(result.current.trend.refreshing).toBe(true);
    gate.release();
    await waitFor(() => expect(result.current.trend.refreshing).toBe(false));
  });

  test('a minute tick re-cuts the day but does not re-parse the file (review item 12)', async () => {
    mockedNowReading.mockReturnValue(readingState());
    const { wrapper } = setup();
    const { result, rerender } = await renderHook(() => useTrend(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const parsed = jest.mocked(pointsFromRows).mock.calls.length;
    const later = new Date(DIP_NOW.getTime() + 60_000);
    mockedNow.mockReturnValue(later);
    await rerender({});
    expect(result.current.now).toBe(later);
    expect(jest.mocked(pointsFromRows).mock.calls.length).toBe(parsed);
  });

  test('a failed fetch with no cache is error', async () => {
    mockedNowReading.mockReturnValue(readingState());
    const { wrapper } = setup(() => status(404));
    const { result } = await renderHook(() => useTrend(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  test('refresh refetches even inside the stale time (pull to refresh)', async () => {
    mockedNowReading.mockReturnValue(readingState());
    const { deps, wrapper } = setup();
    const { result } = await renderHook(() => useTrend(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      result.current.refresh();
    });
    await waitFor(() => expect(deps.fetch).toHaveBeenCalledTimes(2));
  });

  test('a cached history for another station is not shown for this one', async () => {
    mockedNowReading.mockReturnValue(readingState(station({ id: 'other' })));
    const gate = held();
    const { client, wrapper } = setup(() => gate.wait.then(() => json(last24h([]))));
    client.setQueryData<Last24h>(['last24h', 'cpcb', '103'], dipDay());
    const { result } = await renderHook(() => useTrend(), { wrapper });
    expect(result.current.status).toBe('loading');
    expect(result.current.points).toEqual([]);
    gate.release();
    await waitFor(() => expect(result.current.status).toBe('empty'));
  });
});
