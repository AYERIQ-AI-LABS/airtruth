import type { ProviderId } from '@airtruth/aqi';
import {
  dehydrate,
  focusManager,
  QueryClientProvider,
  useIsRestoring,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react-native';
import { createElement, useEffect, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { ApiProviders } from '../src/api/ApiProviders';
import { HANDSHAKE_URL, OAQ_BASE, PROVIDERS } from '../src/api/config';
import { ApiDepsContext, useApiDeps } from '../src/api/context';
import type { ApiDeps } from '../src/api/deps';
import { ApiError } from '../src/api/errors';
import { createQueryPersister, PERSIST_BUSTER, PERSIST_MAX_AGE_MS } from '../src/api/persister';
import { BUNDLED_PROVIDERS, mergeProviders } from '../src/api/providers';
import { FEED_STALE_MS, useAllStations, useLast24h, useProviders } from '../src/api/queries';
import { createQueryClient, watchAppFocus } from '../src/api/queryClient';
import { Last24hSchema } from '../src/api/schemas';
import { feedPath, fetchAllStations, type StationsResult } from '../src/api/stations';
import { storage } from '../src/store/storage';
import { createMMKV } from 'react-native-mmkv';
import { json, makeDeps, NOW, NOW_SEC, signature, status, type Answer } from '../test/apiFakes';
import fixture from './fixtures/last24h-cpcb-103.json';

const MIN = 60_000;
const HOUR = 60 * MIN;

function station(provider: ProviderId, id: string) {
  return {
    id,
    name: `${provider} ${id}`,
    city: 'Delhi',
    lat: 28.6,
    lon: 77.2,
    provider,
    type: 'reference',
    last_seen: '2026-10-25T17:00:00+05:30',
    pm25: 50,
  };
}

const feed = (p: ProviderId, ids: string[] = ['1']) =>
  json({
    provider: p,
    generated_at: '2026-10-25T17:05:00+05:30',
    stations: ids.map((id) => station(p, id)),
  });

const providerOf = (url: string): ProviderId | null =>
  PROVIDERS.find((p) => url.startsWith(`${OAQ_BASE}${feedPath(p)}`)) ?? null;

/** Deps with a fresh stored session "stored", no worker, and zero-delay backoff. */
function feedDeps(
  answer: (p: ProviderId, url: string) => Answer,
  overrides: Partial<ApiDeps> = {},
) {
  const deps = makeDeps(
    (url) => {
      if (url === HANDSHAKE_URL) return json({ baseUrl: OAQ_BASE, signature: signature('fresh') });
      const p = providerOf(url);
      if (p == null) throw new Error(`unexpected fetch ${url}`);
      return answer(p, url);
    },
    { workerUrl: null, random: () => 0, ...overrides },
  );
  deps.store.set(
    'session',
    JSON.stringify({
      baseUrl: OAQ_BASE,
      signature: signature('stored'),
      expiresAt: NOW_SEC + 86_400,
    }),
  );
  return deps;
}

function wrapper(client: QueryClient, deps: ApiDeps) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client },
      createElement(ApiDepsContext.Provider, { value: deps }, children),
    );
  };
}

/** Deps whose fetch answers the live last24h fixture, with a fresh stored session. */
function sessionDeps() {
  const deps = makeDeps(() => json(fixture), { workerUrl: null });
  deps.store.set(
    'session',
    JSON.stringify({
      baseUrl: OAQ_BASE,
      signature: signature('stored'),
      expiresAt: NOW_SEC + 86_400,
    }),
  );
  return deps;
}

// Every client is cleared after its test: a query left in the cache holds a
// 24-hour gc timer, and Jest would not exit.
const clients: QueryClient[] = [];
function newClient(): QueryClient {
  const client = createQueryClient();
  clients.push(client);
  return client;
}

afterEach(() => {
  clients.splice(0).forEach((c) => c.clear());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Last24hSchema', () => {
  test('accepts the live fixture and keeps meta.columns[0] === "timestamp_ist"', () => {
    const parsed = Last24hSchema.parse(fixture);
    expect(parsed.meta.columns[0]).toBe('timestamp_ist');
    expect(parsed.meta.id).toBe('103');
    expect(parsed.data).toHaveLength(3);
    expect(typeof parsed.data[0]![0]).toBe('string');
  });

  test('rejects a file whose first column is not timestamp_ist', () => {
    const bad = { ...fixture, meta: { ...fixture.meta, columns: ['pm25', 'timestamp_ist'] } };
    expect(Last24hSchema.safeParse(bad).success).toBe(false);
  });

  test('rejects a row whose first cell is not a string', () => {
    const bad = { ...fixture, data: [[1, 2, 3]] };
    expect(Last24hSchema.safeParse(bad).success).toBe(false);
  });
});

describe('fetchAllStations', () => {
  test('fetches the five feed paths in PROVIDERS order and merges stations', async () => {
    const deps = feedDeps((p) => feed(p, [`${p}-1`, `${p}-2`]));
    const result = await fetchAllStations(deps);
    expect(deps.fetch.mock.calls.map((c) => providerOf(String(c[0])))).toEqual([...PROVIDERS]);
    expect(result.stations).toHaveLength(10);
    expect(result.failed).toEqual([]);
    expect(result.fetchedAt).toBe(NOW);
  });

  test('airview 503×3 → its previous stations kept, failed = ["airview"]', async () => {
    const previous: StationsResult = {
      stations: [station('airview', 'old'), station('cpcb', 'old')] as StationsResult['stations'],
      failed: [],
      fetchedAt: NOW - HOUR,
    };
    const deps = feedDeps((p) => (p === 'airview' ? status(503) : feed(p)));
    const result = await fetchAllStations(deps, previous);
    expect(result.failed).toEqual(['airview']);
    const ids = result.stations.map((s) => `${s.provider}:${s.id}`);
    expect(ids).toContain('airview:old');
    expect(ids).toContain('cpcb:1');
    expect(ids).not.toContain('cpcb:old');
  });

  test('a failed provider with no previous result contributes nothing', async () => {
    const deps = feedDeps((p) => (p === 'oaq' ? status(404) : feed(p)));
    const result = await fetchAllStations(deps);
    expect(result.failed).toEqual(['oaq']);
    expect(result.stations.some((s) => s.provider === 'oaq')).toBe(false);
  });

  test('a feed naming another provider is a failure for that provider', async () => {
    const deps = feedDeps((p) => (p === 'airnet' ? feed('cpcb') : feed(p)));
    const result = await fetchAllStations(deps);
    expect(result.failed).toEqual(['airnet']);
  });

  test('all five fail → throws the cpcb ApiError', async () => {
    const deps = feedDeps((p) => (p === 'cpcb' ? status(404) : status(400)));
    const error = await fetchAllStations(deps).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404 });
  });

  test('five 403s at once → one handshake', async () => {
    const deps = feedDeps((p, url) => (url.includes('Signature=stored') ? status(403) : feed(p)));
    const result = await fetchAllStations(deps);
    expect(result.failed).toEqual([]);
    const handshakes = deps.fetch.mock.calls.filter((c) => String(c[0]) === HANDSHAKE_URL);
    expect(handshakes).toHaveLength(1);
  });
});

describe('providers', () => {
  const live = [
    {
      id: 'cpcb',
      name: 'CPCB',
      attribution: 'State & Central Pollution Control Board, Government of India',
    },
    { id: 'airnet', name: 'Airnet', attribution: 'Live Airnet wording' },
    { id: 'aurassure', name: 'Aurassure', attribution: "Aurassure's University Clean Air Network" },
    { id: 'someone-new', name: 'New', attribution: 'Unknown network' },
  ];

  test('mergeProviders: live three + bundled two, in PROVIDERS order; live wins per id; unknown id dropped', () => {
    const merged = mergeProviders(live);
    expect(merged.map((p) => p.id)).toEqual([...PROVIDERS]);
    expect(merged.find((p) => p.id === 'airnet')?.attribution).toBe('Live Airnet wording');
    expect(merged.find((p) => p.id === 'airview')).toEqual(
      BUNDLED_PROVIDERS.find((p) => p.id === 'airview'),
    );
  });

  test('BUNDLED_PROVIDERS has all five providers with non-empty attribution', () => {
    expect(BUNDLED_PROVIDERS.map((p) => p.id)).toEqual([...PROVIDERS]);
    for (const p of BUNDLED_PROVIDERS) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.attribution.length).toBeGreaterThan(0);
    }
  });
});

describe('query client', () => {
  test('queries and mutations have retry false; queries gcTime is 24 h', () => {
    const client = newClient();
    expect(client.getDefaultOptions().queries?.retry).toBe(false);
    expect(client.getDefaultOptions().mutations?.retry).toBe(false);
    expect(client.getDefaultOptions().queries?.gcTime).toBe(24 * HOUR);
    expect(PERSIST_MAX_AGE_MS).toBe(24 * HOUR);
  });

  test('watchAppFocus: "background" → not focused, "active" → focused; returns an unsubscribe', () => {
    let handler: ((s: AppStateStatus) => void) | undefined;
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, h) => {
      handler = h as (s: AppStateStatus) => void;
      return { remove };
    });
    const stop = watchAppFocus();
    handler!('background');
    expect(focusManager.isFocused()).toBe(false);
    handler!('active');
    expect(focusManager.isFocused()).toBe(true);
    stop();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  test('createQueryPersister round-trips through the store under "queryCache"', async () => {
    jest.useFakeTimers();
    const store = createMMKV();
    const persister = createQueryPersister(store);
    const client = {
      timestamp: NOW,
      buster: PERSIST_BUSTER,
      clientState: { queries: [], mutations: [] },
    };
    await persister.persistClient(client);
    await jest.advanceTimersByTimeAsync(1000);
    expect(store.getString('queryCache')).toBeDefined();
    await expect(persister.restoreClient()).resolves.toEqual(client);
    await persister.removeClient();
    expect(store.getString('queryCache')).toBeUndefined();
    expect(PERSIST_BUSTER.length).toBeGreaterThan(0);
  });
});

describe('hooks', () => {
  test('useApiDeps outside a provider throws', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(renderHook(() => useApiDeps())).rejects.toThrow();
  });

  test('useAllStations: query key ["stations"], staleTime 15 min, gcTime 24 h', async () => {
    const client = newClient();
    const deps = feedDeps((p) => feed(p));
    const { result } = await renderHook(() => useAllStations(), { wrapper: wrapper(client, deps) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.stations).toHaveLength(5);
    const query = client.getQueryCache().find({ queryKey: ['stations'] });
    expect(query?.observers[0]?.options.staleTime).toBe(15 * MIN);
    expect(query?.observers[0]?.options.gcTime).toBe(24 * HOUR);
  });

  test('useAllStations passes the previous result, so a failed provider keeps its stations', async () => {
    const client = newClient();
    client.setQueryData<StationsResult>(
      ['stations'],
      {
        stations: [station('airview', 'old')] as StationsResult['stations'],
        failed: [],
        fetchedAt: NOW - HOUR,
      },
      // Older than staleTime, so mounting refetches.
      { updatedAt: 0 },
    );
    const deps = feedDeps((p) => (p === 'airview' ? status(404) : feed(p)));
    const { result } = await renderHook(() => useAllStations(), { wrapper: wrapper(client, deps) });
    await waitFor(() => expect(result.current.data?.fetchedAt).toBe(NOW));
    expect(result.current.data?.stations.map((s) => s.id)).toContain('old');
  });

  test('useLast24h fetches the encoded sensor path and parses it with Last24hSchema', async () => {
    const client = newClient();
    const deps = makeDeps(() => json(fixture), { workerUrl: null });
    deps.store.set(
      'session',
      JSON.stringify({
        baseUrl: OAQ_BASE,
        signature: signature('stored'),
        expiresAt: NOW_SEC + 86_400,
      }),
    );
    const { result } = await renderHook(() => useLast24h('cpcb', 'a/b'), {
      wrapper: wrapper(client, deps),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(String(deps.fetch.mock.calls[0]![0])).toBe(
      `${OAQ_BASE}provider=cpcb/live/sensors/a%2Fb/last24h.json?${signature('stored')}`,
    );
    expect(result.current.data?.meta.columns[0]).toBe('timestamp_ist');
    expect(client.getQueryCache().find({ queryKey: ['last24h', 'cpcb', 'a/b'] })).toBeDefined();
  });

  test('useAllStations and useLast24h share one 15-minute stale time (#66)', async () => {
    expect(FEED_STALE_MS).toBe(15 * MIN);
    const client = newClient();
    const stations = feedDeps((p) => feed(p));
    const a = await renderHook(() => useAllStations(), { wrapper: wrapper(client, stations) });
    await waitFor(() => expect(a.result.current.isSuccess).toBe(true));
    const b = await renderHook(() => useLast24h('cpcb', '103'), {
      wrapper: wrapper(client, sessionDeps()),
    });
    await waitFor(() => expect(b.result.current.isSuccess).toBe(true));
    const options = (key: unknown[]) =>
      client.getQueryCache().find({ queryKey: key })?.observers[0]?.options;
    expect(options(['stations'])?.staleTime).toBe(FEED_STALE_MS);
    expect(options(['last24h', 'cpcb', '103'])?.staleTime).toBe(FEED_STALE_MS);
    expect(options(['last24h', 'cpcb', '103'])?.gcTime).toBe(PERSIST_MAX_AGE_MS);
  });

  test('useLast24h without a station makes no request (Task 17, D7)', async () => {
    const client = newClient();
    const deps = sessionDeps();
    const { result } = await renderHook(() => useLast24h(null, null), {
      wrapper: wrapper(client, deps),
    });
    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.data).toBeUndefined();
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  test('refetch() of useLast24h(null, null) still fetches nothing (skipToken, not enabled; review 7a)', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const client = newClient();
    const deps = sessionDeps();
    const { result } = await renderHook(() => useLast24h(null, null), {
      wrapper: wrapper(client, deps),
    });
    await act(async () => {
      await result.current.refetch();
    });
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  test('a second visit within 15 minutes does not download again (#66)', async () => {
    const client = newClient();
    const deps = sessionDeps();
    const first = await renderHook(() => useLast24h('cpcb', '103'), {
      wrapper: wrapper(client, deps),
    });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    await first.unmount();
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start + 15 * MIN - 1000);
    const second = await renderHook(() => useLast24h('cpcb', '103'), {
      wrapper: wrapper(client, deps),
    });
    expect(second.result.current.data?.meta.id).toBe('103');
    expect(second.result.current.isFetching).toBe(false);
    expect(deps.fetch).toHaveBeenCalledTimes(1);
  });

  test('a visit after 15 minutes refetches on mount (#66)', async () => {
    const client = newClient();
    const deps = sessionDeps();
    const first = await renderHook(() => useLast24h('cpcb', '103'), {
      wrapper: wrapper(client, deps),
    });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    await first.unmount();
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start + 15 * MIN + 1000);
    await renderHook(() => useLast24h('cpcb', '103'), { wrapper: wrapper(client, deps) });
    await waitFor(() => expect(deps.fetch).toHaveBeenCalledTimes(2));
  });

  test('refetch() always downloads, even inside 15 minutes (pull to refresh, #66)', async () => {
    const client = newClient();
    const deps = sessionDeps();
    const { result } = await renderHook(() => useLast24h('cpcb', '103'), {
      wrapper: wrapper(client, deps),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await act(async () => {
      await result.current.refetch();
    });
    expect(deps.fetch).toHaveBeenCalledTimes(2);
  });

  test('useProviders returns BUNDLED_PROVIDERS before and when the fetch fails', async () => {
    const client = newClient();
    const deps = makeDeps(() => status(404), { workerUrl: null });
    deps.store.set(
      'session',
      JSON.stringify({
        baseUrl: OAQ_BASE,
        signature: signature('stored'),
        expiresAt: NOW_SEC + 86_400,
      }),
    );
    // TanStack re-renders only for properties read during render, as a screen
    // showing the error state would read `status`.
    const { result } = await renderHook(
      () => {
        const r = useProviders();
        void r.query.status;
        return r;
      },
      { wrapper: wrapper(client, deps) },
    );
    expect(result.current.providers).toEqual(BUNDLED_PROVIDERS);
    await waitFor(() => expect(result.current.query.status).toBe('error'));
    expect(result.current.providers).toEqual(BUNDLED_PROVIDERS);
    const query = client.getQueryCache().find({ queryKey: ['providers'] });
    expect(query?.observers[0]?.options.staleTime).toBe(24 * HOUR);
  });

  test('useProviders merges the live file', async () => {
    const client = newClient();
    const deps = makeDeps(
      () => json({ providers: [{ id: 'cpcb', name: 'CPCB', attribution: 'Live CPCB' }] }),
      { workerUrl: null },
    );
    deps.store.set(
      'session',
      JSON.stringify({
        baseUrl: OAQ_BASE,
        signature: signature('stored'),
        expiresAt: NOW_SEC + 86_400,
      }),
    );
    const { result } = await renderHook(() => useProviders(), { wrapper: wrapper(client, deps) });
    await waitFor(() => expect(result.current.query.isSuccess).toBe(true));
    expect(String(deps.fetch.mock.calls[0]![0])).toContain(`${OAQ_BASE}meta/providers.json?`);
    expect(result.current.providers[0]).toEqual({
      id: 'cpcb',
      name: 'CPCB',
      attribution: 'Live CPCB',
    });
    expect(result.current.providers).toHaveLength(5);
  });
});

describe('ApiProviders', () => {
  test('re-rendering keeps the same ApiDeps (store, budget) and QueryClient', async () => {
    const seen: ApiDeps[] = [];
    function Probe() {
      seen.push(useApiDeps());
      return null;
    }
    const view = await render(createElement(ApiProviders, null, createElement(Probe)));
    await view.rerender(createElement(ApiProviders, null, createElement(Probe)));
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen[1]!.store).toBe(seen[0]!.store);
    expect(seen[1]!.budget).toBe(seen[0]!.budget);
  });
});

describe('ApiProviders with the app storage', () => {
  // The providers own their client; tests that touch it clear it, or its
  // 24-hour gc timers keep Jest alive.
  afterEach(() => {
    storage.remove('queryCache');
    storage.remove('session');
  });

  test('the API store is the app MMKV storage', async () => {
    const seen: ApiDeps[] = [];
    function Probe() {
      seen.push(useApiDeps());
      return null;
    }
    await render(createElement(ApiProviders, null, createElement(Probe)));
    expect(seen[0]!.store).toBe(storage);
  });

  test('the query cache is saved to storage under "queryCache"', async () => {
    function Probe() {
      const client = useQueryClient();
      clients.push(client);
      // As in the app: data arrives from a fetch, after the saved cache is
      // restored and the provider has subscribed (its effect runs after ours).
      const restoring = useIsRestoring();
      useEffect(() => {
        if (restoring) return;
        const timer = setTimeout(() => client.setQueryData(['providers'], BUNDLED_PROVIDERS), 0);
        return () => clearTimeout(timer);
      }, [client, restoring]);
      return null;
    }
    const view = await render(createElement(ApiProviders, null, createElement(Probe)));
    await waitFor(() => expect(storage.getString('queryCache')).toContain('Aurassure'), {
      timeout: 3000,
    });
    await view.unmount();
  });

  test('the last 24 hours of a station are saved with the cache (#66)', async () => {
    function Probe() {
      const client = useQueryClient();
      clients.push(client);
      const restoring = useIsRestoring();
      useEffect(() => {
        if (restoring) return;
        const timer = setTimeout(() => client.setQueryData(['last24h', 'cpcb', '103'], fixture), 0);
        return () => clearTimeout(timer);
      }, [client, restoring]);
      return null;
    }
    const view = await render(createElement(ApiProviders, null, createElement(Probe)));
    await waitFor(() => expect(storage.getString('queryCache')).toContain('"last24h"'), {
      timeout: 3000,
    });
    await view.unmount();
  });

  test('a query whose refetch failed keeps its data in the saved cache', async () => {
    // Found on the device: offline with a stale cache, the refetch fails, the
    // query turns "error" with its data kept, and TanStack's default saves
    // only "success" queries. The next offline start then had no data at all.
    let failed = false;
    function Probe() {
      const client = useQueryClient();
      clients.push(client);
      const restoring = useIsRestoring();
      useEffect(() => {
        if (restoring) return;
        client.setQueryData(['providers'], BUNDLED_PROVIDERS);
        void client
          .prefetchQuery({
            queryKey: ['providers'],
            queryFn: () => Promise.reject(new Error('offline')),
            staleTime: 0,
          })
          .then(() => {
            failed = true;
          });
      }, [client, restoring]);
      return null;
    }
    const view = await render(createElement(ApiProviders, null, createElement(Probe)));
    await waitFor(() => expect(failed).toBe(true));
    await waitFor(
      () => {
        const saved = JSON.parse(storage.getString('queryCache') ?? '{}') as {
          clientState?: {
            queries: { queryKey: unknown[]; state: { status: string; data?: unknown } }[];
          };
        };
        const providers = saved.clientState?.queries.find((q) => q.queryKey[0] === 'providers');
        expect(providers?.state.status).toBe('error');
        expect(JSON.stringify(providers?.state.data)).toContain('Aurassure');
      },
      { timeout: 3000 },
    );
    await view.unmount();
  });

  test('a saved cache is restored on start, so the last result shows offline', async () => {
    const saved = createQueryClient();
    saved.setQueryData(['providers'], [{ id: 'cpcb', name: 'CPCB', attribution: 'From last run' }]);
    const persister = createQueryPersister(storage);
    await persister.persistClient({
      timestamp: Date.now(),
      buster: PERSIST_BUSTER,
      clientState: dehydrate(saved),
    });
    saved.clear();
    await waitFor(() => expect(storage.getString('queryCache')).toContain('From last run'), {
      timeout: 3000,
    });
    let restored: unknown;
    function Probe() {
      const client = useQueryClient();
      clients.push(client);
      // Re-renders when the restore finishes.
      const restoring = useIsRestoring();
      restored = restoring ? undefined : client.getQueryData(['providers']);
      return null;
    }
    const view = await render(createElement(ApiProviders, null, createElement(Probe)));
    await waitFor(() => expect(JSON.stringify(restored)).toContain('From last run'));
    await view.unmount();
  });
});
