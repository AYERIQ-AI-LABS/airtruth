import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { createMMKV } from 'react-native-mmkv';

import { clearCachedData } from '../src/api/cache';
import { QUERY_CACHE_KEY } from '../src/api/persister';
import { SESSION_KEY } from '../src/api/session';

// Task 18, D12: "Clear cached data" drops the readings and the OAQ session, and
// keeps everything the user set.
test('clears the queries and the stored cache and session, keeps settings and places', async () => {
  const kv = createMMKV({ id: 'cache-test' });
  kv.set(QUERY_CACHE_KEY, '{"clientState":{}}');
  kv.set(SESSION_KEY, '{"signature":"s"}');
  kv.set('settings', '{"state":{}}');
  kv.set('places', '{"state":{}}');

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['inactive'], 1);
  let fetches = 0;
  const active = new QueryObserver(client, {
    queryKey: ['active'],
    queryFn: async () => ++fetches,
    staleTime: Infinity,
  });
  const unsubscribe = active.subscribe(() => undefined);
  await client.refetchQueries({ queryKey: ['active'] });
  const before = fetches;

  await clearCachedData(client, kv);

  expect(client.getQueryData(['inactive'])).toBeUndefined();
  // The open screens reload what they show.
  expect(fetches).toBeGreaterThan(before);
  expect(client.getQueryData(['active'])).toBe(fetches);
  expect(kv.getString(QUERY_CACHE_KEY)).toBeUndefined();
  expect(kv.getString(SESSION_KEY)).toBeUndefined();
  expect(kv.getString('settings')).toBe('{"state":{}}');
  expect(kv.getString('places')).toBe('{"state":{}}');
  unsubscribe();
  client.clear();
});
