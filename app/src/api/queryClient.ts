import { focusManager, QueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';

import { PERSIST_MAX_AGE_MS } from './persister';

/**
 * TanStack's own retries are off: `fetchJson` already retries within the
 * shared budget (R1), and both together would make 12 attempts per feed.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: PERSIST_MAX_AGE_MS },
      mutations: { retry: false },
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
