import type { ProviderId, Station } from '@airtruth/aqi';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';

import { HANDSHAKE_URL, OAQ_BASE, PROVIDERS } from '../src/api/config';
import { ApiDepsContext } from '../src/api/context';
import type { ApiDeps } from '../src/api/deps';
import { createQueryClient } from '../src/api/queryClient';
import { feedPath, type StationsResult } from '../src/api/stations';
import { useLocation } from '../src/hooks/useLocation';
import { snapshotOf } from '../src/hooks/useNearest';
import { useNow } from '../src/hooks/useNow';
import {
  deriveNowState,
  locationIssue,
  useNowReading,
  type NowInputs,
} from '../src/hooks/useNowReading';
import type { LocationSnapshot } from '../src/store/location';
import { usePlaces } from '../src/store/places';
import {
  handshakeBody,
  json,
  makeDeps,
  NOW as API_NOW,
  status,
  WORKER,
  type Answer,
} from '../test/apiFakes';
import {
  cityPlace,
  HOME,
  MIN,
  northOf,
  pointPlace,
  result,
  seen,
  station,
  stationPlace,
} from '../test/stations';

jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));

const mockedLocation = jest.mocked(useLocation);
const mockedNow = jest.mocked(useNow);
const now = new Date(API_NOW);

const located = (over: Partial<LocationSnapshot> = {}): LocationSnapshot => ({
  status: 'granted',
  coords: HOME,
  canAskAgain: true,
  locating: false,
  servicesEnabled: true,
  ...over,
});

// --- deriveNowState: the state machine, no React --------------------------------

const near = station({ ...northOf(HOME, 3), last_seen: seen(10, API_NOW) });
const data = result([near], API_NOW);
/** A query's status and data, turned into NowInputs (status plus the snapshot of the data). */
type Over = Partial<Omit<NowInputs, 'queryStatus'>> & {
  query?: { status: NowInputs['queryStatus']; data: StationsResult | undefined };
};
function inputs({ query = { status: 'success', data }, ...over }: Over = {}): NowInputs {
  return {
    place: null,
    location: located(),
    queryStatus: query.status,
    snapshot: query.data ? snapshotOf(query.data) : null,
    now,
    ...over,
  };
}

test.each(['idle', 'asking'] as const)('no place and location %s → loading', (s) => {
  expect(deriveNowState(inputs({ location: located({ status: s, coords: null }) }))).toEqual({
    kind: 'loading',
  });
});

// Task 14, D10: the screen asks the same helper as stage 1 why the location is unusable.
test.each([
  [{ status: 'denied', servicesEnabled: true }, 'denied'],
  [{ status: 'denied', servicesEnabled: false }, 'denied'],
  [{ status: 'unavailable', servicesEnabled: false }, 'services_off'],
  [{ status: 'unavailable', servicesEnabled: true }, 'no_fix'],
  [{ status: 'granted', servicesEnabled: true }, null],
  [{ status: 'idle', servicesEnabled: true }, null],
  [{ status: 'asking', servicesEnabled: true }, null],
] as const)('locationIssue(%j) is %s', (location, issue) => {
  expect(locationIssue(location)).toBe(issue);
});

test('denied with no places → denied with its canAskAgain', () => {
  const location = located({ status: 'denied', coords: null, canAskAgain: false });
  expect(deriveNowState(inputs({ location }))).toEqual({
    kind: 'denied',
    reason: 'denied',
    canAskAgain: false,
  });
});

test('no place, granted, first fix in flight → loading', () => {
  const location = located({ coords: null, locating: true });
  expect(deriveNowState(inputs({ location }))).toEqual({ kind: 'loading' });
});

test.each([
  [true, 'no_fix'],
  [false, 'services_off'],
] as const)(
  'no place and location unavailable, servicesEnabled %s → denied, reason %s',
  (servicesEnabled, reason) => {
    const location = located({ status: 'unavailable', coords: null, servicesEnabled });
    expect(deriveNowState(inputs({ location }))).toEqual({
      kind: 'denied',
      reason,
      canAskAgain: true,
    });
  },
);

test('a selected place resolves while location is denied', () => {
  const location = located({ status: 'denied', coords: null });
  const place = stationPlace(near);
  expect(deriveNowState(inputs({ place, location }))).toMatchObject({
    kind: 'reading',
    place,
    station: near,
    distanceKm: null,
    offline: false,
  });
});

test('a refresh with a position keeps the reading instead of flashing loading', () => {
  const location = located({ coords: HOME, locating: true });
  expect(deriveNowState(inputs({ location }))).toMatchObject({ kind: 'reading', station: near });
});

test('a point place resolves through stage 1 from the point', () => {
  const office = northOf(HOME, 100);
  const nearOffice = station({ ...northOf(office, 2), last_seen: seen(10, API_NOW) });
  const place = pointPlace(office);
  const d = result([near, nearOffice], API_NOW);
  const location = located({ status: 'denied', coords: null });
  expect(
    deriveNowState(
      inputs({ place, location, query: { status: 'success', data: d }, snapshot: snapshotOf(d) }),
    ),
  ).toMatchObject({ kind: 'reading', place, station: nearOffice, offline: false });
});

test('a city place resolves through stage 1 to its city average', () => {
  const snapshot = snapshotOf(data);
  const group = snapshot.groups[0]!;
  const place = cityPlace('Delhi', group.centroid);
  expect(deriveNowState(inputs({ place, snapshot }))).toMatchObject({
    kind: 'city',
    place,
    group,
    offline: false,
    failedProviders: [],
  });
});

test('asking for permission with a position keeps the reading instead of blanking it', () => {
  const location = located({ status: 'asking', coords: HOME });
  expect(deriveNowState(inputs({ location }))).toMatchObject({ kind: 'reading', station: near });
});

test('loading is one shared object, so a re-render while loading returns the same state', () => {
  const idle = inputs({ location: located({ status: 'idle', coords: null }) });
  expect(deriveNowState(idle)).toBe(deriveNowState(idle));
  const pending = inputs({ query: { status: 'pending', data: undefined } });
  expect(deriveNowState(pending)).toBe(deriveNowState(pending));
  expect(deriveNowState(pending)).toBe(deriveNowState(idle));
});

test('no data yet → loading; no data and the query failed → error errors.noData', () => {
  expect(deriveNowState(inputs({ query: { status: 'pending', data: undefined } }))).toEqual({
    kind: 'loading',
  });
  expect(deriveNowState(inputs({ query: { status: 'error', data: undefined } }))).toEqual({
    kind: 'error',
    message: 'errors.noData',
  });
});

test('a selected place, a failed query and no cache → error errors.noData, not loading', () => {
  const place = stationPlace(near);
  const location = located({ status: 'denied', coords: null });
  expect(
    deriveNowState(inputs({ place, location, query: { status: 'error', data: undefined } })),
  ).toEqual({ kind: 'error', message: 'errors.noData' });
});

test('a successful result with no stations → error errors.noData, not no_monitor', () => {
  const empty = result([], API_NOW);
  expect(deriveNowState(inputs({ query: { status: 'success', data: empty } }))).toEqual({
    kind: 'error',
    message: 'errors.noData',
  });
});

test('query error with cached data → offline: true and the cached reading', () => {
  expect(deriveNowState(inputs({ query: { status: 'error', data } }))).toMatchObject({
    kind: 'reading',
    station: near,
    offline: true,
  });
});

test("failed providers surface as failedProviders, and fetchedAt is the snapshot's", () => {
  const partial: StationsResult = result([near], API_NOW - 5 * MIN, ['airview']);
  expect(deriveNowState(inputs({ query: { status: 'success', data: partial } }))).toMatchObject({
    kind: 'reading',
    failedProviders: ['airview'],
    fetchedAt: API_NOW - 5 * MIN,
    offline: false,
  });
});

// --- useNowReading through the real API client (R6) -----------------------------

/** One station per provider: CPCB's 3 km from HOME, the others 300 km and more away. */
function feedStations(p: ProviderId): Station[] {
  if (p === 'cpcb') return [{ ...near, provider: 'cpcb', id: 'near' }];
  const km = 300 + 100 * PROVIDERS.indexOf(p);
  return [
    station({
      provider: p,
      id: `${p}-far`,
      city: p,
      ...northOf(HOME, km),
      last_seen: seen(10, API_NOW),
    }),
  ];
}
const feed = (p: ProviderId) =>
  json({ provider: p, generated_at: seen(5, API_NOW), stations: feedStations(p) });
const providerOf = (url: string): ProviderId | null =>
  PROVIDERS.find((p) => url.startsWith(`${OAQ_BASE}${feedPath(p)}`)) ?? null;

/** Deps whose fetch routes the worker, the keyless handshake and the five feeds. */
function apiDeps(feedAnswer: (p: ProviderId, call: number) => Answer, over: Partial<ApiDeps> = {}) {
  let handshakes = 0;
  const calls = new Map<ProviderId, number>();
  const deps = makeDeps(
    (url) => {
      if (url.startsWith(WORKER)) return 'network';
      if (url === HANDSHAKE_URL) {
        handshakes += 1;
        return json(handshakeBody(`direct${handshakes}`));
      }
      const p = providerOf(url);
      if (p === null) throw new Error(`unexpected fetch ${url}`);
      const call = (calls.get(p) ?? 0) + 1;
      calls.set(p, call);
      return feedAnswer(p, call);
    },
    { random: () => 0, ...over },
  );
  return { deps, handshakes: () => handshakes, calls };
}

let clients: QueryClient[] = [];
function render(deps: ApiDeps, seed?: { data: StationsResult; updatedAt: number }) {
  const client = createQueryClient();
  clients.push(client);
  if (seed) client.setQueryData(['stations'], seed.data, { updatedAt: seed.updatedAt });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(ApiDepsContext.Provider, { value: deps }, children),
    );
  return renderHook(() => useNowReading(), { wrapper });
}

beforeEach(() => {
  mockedLocation.mockReturnValue({
    ...located(),
    request: jest.fn(),
    refresh: jest.fn(),
  } as ReturnType<typeof useLocation>);
  mockedNow.mockReturnValue(now);
});
afterEach(() => {
  for (const c of clients) c.clear();
  clients = [];
  usePlaces.setState({ places: [], selectedKey: null });
});

test('R6 worker unreachable → reading through the direct handshake', async () => {
  const { deps, handshakes } = apiDeps((p) => feed(p), { workerUrl: WORKER });
  const { result: hook } = await render(deps);
  await waitFor(() => expect(hook.current.kind).toBe('reading'));
  expect(hook.current).toMatchObject({ kind: 'reading', offline: false, failedProviders: [] });
  expect(handshakes()).toBe(1);
  expect(deps.fetch.mock.calls.some((c) => String(c[0]).startsWith(WORKER))).toBe(true);
});

test('R6 OAQ 403 on a feed → one re-handshake, then reading', async () => {
  const { deps, handshakes, calls } = apiDeps((p, call) =>
    p === 'cpcb' && call === 1 ? status(403) : feed(p),
  );
  const { result: hook } = await render(deps);
  await waitFor(() => expect(hook.current.kind).toBe('reading'));
  expect(hook.current).toMatchObject({ failedProviders: [] });
  expect(handshakes()).toBe(2);
  expect(calls.get('cpcb')).toBe(2);
});

test('R6 one of five feeds answers 500 → reading from the other four, failedProviders [airview]', async () => {
  const { deps } = apiDeps((p) => (p === 'airview' ? status(500) : feed(p)));
  const { result: hook } = await render(deps);
  await waitFor(() => expect(hook.current.kind).toBe('reading'));
  expect(hook.current).toMatchObject({ failedProviders: ['airview'], offline: false });
});

test('R6 all feeds failing with no cache → error errors.noData', async () => {
  const { deps } = apiDeps(() => status(500));
  const { result: hook } = await render(deps);
  await waitFor(() => expect(hook.current.kind).toBe('error'));
  expect(hook.current).toEqual({ kind: 'error', message: 'errors.noData' });
});

test('R6 all feeds failing after a 20-hour-old cached result → offline reading, stale', async () => {
  const fetchedAt = API_NOW - 20 * 60 * MIN;
  const old = { ...near, last_seen: seen(10, fetchedAt) };
  const { deps } = apiDeps(() => 'network');
  const { result: hook } = await render(deps, {
    data: result([old], fetchedAt),
    updatedAt: fetchedAt,
  });
  await waitFor(() => expect(hook.current).toMatchObject({ offline: true }));
  expect(hook.current).toMatchObject({ kind: 'reading', station: old, stale: true, fetchedAt });
});

test('selecting a place switches the state; removing it falls back to the current location', async () => {
  const { deps } = apiDeps((p) => feed(p));
  const { result: hook } = await render(deps);
  await waitFor(() => expect(hook.current.kind).toBe('reading'));
  expect(hook.current).toMatchObject({ place: null });
  const far = feedStations('oaq')[0]!;
  let key = '';
  await act(async () => {
    key = usePlaces.getState().add({
      kind: 'station',
      name: far.name,
      provider: far.provider,
      stationId: far.id,
      lat: far.lat!,
      lon: far.lon!,
      alerts: false,
    }).key;
    usePlaces.getState().select(key);
  });
  expect(hook.current).toMatchObject({ kind: 'reading', station: { id: far.id } });
  await act(async () => usePlaces.getState().remove(key));
  expect(hook.current).toMatchObject({ kind: 'reading', place: null, station: { id: 'near' } });
});
