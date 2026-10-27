import type { QueryClient } from '@tanstack/react-query';

import type { KeyValueStore } from './deps';
import { QUERY_CACHE_KEY } from './persister';
import { SESSION_KEY } from './session';

/**
 * "Clear cached data" (spec §7.8, Task 18 D12): the readings, the stations and
 * the OAQ session go; places, settings, the install id and the signed remote
 * config stay. The open screens fetch again at once.
 */
export async function clearCachedData(client: QueryClient, kv: KeyValueStore): Promise<void> {
  kv.remove(QUERY_CACHE_KEY);
  kv.remove(SESSION_KEY);
  client.removeQueries({ type: 'inactive' });
  await client.resetQueries({ type: 'active' });
}
