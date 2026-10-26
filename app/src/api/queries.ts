import type { ProviderId } from '@airtruth/aqi';
import { skipToken, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { useRemoteConfig } from '../config/useRemoteConfig';
import { fetchJson } from './client';
import { useApiDeps } from './context';
import { PERSIST_MAX_AGE_MS } from './persister';
import { BUNDLED_PROVIDERS, mergeProviders, type ProviderInfo } from './providers';
import { Last24hSchema, ProvidersSchema, type Last24h } from './schemas';
import { fetchAllStations, fetchProxyStations, type StationsResult } from './stations';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * How long the station feeds and a station's last 24 hours stay fresh: OAQ adds a
 * reading every 15 minutes, so a refetch sooner mostly returns the same data (#66).
 * Pull to refresh calls `refetch()`, which ignores it.
 */
export const FEED_STALE_MS = 15 * MINUTE_MS;

/**
 * Every station of the five networks; refetched at most every 15 minutes in the
 * foreground. Remote config `dataPath: 'proxy'` reads them from the worker
 * instead, with no fallback to direct (Task 11b D15); a build without a worker
 * URL cannot proxy and stays direct. The key does not include the path, so the
 * persisted stations survive a switch, and the config provider invalidates it.
 */
export function useAllStations(): UseQueryResult<StationsResult> {
  const deps = useApiDeps();
  const client = useQueryClient();
  const proxy = useRemoteConfig().dataPath === 'proxy' && deps.workerUrl !== null;
  return useQuery({
    queryKey: ['stations'],
    queryFn: () => {
      const previous = client.getQueryData<StationsResult>(['stations']);
      return proxy ? fetchProxyStations(deps, previous) : fetchAllStations(deps, previous);
    },
    staleTime: FEED_STALE_MS,
    gcTime: DAY_MS,
  });
}

/**
 * One station's last 96 readings. They can be weeks old: pass the computed
 * points (`pointsFromRows`) to `trendDay` or `trendArrow`, which keep only the
 * recent ones. With no station (`null`) it stays idle and fetches nothing, so a
 * screen can call it unconditionally (Task 17, D7). Persisted with the rest of
 * the cache, so Trend has something to show offline (#66). Still direct on the
 * proxy data path until the worker has a route for it (#74, Task 11b D15).
 */
export function useLast24h(
  provider: ProviderId | null,
  id: string | null,
): UseQueryResult<Last24h> {
  const deps = useApiDeps();
  return useQuery({
    queryKey: ['last24h', provider, id],
    // skipToken, not `enabled`: a refetch() of a disabled query still runs its queryFn.
    queryFn:
      provider !== null && id !== null
        ? () =>
            fetchJson(
              deps,
              `provider=${provider}/live/sensors/${encodeURIComponent(id)}/last24h.json`,
              Last24hSchema,
            )
        : skipToken,
    staleTime: FEED_STALE_MS,
    gcTime: PERSIST_MAX_AGE_MS,
  });
}

/** Attribution for the five networks: the live file merged over the bundled list, never empty. */
export function useProviders(): {
  providers: ProviderInfo[];
  query: UseQueryResult<ProviderInfo[]>;
} {
  const deps = useApiDeps();
  const query = useQuery({
    queryKey: ['providers'],
    queryFn: async () =>
      mergeProviders((await fetchJson(deps, 'meta/providers.json', ProvidersSchema)).providers),
    staleTime: DAY_MS,
  });
  return { providers: query.data ?? [...BUNDLED_PROVIDERS], query };
}
