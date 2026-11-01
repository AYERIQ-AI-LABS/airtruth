import { act, renderHook } from '@testing-library/react-native';
import { createMMKV } from 'react-native-mmkv';

import { useAlertSync, type AlertSyncDeps } from '../src/alerts/useAlertSync';
import { createAlertsStore } from '../src/store/alerts';
import { createPlacesStore } from '../src/store/places';
import { createSettingsStore } from '../src/store/settings';

// Task 19, Task 5 (plan R1, R8, R9, D16): when the root layout syncs, and what a
// tapped push opens.
function setup() {
  const kv = createMMKV({ id: `use-alert-sync-${Math.random()}` });
  const settings = createSettingsStore(kv);
  const places = createPlacesStore(kv);
  const alerts = createAlertsStore(kv);
  let tap: (data: Record<string, unknown>) => void = () => undefined;
  let tokenChange: () => void = () => undefined;
  let appState: (s: string) => void = () => undefined;
  const deps: AlertSyncDeps = {
    enabled: true,
    settings,
    places,
    alerts,
    sync: jest.fn(async () => 'registered'),
    showBanners: jest.fn(),
    navigateToNow: jest.fn(),
    debounceMs: 2000,
    notifications: {
      onTap: (cb) => {
        tap = cb;
        return () => undefined;
      },
      onTokenChange: (cb) => {
        tokenChange = cb;
        return () => undefined;
      },
    },
    appState: {
      addEventListener: (_type, cb) => {
        appState = cb;
        return { remove: () => undefined };
      },
    },
  };
  return {
    deps,
    settings,
    places,
    alerts,
    tap: (data: Record<string, unknown>) => tap(data),
    tokenChange: () => tokenChange(),
    appState: (s: string) => appState(s),
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('syncs once on mount and shows foreground banners', async () => {
  const t = setup();
  await renderHook(() => useAlertSync(t.deps));
  expect(t.deps.sync).toHaveBeenCalledTimes(1);
  expect(t.deps.showBanners).toHaveBeenCalledTimes(1);
});

test('does nothing on a build with no worker', async () => {
  const t = setup();
  await renderHook(() => useAlertSync({ ...t.deps, enabled: false }));
  expect(t.deps.sync).not.toHaveBeenCalled();
});

test('three quick changes inside 2 s sync once, 2 s after the last', async () => {
  const t = setup();
  await renderHook(() => useAlertSync(t.deps));
  await act(async () => {
    t.settings.getState().set('digestEnabled', true);
    jest.advanceTimersByTime(1000);
    t.settings.getState().set('digestTime', '08:00');
    jest.advanceTimersByTime(1000);
    t.places.getState().add({ kind: 'point', name: 'Home', lat: 1, lon: 1, alerts: false });
    jest.advanceTimersByTime(1999);
  });
  expect(t.deps.sync).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTime(1));
  expect(t.deps.sync).toHaveBeenCalledTimes(2);
});

test('a selection or theme change does not sync (R9)', async () => {
  const t = setup();
  const home = t.places
    .getState()
    .add({ kind: 'point', name: 'Home', lat: 1, lon: 1, alerts: false });
  await renderHook(() => useAlertSync(t.deps));
  await act(async () => {
    t.places.getState().select(home.key);
    t.settings.getState().set('theme', 'dark');
    jest.advanceTimersByTime(5000);
  });
  expect(t.deps.sync).toHaveBeenCalledTimes(1);
});

test('a rename syncs, since the name is in the registration', async () => {
  const t = setup();
  const home = t.places
    .getState()
    .add({ kind: 'point', name: 'Home', lat: 1, lon: 1, alerts: false });
  await renderHook(() => useAlertSync(t.deps));
  await act(async () => {
    t.places.getState().rename(home.key, 'Flat');
    jest.advanceTimersByTime(2000);
  });
  expect(t.deps.sync).toHaveBeenCalledTimes(2);
});

test('coming to the foreground syncs', async () => {
  const t = setup();
  await renderHook(() => useAlertSync(t.deps));
  await act(async () => t.appState('background'));
  await act(async () => t.appState('active'));
  expect(t.deps.sync).toHaveBeenCalledTimes(2);
});

test('a device token change drops the cached token and syncs (R1)', async () => {
  const t = setup();
  t.alerts.getState().patch({ pushToken: 'ExponentPushToken[old]' });
  await renderHook(() => useAlertSync(t.deps));
  await act(async () => t.tokenChange());
  expect(t.alerts.getState().pushToken).toBeNull();
  expect(t.deps.sync).toHaveBeenCalledTimes(2);
});

test('a tap on a saved place selects it and opens Now (D16)', async () => {
  const t = setup();
  const office = t.places
    .getState()
    .add({ kind: 'point', name: 'Office', lat: 1, lon: 1, alerts: true });
  await renderHook(() => useAlertSync(t.deps));
  await act(async () => t.tap({ type: 'threshold', placeKey: office.key }));
  expect(t.places.getState().selectedKey).toBe(office.key);
  expect(t.deps.navigateToNow).toHaveBeenCalledTimes(1);
});

test('a tap on an unknown place opens Now without changing the selection', async () => {
  const t = setup();
  const home = t.places
    .getState()
    .add({ kind: 'point', name: 'Home', lat: 1, lon: 1, alerts: false });
  t.places.getState().select(home.key);
  await renderHook(() => useAlertSync(t.deps));
  await act(async () => t.tap({ type: 'digest', placeKey: 'gone' }));
  expect(t.places.getState().selectedKey).toBe(home.key);
  expect(t.deps.navigateToNow).toHaveBeenCalledTimes(1);
});
