import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';

import { RetryBudget } from './client';
import { WORKER_URL } from './config';
import { ApiDepsContext } from './context';
import type { ApiDeps } from './deps';
import { createMemoryStore } from './memoryStore';
import { createQueryClient, watchAppFocus } from './queryClient';

/**
 * The query client and the API's outside world, built once per app. The root
 * layout re-renders on every theme change; rebuilding these then would drop
 * the session, reset the retry budget and break the single-flight.
 *
 * Until Task 12's MMKV store lands, the store is in memory and the query
 * cache is not persisted (Task 11 plan, D2): the PR that merges second swaps
 * in `storage` and `PersistQueryClientProvider` with `createQueryPersister`.
 */
export function ApiProviders({ children }: { children: ReactNode }) {
  const [{ client, deps }] = useState(() => {
    const api: ApiDeps = {
      fetch: (input, init) => fetch(input, init),
      store: createMemoryStore(),
      now: Date.now,
      random: Math.random,
      budget: new RetryBudget(),
      workerUrl: WORKER_URL,
    };
    return { client: createQueryClient(), deps: api };
  });
  useEffect(() => watchAppFocus(), []);
  return (
    <QueryClientProvider client={client}>
      <ApiDepsContext.Provider value={deps}>{children}</ApiDepsContext.Provider>
    </QueryClientProvider>
  );
}
