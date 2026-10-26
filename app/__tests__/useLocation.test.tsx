import { renderHook, waitFor } from '@testing-library/react-native';
import type { AppStateStatus } from 'react-native';

import { useLocation } from '../src/hooks/useLocation';
import type { Fix } from '../src/platform/location';
import { createLocationStore, type LocationDeps } from '../src/store/location';

function setup(currentFix: () => Promise<Fix>) {
  const platform = {
    getPermission: jest.fn(async () => ({ granted: true, canAskAgain: true })),
    requestPermission: jest.fn(async () => ({ granted: true, canAskAgain: true })),
    servicesEnabled: jest.fn(async () => true),
    lastKnownFix: jest.fn(async () => null),
    currentFix: jest.fn(currentFix),
  };
  const appState = {
    currentState: 'active' as AppStateStatus,
    addEventListener: () => ({ remove: () => undefined }),
  };
  const store = createLocationStore({
    platform,
    appState: appState as unknown as LocationDeps['appState'],
  });
  return { store, platform };
}

test('useLocation starts the shared store once for two consumers', async () => {
  const { store, platform } = setup(async () => ({ lat: 28.6, lon: 77.2, at: Date.now() }));
  const { result } = await renderHook(() => [useLocation(store), useLocation(store)] as const);
  await waitFor(() => expect(result.current[0].status).toBe('granted'));
  expect(platform.getPermission).toHaveBeenCalledTimes(1);
  expect(result.current[1].coords).toEqual({ lat: 28.6, lon: 77.2 });
  store.dispose();
});

test('useLocation re-renders with the coords once the fix arrives', async () => {
  let land!: (f: Fix) => void;
  const { store } = setup(() => new Promise<Fix>((resolve) => (land = resolve)));
  const { result } = await renderHook(() => useLocation(store));
  await waitFor(() => expect(result.current.locating).toBe(true));
  expect(result.current.coords).toBeNull();
  land({ lat: 19.07, lon: 72.88, at: Date.now() });
  await waitFor(() => expect(result.current.coords).toEqual({ lat: 19.07, lon: 72.88 }));
  expect(typeof result.current.request).toBe('function');
  expect(typeof result.current.refresh).toBe('function');
  store.dispose();
});

test('useLocation returns the same object until the location changes', async () => {
  const { store } = setup(async () => ({ lat: 28.6, lon: 77.2, at: Date.now() }));
  const { result, rerender } = await renderHook(() => useLocation(store));
  await waitFor(() => expect(result.current.status).toBe('granted'));
  const first = result.current;
  await rerender({});
  expect(result.current).toBe(first);
  store.dispose();
});
