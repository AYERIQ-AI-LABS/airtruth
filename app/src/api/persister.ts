import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { Persister } from '@tanstack/react-query-persist-client';

import type { KeyValueStore } from './deps';

/** Persisted queries older than this are dropped on restore; every query's gcTime matches it. */
export const PERSIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/**
 * Bump whenever a persisted shape (StationsResult, Last24h, ProviderInfo[])
 * changes, so an old cache is discarded rather than fed back as `previous`.
 */
export const PERSIST_BUSTER = 'api-1';

/** The MMKV key the TanStack cache is saved under. */
export const QUERY_CACHE_KEY = 'queryCache';

/** The TanStack cache, saved under QUERY_CACHE_KEY at most once a second. */
export function createQueryPersister(store: KeyValueStore): Persister {
  return createAsyncStoragePersister({
    storage: {
      getItem: (key) => store.getString(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => {
        store.remove(key);
      },
    },
    key: QUERY_CACHE_KEY,
    throttleTime: 1000,
  });
}
