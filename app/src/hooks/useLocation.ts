import { useEffect } from 'react';

import {
  useLocationSnapshot,
  useLocationStore,
  type LocationSnapshot,
  type LocationState,
} from '../store/location';

/**
 * The device location from the shared store, started on first use. It never
 * prompts: call `request()` from a user tap, and `refresh()` on pull to refresh.
 */
export function useLocation(
  store: typeof useLocationStore = useLocationStore,
): LocationSnapshot & Pick<LocationState, 'request' | 'refresh'> {
  useEffect(() => {
    void store.getState().start();
  }, [store]);
  const snapshot = useLocationSnapshot(store);
  const { request, refresh } = store.getState();
  return { ...snapshot, request, refresh };
}
