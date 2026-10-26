import { useMemo } from 'react';

import { EMPTY_RESULTS, search, searchIndex, type SearchResults } from '../search/index';
import { useStationsSnapshot } from './useNearest';

export interface UseSearch extends SearchResults {
  /** `loading` before any data, `error` when the first load failed, else `ready`. */
  status: 'loading' | 'error' | 'ready';
  /** A refresh failed and the results are from cached data (Now's D8; review pass 1, M5). */
  offline: boolean;
  /** When the shown data was fetched, epoch ms; null before any data. */
  fetchedAt: number | null;
  retry(): void;
}

/**
 * Search over the shared stations snapshot (Task 15, D4–D6): the index is built
 * once per data update, and a new query only re-matches strings (#67, D14).
 */
export function useSearch(query: string): UseSearch {
  const { snapshot, query: stations } = useStationsSnapshot();
  const index = useMemo(() => (snapshot ? searchIndex(snapshot) : null), [snapshot]);
  const results = useMemo(() => (index ? search(index, query) : EMPTY_RESULTS), [index, query]);
  const status = snapshot ? 'ready' : stations.status === 'error' ? 'error' : 'loading';
  const { refetch } = stations;
  const offline = snapshot !== null && stations.status === 'error';
  const fetchedAt = snapshot?.fetchedAt ?? null;
  return useMemo(
    () => ({ ...results, status, offline, fetchedAt, retry: () => void refetch() }),
    [results, status, offline, fetchedAt, refetch],
  );
}
