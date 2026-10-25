import type { KeyValueStore } from './deps';

/** A Map-backed store: for tests, and for the app until the MMKV store lands (Task 12). */
export function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getString: (key) => map.get(key),
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => map.delete(key),
  };
}
