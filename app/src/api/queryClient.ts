import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';

import { PERSIST_MAX_AGE_MS } from './persister';

/**
 * TanStack's own retries are off: `fetchJson` already retries within the
 * shared budget (R1), and both together would make 12 attempts per feed.
 *
 * `offlineFirst`: with NetInfo wired (`watchNetwork`), the default `online` mode
 * would pause a fetch while offline instead of failing it, so pull to refresh
 * would not settle, a first launch offline would stay loading, and Now would never
 * say "Could not refresh" (Task 16, D20, P6). This mode runs the fetch once and
 * lets it fail as before. A failed fetch marks its query invalidated, so the
 * default refetchOnReconnect retries it on reconnect even while its data is fresh.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: PERSIST_MAX_AGE_MS,
        networkMode: 'offlineFirst',
      },
      mutations: { retry: false, networkMode: 'offlineFirst' },
    },
  });
}

/** React Native has no window focus: refetch stale queries when the app comes to the foreground. */
export function watchAppFocus(): () => void {
  const subscription = AppState.addEventListener('change', (state) => {
    focusManager.setFocused(state === 'active');
  });
  return () => subscription.remove();
}

/** What NetInfo reports that the app reads: false only when known to be offline. */
export type NetworkListener = (state: { isConnected: boolean | null }) => void;

/**
 * Tells TanStack when the phone is offline, from NetInfo (Task 11 D11, Task 16 D20),
 * so a reconnect refetches. Unknown (`null`) counts as online. Returns a stop that
 * unsubscribes and leaves TanStack online.
 */
export function watchNetwork(
  subscribe: (listener: NetworkListener) => () => void = NetInfo.addEventListener,
): () => void {
  onlineManager.setEventListener((setOnline) =>
    subscribe((state) => setOnline(state.isConnected !== false)),
  );
  return () => {
    // Replacing the listener runs the previous one's cleanup: NetInfo's unsubscribe.
    onlineManager.setEventListener(() => undefined);
    onlineManager.setOnline(true);
  };
}
