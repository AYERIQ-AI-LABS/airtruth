import { DEFAULT_REMOTE_CONFIG, type ProviderId, type RemoteConfig } from '@airtruth/aqi';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';

import { HANDSHAKE_URL, OAQ_BASE, PROVIDERS } from '../src/api/config';
import { ApiDepsContext } from '../src/api/context';
import type { ApiDeps } from '../src/api/deps';
import { ApiError } from '../src/api/errors';
import { useAllStations } from '../src/api/queries';
import { createQueryClient } from '../src/api/queryClient';
import { feedPath, fetchProxyStations, type StationsResult } from '../src/api/stations';
import { RemoteConfigContext } from '../src/config/useRemoteConfig';
import {
  calledUrls,
  json,
  makeDeps,
  NOW,
  NOW_SEC,
  signature,
  status,
  WORKER,
  type Answer,
} from '../test/apiFakes';

// Task 11b, Task 5 (D15, D16): `dataPath: 'proxy'` routes useAllStations
// through the worker's /v1/feeds/latest; the direct path is unchanged.

const HOUR = 3_600_000;
const PROXY_URL = `${WORKER}/v1/feeds/latest`;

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

const proxyBody = (providers: readonly ProviderId[] = PROVIDERS) =>
  json({
    generatedAt: '2026-10-25T11:45:00.000Z',
    stations: providers.map((p) => station(p, `${p}-1`)),
  });

const directFeed = (p: ProviderId) =>
  json({ provider: p, generated_at: '2026-10-25T17:05:00+05:30', stations: [station(p, '1')] });

const isOaq = (url: string) => url.startsWith(OAQ_BASE) || url === HANDSHAKE_URL;

/** Answers the proxy route with `proxy`, and OAQ with a working direct path. */
function routedDeps(proxy: () => Answer, overrides: Partial<ApiDeps> = {}) {
  const deps = makeDeps(
    (url) => {
      if (url === PROXY_URL) return proxy();
      if (url === HANDSHAKE_URL) return json({ baseUrl: OAQ_BASE, signature: signature('fresh') });
      const p = PROVIDERS.find((q) => url.startsWith(`${OAQ_BASE}${feedPath(q)}`));
      if (p) return directFeed(p);
      throw new Error(`unexpected fetch ${url}`);
    },
    { random: () => 0, ...overrides },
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

const clients: QueryClient[] = [];
function newClient(): QueryClient {
  const client = createQueryClient();
  clients.push(client);
  return client;
}
afterEach(() => {
  clients.splice(0).forEach((c) => c.clear());
});

function wrapper(client: QueryClient, deps: ApiDeps, config: Partial<RemoteConfig>) {
  const value = { ...DEFAULT_REMOTE_CONFIG, ...config };
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client },
      createElement(
        ApiDepsContext.Provider,
        { value: deps },
        createElement(
          RemoteConfigContext.Provider,
          { value: { config: value, updateRequired: false } },
          children,
        ),
      ),
    );
  };
}

describe('fetchProxyStations (D16)', () => {
  test('reads /v1/feeds/latest from the worker, unsigned, and returns its stations', async () => {
    const deps = routedDeps(() => proxyBody());
    const result = await fetchProxyStations(deps);
    expect(calledUrls(deps.fetch)).toEqual([PROXY_URL]);
    expect(result).toEqual({
      stations: PROVIDERS.map((p) => expect.objectContaining({ provider: p, id: `${p}-1` })),
      failed: [],
      fetchedAt: NOW,
    });
  });

  test('a provider absent from the response is in failed and keeps its previous stations', async () => {
    const deps = routedDeps(() => proxyBody(['cpcb', 'oaq', 'airnet', 'aurassure']));
    const previous: StationsResult = {
      stations: [station('airview', 'old'), station('cpcb', 'gone')] as StationsResult['stations'],
      failed: [],
      fetchedAt: NOW - HOUR,
    };
    const result = await fetchProxyStations(deps, previous);
    expect(result.failed).toEqual(['airview']);
    expect(result.stations.map((s) => s.id)).toEqual([
      'cpcb-1',
      'old',
      'oaq-1',
      'airnet-1',
      'aurassure-1',
    ]);
  });

  test('a response with no station from any provider throws ApiError 0 "invalid feed" (R12)', async () => {
    const deps = routedDeps(() => proxyBody([]));
    await expect(fetchProxyStations(deps)).rejects.toEqual(new ApiError(0, 'invalid feed'));
  });

  test('a bad envelope throws ApiError 0 "invalid feed"', async () => {
    const deps = routedDeps(() => json({ provider: 'cpcb', stations: [] }));
    await expect(fetchProxyStations(deps)).rejects.toEqual(new ApiError(0, 'invalid feed'));
  });

  test('a malformed station is dropped, the rest kept', async () => {
    const deps = routedDeps(() =>
      json({ generatedAt: 'x', stations: [station('cpcb', 'a'), { id: 7 }] }),
    );
    const result = await fetchProxyStations(deps);
    expect(result.stations.map((s) => s.id)).toEqual(['a']);
  });
});

describe('useAllStations and dataPath (D15)', () => {
  // Review Focus 5.
  test("'proxy' calls the worker URL and no OAQ or handshake URL", async () => {
    const client = newClient();
    const deps = routedDeps(() => proxyBody());
    const { result } = await renderHook(() => useAllStations(), {
      wrapper: wrapper(client, deps, { dataPath: 'proxy' }),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.stations).toHaveLength(5);
    expect(calledUrls(deps.fetch)).toEqual([PROXY_URL]);
  });

  test("'proxy' with the worker down: the query errors, no OAQ URL is fetched, cached data stays", async () => {
    const client = newClient();
    const cached: StationsResult = {
      stations: [station('cpcb', 'cached')] as StationsResult['stations'],
      failed: [],
      fetchedAt: NOW - HOUR,
    };
    client.setQueryData(['stations'], cached, { updatedAt: 0 });
    const deps = routedDeps(() => status(503), { budget: { take: () => false } });
    const { result } = await renderHook(() => useAllStations(), {
      wrapper: wrapper(client, deps, { dataPath: 'proxy' }),
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toEqual(cached);
    expect(calledUrls(deps.fetch).filter(isOaq)).toEqual([]);
    expect(calledUrls(deps.fetch)).toContain(PROXY_URL);
  });

  test("'proxy' with workerUrl null uses the five direct feeds", async () => {
    const client = newClient();
    const deps = routedDeps(() => proxyBody(), { workerUrl: null });
    const { result } = await renderHook(() => useAllStations(), {
      wrapper: wrapper(client, deps, { dataPath: 'proxy' }),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const urls = calledUrls(deps.fetch);
    expect(urls).not.toContain(PROXY_URL);
    expect(urls.filter((u) => u.startsWith(OAQ_BASE))).toHaveLength(5);
  });

  test("'direct' (the default) fetches the five feeds and not the worker", async () => {
    const client = newClient();
    const deps = routedDeps(() => proxyBody());
    const { result } = await renderHook(() => useAllStations(), {
      wrapper: wrapper(client, deps, {}),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const urls = calledUrls(deps.fetch);
    expect(urls).not.toContain(PROXY_URL);
    expect(urls.filter((u) => u.startsWith(OAQ_BASE))).toHaveLength(5);
  });

  test('the query key, stale time and gc time are unchanged on the proxy path', async () => {
    const client = newClient();
    const deps = routedDeps(() => proxyBody());
    const { result } = await renderHook(() => useAllStations(), {
      wrapper: wrapper(client, deps, { dataPath: 'proxy' }),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const query = client.getQueryCache().find({ queryKey: ['stations'] });
    expect(query?.observers[0]?.options.staleTime).toBe(15 * 60_000);
    expect(query?.observers[0]?.options.gcTime).toBe(24 * HOUR);
  });
});
