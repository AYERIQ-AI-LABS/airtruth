// What the API functions need from the outside world, passed in so tests run
// without a network, a device or a real clock (CLAUDE.md).
import type { KeyValueStore } from '../store/storage';
import type { RetryBudget } from './client';

export type { KeyValueStore };

export interface ApiDeps {
  fetch: typeof fetch;
  store: KeyValueStore;
  /** Epoch milliseconds. */
  now: () => number;
  /** In [0, 1), for backoff jitter. */
  random: () => number;
  /** Shared by every call, so a partial outage cannot become a retry storm (R1). */
  budget: Pick<RetryBudget, 'take'>;
  /** The worker's origin without a trailing slash; null until one is deployed. */
  workerUrl: string | null;
}
