import type { ProviderId } from '@airtruth/aqi';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { useRemoteConfig } from '../config/useRemoteConfig';
import { fetchJson } from './client';
import { useApiDeps } from './context';
import { BUNDLED_PROVIDERS, mergeProviders, type ProviderInfo } from './providers';
import { Last24hSchema, ProvidersSchema, type Last24h } from './schemas';
import { fetchAllStations, fetchProxyStations, type StationsResult } from './stations';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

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
    staleTime: 15 * MINUTE_MS,
    gcTime: DAY_MS,
  });
}

/**
 * One station's last 96 readings. They can be weeks old: pass the computed
 * points to `trendDay` or `trendArrow`, which keep only the recent ones.
 */
export function useLast24h(provider: ProviderId, id: string): UseQueryResult<Last24h> {
  const deps = useApiDeps();
  return useQuery({
    queryKey: ['last24h', provider, id],
    queryFn: () =>
      fetchJson(
        deps,
        `provider=${provider}/live/sensors/${encodeURIComponent(id)}/last24h.json`,
        Last24hSchema,
      ),
    staleTime: 15 * MINUTE_MS,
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
