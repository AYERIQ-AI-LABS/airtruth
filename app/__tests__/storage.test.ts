import { createMMKV } from 'react-native-mmkv';

import { zustandStorage } from '../src/store/storage';

test('zustandStorage round-trips JSON through the store and removes', async () => {
  const kv = createMMKV({ id: 'storage-test' });
  const s = zustandStorage<{ n: number }>(kv);

  await s.setItem('k', { state: { n: 1 }, version: 1 });
  expect(JSON.parse(kv.getString('k')!)).toEqual({ state: { n: 1 }, version: 1 });
  expect(await s.getItem('k')).toEqual({ state: { n: 1 }, version: 1 });

  await s.removeItem('k');
  expect(kv.getString('k')).toBeUndefined();
  expect(await s.getItem('k')).toBeNull();
});
