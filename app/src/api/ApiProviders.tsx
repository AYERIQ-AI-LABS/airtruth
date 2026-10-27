import type { Query } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useEffect, useState, type ReactNode } from 'react';

import { storage } from '../store/storage';
import { RetryBudget } from './client';
import { WORKER_URL } from './config';
import { ApiDepsContext } from './context';
import type { ApiDeps } from './deps';
import { createQueryPersister, PERSIST_BUSTER, PERSIST_MAX_AGE_MS } from './persister';
import { createQueryClient, watchAppFocus, watchNetwork } from './queryClient';

/**
 * The query client and the API's outside world, built once per app. The root
 * layout re-renders on every theme change; rebuilding these then would drop
 * the session, reset the retry budget and break the single-flight. The query
 * cache is saved to MMKV and restored on start, so offline shows the last result.
 */
export function ApiProviders({ children }: { children: ReactNode }) {
  const [{ client, deps, persistOptions }] = useState(() => {
    const api: ApiDeps = {
      fetch: (input, init) => fetch(input, init),
      store: storage,
      now: Date.now,
      random: Math.random,
      budget: new RetryBudget(),
      workerUrl: WORKER_URL,
    };
    return {
      client: createQueryClient(),
      deps: api,
      persistOptions: {
        persister: createQueryPersister(storage),
        maxAge: PERSIST_MAX_AGE_MS,
        buster: PERSIST_BUSTER,
        // TanStack saves only "success" queries by default. A refetch that
        // failed offline leaves "error" with the data kept, and that data is
        // what the next offline start must show.
        dehydrateOptions: {
          shouldDehydrateQuery: (query: Query) => query.state.data !== undefined,
        },
      },
    };
  });
  useEffect(() => watchAppFocus(), []);
  // Offline and back: a reconnect refetches what failed or went stale (Task 16, D20).
  useEffect(() => watchNetwork(), []);
  return (
    <PersistQueryClientProvider client={client} persistOptions={persistOptions}>
      <ApiDepsContext.Provider value={deps}>{children}</ApiDepsContext.Provider>
    </PersistQueryClientProvider>
  );
}
