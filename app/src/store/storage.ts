import { createMMKV, type MMKV } from 'react-native-mmkv';
import { createJSONStorage, type PersistStorage } from 'zustand/middleware';

/** The part of MMKV the stores and the API cache use; tests pass a fresh instance. */
export type KeyValueStore = Pick<MMKV, 'getString' | 'set' | 'remove'>;

/** The app's one MMKV instance. Keys: settings, places (Task 12); session, queryCache (Task 11). */
export const storage: MMKV = createMMKV({ id: 'airtruth' });

interface Rehydratable {
  setState(partial: object): void;
  persist: { hasHydrated(): boolean; rehydrate(): Promise<void> | void };
}

/**
 * A blob that is not JSON leaves persist unhydrated for good (Task 12 plan,
 * P5), and code that waits on hasHydrated() would wait forever. Write the
 * current state over it and load that. Storage is synchronous, so this
 * finishes before it returns.
 */
export function finishHydration(store: Rehydratable): void {
  if (store.persist.hasHydrated()) return;
  store.setState({});
  void store.persist.rehydrate();
}

/** Zustand `persist` storage over a key-value store, as JSON. */
export function zustandStorage<S>(kv: KeyValueStore): PersistStorage<S> {
  const json = createJSONStorage<S>(() => ({
    getItem: (key) => kv.getString(key) ?? null,
    setItem: (key, value) => kv.set(key, value),
    removeItem: (key) => {
      kv.remove(key);
    },
  }));
  // createJSONStorage returns undefined only when the getter throws, and ours cannot.
  if (!json) throw new Error('zustandStorage: storage unavailable');
  return json;
}
