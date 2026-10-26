import fc from 'fast-check';
import type { AppStateStatus } from 'react-native';

import type { Fix, LocationPlatform, Permission } from '../src/platform/location';
import {
  createLocationStore,
  FIX_REUSE_MS,
  FIX_TIMEOUT_MS,
  isFixFresh,
  type LocationDeps,
} from '../src/store/location';

const MIN = 60_000;
const NOW = Date.parse('2026-10-26T12:00:00Z');
const GRANTED: Permission = { granted: true, canAskAgain: true };
const UNDETERMINED: Permission = { granted: false, canAskAgain: true };
const BLOCKED: Permission = { granted: false, canAskAgain: false };
const fixAt = (at: number, lat = 28.6, lon = 77.2): Fix => ({ lat, lon, at });

/** A promise the test settles by hand, for fixes that are slow or late. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Every method a jest.fn; overrides must be jest.fn too. */
function fakePlatform(over: Partial<LocationPlatform> = {}): jest.Mocked<LocationPlatform> {
  return {
    getPermission: jest.fn(async () => GRANTED),
    requestPermission: jest.fn(async () => GRANTED),
    servicesEnabled: jest.fn(async () => true),
    lastKnownFix: jest.fn(async (): Promise<Fix | null> => null),
    currentFix: jest.fn(async () => fixAt(Date.now(), 28.7, 77.1)),
    ...over,
  } as jest.Mocked<LocationPlatform>;
}

/** One handler per event type: `change` (go) and Android's `focus` (focus). */
function fakeAppState() {
  const handlers = new Map<string, (s: AppStateStatus) => void>();
  const state = {
    currentState: 'active' as AppStateStatus,
    handlers,
    addEventListener: jest.fn((type: string, h: (s: AppStateStatus) => void) => {
      handlers.set(type, h);
      return { remove: () => handlers.delete(type) };
    }),
    go(next: AppStateStatus) {
      state.currentState = next;
      handlers.get('change')?.(next);
    },
    /** The window regained focus without leaving `active`, e.g. the quick-settings shade closed. */
    focus() {
      handlers.get('focus')?.(state.currentState);
    },
  };
  return state;
}

let stores: { dispose(): void }[] = [];
function setup(platform = fakePlatform()) {
  const appState = fakeAppState();
  const store = createLocationStore({
    platform,
    now: () => Date.now(),
    setTimeout,
    clearTimeout,
    appState: appState as unknown as LocationDeps['appState'],
  });
  stores.push(store);
  return { store, platform, appState };
}

beforeEach(() => jest.useFakeTimers({ now: NOW }));
afterEach(() => {
  for (const s of stores) s.dispose();
  stores = [];
  jest.useRealTimers();
});

/** Lets pending promise callbacks run without moving the clock. */
const flush = () => jest.advanceTimersByTimeAsync(0);

test('property: isFixFresh holds exactly when 0 <= now - at <= 10 min', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -3_600_000, max: 7_200_000 }),
      (age) => isFixFresh(fixAt(NOW - age), NOW) === (age >= 0 && age <= FIX_REUSE_MS),
    ),
  );
});

test('a last known fix 9 minutes old is used and no current fix is requested', async () => {
  const platform = fakePlatform({ lastKnownFix: jest.fn(async () => fixAt(NOW - 9 * MIN)) });
  const { store } = setup(platform);
  const result = await store.getState().start();
  expect(result).toMatchObject({ status: 'granted', coords: { lat: 28.6, lon: 77.2 } });
  expect(platform.lastKnownFix).toHaveBeenCalledWith(FIX_REUSE_MS);
  expect(platform.currentFix).not.toHaveBeenCalled();
});

test.each([
  ['11 minutes old', fixAt(NOW - 11 * MIN)],
  ['missing', null],
])('a last known fix %s: one current fix is requested', async (_, last) => {
  const platform = fakePlatform({ lastKnownFix: jest.fn(async () => last) });
  const { store } = setup(platform);
  await store.getState().start();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  expect(store.getState().coords).toEqual({ lat: 28.7, lon: 77.1 });
});

test('request() takes one current fix even with a recent fix', async () => {
  const platform = fakePlatform({ lastKnownFix: jest.fn(async () => fixAt(NOW - MIN)) });
  const { store } = setup(platform);
  await store.getState().start();
  expect(platform.currentFix).not.toHaveBeenCalled();
  await store.getState().request();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  expect(store.getState().coords).toEqual({ lat: 28.7, lon: 77.1 });
});

test('start never prompts: an undetermined permission is denied with canAskAgain true', async () => {
  const platform = fakePlatform({ getPermission: jest.fn(async () => UNDETERMINED) });
  const { store } = setup(platform);
  const result = await store.getState().start();
  expect(result).toMatchObject({ status: 'denied', canAskAgain: true, coords: null });
  expect(platform.requestPermission).not.toHaveBeenCalled();
});

test('start is idempotent: two calls read the permission once', async () => {
  const { store, platform } = setup();
  await Promise.all([store.getState().start(), store.getState().start()]);
  expect(platform.getPermission).toHaveBeenCalledTimes(1);
});

test('request() goes asking → granted and resolves with the coords', async () => {
  const ask = deferred<Permission>();
  const platform = fakePlatform({
    getPermission: jest.fn(async () => UNDETERMINED),
    requestPermission: jest.fn(() => ask.promise),
  });
  const { store } = setup(platform);
  await store.getState().start();
  const pending = store.getState().request();
  expect(store.getState().status).toBe('asking');
  ask.resolve(GRANTED);
  await expect(pending).resolves.toMatchObject({
    status: 'granted',
    coords: { lat: 28.7, lon: 77.1 },
    locating: false,
  });
});

test('request() after a permanent denial resolves denied with canAskAgain false', async () => {
  const platform = fakePlatform({ requestPermission: jest.fn(async () => BLOCKED) });
  const { store } = setup(platform);
  await expect(store.getState().request()).resolves.toMatchObject({
    status: 'denied',
    canAskAgain: false,
    coords: null,
  });
  expect(platform.currentFix).not.toHaveBeenCalled();
});

test('a current fix slower than 10 s: previous coords kept, status granted', async () => {
  const { store, platform } = setup();
  await store.getState().start();
  const slow = deferred<Fix>();
  platform.currentFix.mockImplementation(() => slow.promise);
  const pending = store.getState().refresh();
  expect(store.getState().locating).toBe(true);
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);
  await expect(pending).resolves.toMatchObject({
    status: 'granted',
    coords: { lat: 28.7, lon: 77.1 },
    locating: false,
  });
});

test('a current fix slower than 10 s with no earlier fix: unavailable with servicesEnabled true', async () => {
  const slow = deferred<Fix>();
  const { store } = setup(fakePlatform({ currentFix: jest.fn(() => slow.promise) }));
  const pending = store.getState().start();
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS - 1);
  // the status turns granted only when a fix lands.
  expect(store.getState()).toMatchObject({ status: 'idle', locating: true, coords: null });
  await jest.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toMatchObject({
    status: 'unavailable',
    coords: null,
    locating: false,
    servicesEnabled: true,
  });
});

test('a fix after the timer is still applied if no newer locate began', async () => {
  const slow = deferred<Fix>();
  const { store } = setup(fakePlatform({ currentFix: jest.fn(() => slow.promise) }));
  const pending = store.getState().start();
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);
  await pending;
  expect(store.getState().status).toBe('unavailable');
  slow.resolve(fixAt(NOW + 15_000, 19.07, 72.88));
  await flush();
  expect(store.getState()).toMatchObject({ status: 'granted', coords: { lat: 19.07, lon: 72.88 } });
});

test('a fix from a superseded locate is dropped', async () => {
  const slow = deferred<Fix>();
  const platform = fakePlatform({ currentFix: jest.fn(() => slow.promise) });
  const { store } = setup(platform);
  const first = store.getState().start();
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);
  await first;
  platform.currentFix.mockImplementation(async () => fixAt(Date.now(), 12.97, 77.59));
  await store.getState().refresh();
  expect(store.getState().coords).toEqual({ lat: 12.97, lon: 77.59 });
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await flush();
  expect(store.getState().coords).toEqual({ lat: 12.97, lon: 77.59 });
});

test('automatic: location services off gives unavailable, servicesEnabled false, and no fix is requested', async () => {
  const platform = fakePlatform({ servicesEnabled: jest.fn(async () => false) });
  const { store } = setup(platform);
  await expect(store.getState().start()).resolves.toMatchObject({
    status: 'unavailable',
    servicesEnabled: false,
    locating: false,
  });
  expect(platform.lastKnownFix).not.toHaveBeenCalled();
  expect(platform.currentFix).not.toHaveBeenCalled();
});

test('automatic locates and refresh() never allow the settings dialog; request() does', async () => {
  const { store, platform } = setup();
  await store.getState().start();
  await store.getState().refresh();
  await store.getState().request();
  expect(platform.currentFix.mock.calls.map((c) => c[0])).toEqual([
    { allowSettingsDialog: false },
    { allowSettingsDialog: false },
    { allowSettingsDialog: true },
  ]);
});

test('request() with services off asks anyway, and on failure reports servicesEnabled false', async () => {
  const platform = fakePlatform({
    servicesEnabled: jest.fn(async () => false),
    currentFix: jest.fn(async () => {
      throw new Error('Location services are disabled');
    }),
  });
  const { store } = setup(platform);
  await expect(store.getState().request()).resolves.toMatchObject({
    status: 'unavailable',
    servicesEnabled: false,
  });
  expect(platform.currentFix).toHaveBeenCalledWith({ allowSettingsDialog: true });
});

test('a fix after services were off resets servicesEnabled', async () => {
  const platform = fakePlatform({ servicesEnabled: jest.fn(async () => false) });
  const { store } = setup(platform);
  await store.getState().start();
  await expect(store.getState().request()).resolves.toMatchObject({
    status: 'granted',
    servicesEnabled: true,
  });
});

test('a platform error gives unavailable and never rejects', async () => {
  const boom = jest.fn(async () => {
    throw new Error('native');
  });
  const { store } = setup(fakePlatform({ getPermission: boom, requestPermission: boom }));
  await expect(store.getState().start()).resolves.toMatchObject({ status: 'unavailable' });
  await expect(store.getState().request()).resolves.toMatchObject({ status: 'unavailable' });
  const { store: second } = setup(fakePlatform({ currentFix: boom, lastKnownFix: boom }));
  await expect(second.getState().start()).resolves.toMatchObject({
    status: 'unavailable',
    servicesEnabled: true,
  });
});

test('foregrounding after 5 minutes reuses the fix; after 11 minutes locates again', async () => {
  const { store, platform, appState } = setup();
  await store.getState().start();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  appState.go('background');
  await jest.advanceTimersByTimeAsync(5 * MIN);
  appState.go('active');
  await flush();
  expect(platform.getPermission).toHaveBeenCalledTimes(2);
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  appState.go('background');
  await jest.advanceTimersByTimeAsync(6 * MIN);
  appState.go('active');
  await flush();
  expect(platform.currentFix).toHaveBeenCalledTimes(2);
});

test('permission revoked while in the background: denied and coords cleared', async () => {
  const { store, platform, appState } = setup();
  await store.getState().start();
  expect(store.getState().coords).not.toBeNull();
  platform.getPermission.mockResolvedValue(BLOCKED);
  appState.go('background');
  appState.go('active');
  await flush();
  expect(store.getState()).toMatchObject({ status: 'denied', coords: null, canAskAgain: false });
  // re-granted, the old fix is gone, so a new one is taken rather than reused.
  platform.getPermission.mockResolvedValue(GRANTED);
  appState.go('background');
  appState.go('active');
  await flush();
  expect(platform.currentFix).toHaveBeenCalledTimes(2);
  expect(store.getState()).toMatchObject({ status: 'granted', coords: { lat: 28.7, lon: 77.1 } });
});

test('foregrounding while the permission prompt is open does not override it', async () => {
  const ask = deferred<Permission>();
  const platform = fakePlatform({
    getPermission: jest.fn(async () => UNDETERMINED),
    requestPermission: jest.fn(() => ask.promise),
  });
  const { store, appState } = setup(platform);
  await store.getState().start();
  const pending = store.getState().request();
  // iOS sends inactive → active around its system alert.
  appState.go('inactive');
  appState.go('active');
  await flush();
  expect(store.getState().status).toBe('asking');
  ask.resolve(GRANTED);
  await expect(pending).resolves.toMatchObject({ status: 'granted' });
});

test('a request during an automatic current fix shares that one in-flight fix', async () => {
  const slow = deferred<Fix>();
  const platform = fakePlatform({ currentFix: jest.fn(() => slow.promise) });
  const { store } = setup(platform);
  const auto = store.getState().start();
  await flush();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  const tap = store.getState().request();
  await flush();
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await expect(tap).resolves.toMatchObject({ coords: { lat: 19.07, lon: 72.88 } });
  await auto;
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
});

test('a request during an automatic last-known lookup supersedes it with its own current fix', async () => {
  const lookup = deferred<Fix | null>();
  const platform = fakePlatform({ lastKnownFix: jest.fn(() => lookup.promise) });
  const { store } = setup(platform);
  const auto = store.getState().start();
  await flush();
  expect(platform.lastKnownFix).toHaveBeenCalledTimes(1);
  const tap = store.getState().request();
  await expect(tap).resolves.toMatchObject({ coords: { lat: 28.7, lon: 77.1 } });
  // The 9-minute-old lookup lands afterwards and must not replace the tap's fix.
  lookup.resolve(fixAt(NOW - 9 * MIN, 1, 1));
  await auto;
  expect(store.getState().coords).toEqual({ lat: 28.7, lon: 77.1 });
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
});

test('refresh() never prompts and does nothing without permission', async () => {
  const platform = fakePlatform({ getPermission: jest.fn(async () => UNDETERMINED) });
  const { store } = setup(platform);
  await store.getState().start();
  await expect(store.getState().refresh()).resolves.toMatchObject({ status: 'denied' });
  expect(platform.requestPermission).not.toHaveBeenCalled();
  expect(platform.currentFix).not.toHaveBeenCalled();
});

test('refresh() retries after a fix timed out (status unavailable)', async () => {
  const slow = deferred<Fix>();
  const platform = fakePlatform({ currentFix: jest.fn(() => slow.promise) });
  const { store } = setup(platform);
  const first = store.getState().start();
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);
  await first;
  expect(store.getState().status).toBe('unavailable');
  platform.currentFix.mockImplementation(async () => fixAt(Date.now(), 12.97, 77.59));
  await expect(store.getState().refresh()).resolves.toMatchObject({ status: 'granted' });
});

test("a refresh during a request's current fix joins it", async () => {
  const slow = deferred<Fix>();
  const platform = fakePlatform({ currentFix: jest.fn(() => slow.promise) });
  const { store } = setup(platform);
  const tap = store.getState().request();
  await flush();
  const pull = store.getState().refresh();
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await expect(pull).resolves.toMatchObject({ coords: { lat: 19.07, lon: 72.88 } });
  await tap;
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
});

// --- Races, guards and late fixes -----------------------------------------------

/** Every status the store passes through from now on. */
function statuses(store: ReturnType<typeof setup>['store']) {
  const seenStatuses: string[] = [];
  store.subscribe((s) => seenStatuses.push(s.status));
  return seenStatuses;
}

test('with services off, neither start nor a foreground ever reads granted', async () => {
  const platform = fakePlatform({ servicesEnabled: jest.fn(async () => false) });
  const { store, appState } = setup(platform);
  const log = statuses(store);
  await store.getState().start();
  appState.go('background');
  appState.go('active');
  await flush();
  expect(platform.servicesEnabled).toHaveBeenCalledTimes(2);
  expect(log).not.toContain('granted');
  expect(store.getState()).toMatchObject({ status: 'unavailable', servicesEnabled: false });
});

test('a permission read that lands while the prompt is open does not override it', async () => {
  const read = deferred<Permission>();
  const ask = deferred<Permission>();
  const platform = fakePlatform({
    getPermission: jest.fn(() => read.promise),
    requestPermission: jest.fn(() => ask.promise),
  });
  const { store } = setup(platform);
  const started = store.getState().start();
  const tap = store.getState().request();
  read.resolve(UNDETERMINED);
  await flush();
  expect(store.getState().status).toBe('asking');
  ask.resolve(GRANTED);
  await expect(tap).resolves.toMatchObject({ status: 'granted', coords: { lat: 28.7, lon: 77.1 } });
  await started;
});

test('a revoke during the request-mode services read survives it', async () => {
  const svc = deferred<boolean>();
  const platform = fakePlatform({
    servicesEnabled: jest.fn(() => svc.promise),
    currentFix: jest.fn(async () => {
      throw new Error('no fix');
    }),
  });
  const { store, appState } = setup(platform);
  const tap = store.getState().request();
  await flush();
  expect(platform.servicesEnabled).toHaveBeenCalledTimes(1);
  platform.getPermission.mockResolvedValue(BLOCKED);
  appState.go('active');
  await flush();
  expect(store.getState().status).toBe('denied');
  svc.resolve(false);
  await tap;
  expect(store.getState()).toMatchObject({ status: 'denied', coords: null });
});

test('a late fix is dropped after a revoke', async () => {
  const slow = deferred<Fix>();
  const { store, platform, appState } = setup(
    fakePlatform({ currentFix: jest.fn(() => slow.promise) }),
  );
  const first = store.getState().start();
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);
  await first;
  platform.getPermission.mockResolvedValue(BLOCKED);
  appState.go('background');
  appState.go('active');
  await flush();
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await flush();
  expect(store.getState()).toMatchObject({ status: 'denied', coords: null });
});

test('a late fix is dropped after dispose', async () => {
  const slow = deferred<Fix>();
  const { store } = setup(fakePlatform({ currentFix: jest.fn(() => slow.promise) }));
  const first = store.getState().start();
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);
  await first;
  store.dispose();
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await flush();
  expect(store.getState()).toMatchObject({ status: 'unavailable', coords: null });
});

test('a superseded start() resolves with the superseding locate, not early', async () => {
  const lookup = deferred<Fix | null>();
  const current = deferred<Fix>();
  const platform = fakePlatform({
    lastKnownFix: jest.fn(() => lookup.promise),
    currentFix: jest.fn(() => current.promise),
  });
  const { store } = setup(platform);
  let started: unknown;
  void store
    .getState()
    .start()
    .then((s) => (started = s));
  await flush();
  const tap = store.getState().request();
  await flush();
  lookup.resolve(null);
  await flush();
  expect(started).toBeUndefined();
  current.resolve(fixAt(NOW, 19.07, 72.88));
  await tap;
  await flush();
  expect(started).toMatchObject({
    status: 'granted',
    locating: false,
    coords: { lat: 19.07, lon: 72.88 },
  });
});

test('a second tap while the prompt is open shares the first request', async () => {
  const ask = deferred<Permission>();
  const platform = fakePlatform({ requestPermission: jest.fn(() => ask.promise) });
  const { store } = setup(platform);
  const first = store.getState().request();
  const second = store.getState().request();
  expect(platform.requestPermission).toHaveBeenCalledTimes(1);
  ask.resolve(GRANTED);
  await expect(first).resolves.toMatchObject({ status: 'granted' });
  await expect(second).resolves.toMatchObject({ status: 'granted' });
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
});

// --- Re-grants, failed permission calls and superseded reads --------------------

test('re-granted in Settings after a revoke: granted and locating at once, before the fix lands', async () => {
  const { store, platform, appState } = setup();
  await store.getState().start();
  platform.getPermission.mockResolvedValue(BLOCKED);
  appState.go('background');
  appState.go('active');
  await flush();
  expect(store.getState().status).toBe('denied');
  const slow = deferred<Fix>();
  platform.currentFix.mockImplementation(() => slow.promise);
  platform.getPermission.mockResolvedValue(GRANTED);
  appState.go('background');
  appState.go('active');
  await flush();
  expect(store.getState()).toMatchObject({ status: 'granted', locating: true, coords: null });
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await flush();
  expect(store.getState()).toMatchObject({ status: 'granted', coords: { lat: 19.07, lon: 72.88 } });
});

test('services turned back on while away: granted and locating at once, servicesEnabled true', async () => {
  const platform = fakePlatform({ servicesEnabled: jest.fn(async () => false) });
  const { store, appState } = setup(platform);
  await store.getState().start();
  expect(store.getState()).toMatchObject({ status: 'unavailable', servicesEnabled: false });
  const slow = deferred<Fix>();
  platform.servicesEnabled.mockResolvedValue(true);
  platform.currentFix.mockImplementation(() => slow.promise);
  appState.go('background');
  appState.go('active');
  await flush();
  expect(store.getState()).toMatchObject({
    status: 'granted',
    locating: true,
    servicesEnabled: true,
  });
  slow.resolve(fixAt(NOW));
  await flush();
  expect(store.getState().coords).toEqual({ lat: 28.6, lon: 77.2 });
});

test('a permission read that fails after a fix keeps the fix and granted', async () => {
  const { store, platform, appState } = setup();
  await store.getState().start();
  platform.getPermission.mockRejectedValueOnce(new Error('native'));
  appState.go('background');
  appState.go('active');
  await flush();
  expect(store.getState()).toMatchObject({ status: 'granted', coords: { lat: 28.7, lon: 77.1 } });
});

test('a permission request that fails after a fix keeps the fix and granted', async () => {
  const { store, platform } = setup();
  await store.getState().start();
  platform.requestPermission.mockRejectedValueOnce(new Error('native'));
  await expect(store.getState().request()).resolves.toMatchObject({
    status: 'granted',
    coords: { lat: 28.7, lon: 77.1 },
  });
});

test('a late fix landing during the request-mode services read is not followed by a services-off verdict', async () => {
  const slow = deferred<Fix>();
  const svc = deferred<boolean>();
  const platform = fakePlatform({
    currentFix: jest.fn(() => slow.promise),
    servicesEnabled: jest.fn(() => svc.promise),
  });
  const { store } = setup(platform);
  const tap = store.getState().request();
  await jest.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);
  expect(platform.servicesEnabled).toHaveBeenCalledTimes(1);
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await flush();
  svc.resolve(false);
  await tap;
  expect(store.getState()).toMatchObject({
    status: 'granted',
    coords: { lat: 19.07, lon: 72.88 },
    servicesEnabled: true,
  });
});

test('a fix that lands within 10 s after a revoke is dropped', async () => {
  const slow = deferred<Fix>();
  const { store, platform, appState } = setup(
    fakePlatform({ currentFix: jest.fn(() => slow.promise) }),
  );
  const first = store.getState().start();
  await flush();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  platform.getPermission.mockResolvedValue(BLOCKED);
  appState.go('active');
  await flush();
  slow.resolve(fixAt(NOW, 19.07, 72.88));
  await first;
  expect(store.getState()).toMatchObject({ status: 'denied', coords: null });
});

test('a request during an automatic services read supersedes it', async () => {
  const svc = deferred<boolean>();
  const platform = fakePlatform({ servicesEnabled: jest.fn(() => svc.promise) });
  const { store } = setup(platform);
  const auto = store.getState().start();
  await flush();
  expect(platform.servicesEnabled).toHaveBeenCalledTimes(1);
  await expect(store.getState().request()).resolves.toMatchObject({ status: 'granted' });
  svc.resolve(false);
  await auto;
  expect(platform.lastKnownFix).not.toHaveBeenCalled();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  expect(store.getState()).toMatchObject({ status: 'granted', servicesEnabled: true });
});

test('a revoke drops the locate in flight, so a re-grant takes a new fix', async () => {
  const never = new Promise<Fix>(() => undefined);
  const { store, platform, appState } = setup(fakePlatform({ currentFix: jest.fn(() => never) }));
  void store.getState().start();
  await flush();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  platform.getPermission.mockResolvedValue(BLOCKED);
  appState.go('active');
  await flush();
  platform.getPermission.mockResolvedValue(GRANTED);
  appState.go('active');
  await flush();
  expect(platform.currentFix).toHaveBeenCalledTimes(2);
});

test('a fast fix clears its 10 s timer', async () => {
  const { store } = setup();
  await store.getState().start();
  expect(jest.getTimerCount()).toBe(0);
});

// Task 14, D12: the quick-settings shade does not background the app, so turning
// location on there sends no `change` to `active`. Android sends `focus` when the
// shade closes; iOS never sends it (Control Centre goes inactive → active).
test('location turned on from the shade: a focus re-check reads granted with a fix', async () => {
  const platform = fakePlatform({ servicesEnabled: jest.fn(async () => false) });
  const { store, appState } = setup(platform);
  await store.getState().start();
  expect(store.getState()).toMatchObject({ status: 'unavailable', servicesEnabled: false });
  platform.servicesEnabled.mockResolvedValue(true);
  appState.focus();
  await flush();
  expect(store.getState()).toMatchObject({
    status: 'granted',
    servicesEnabled: true,
    coords: { lat: 28.7, lon: 77.1 },
  });
});

test('a revoke noticed on focus clears the coords', async () => {
  const { store, platform, appState } = setup();
  await store.getState().start();
  platform.getPermission.mockResolvedValue(UNDETERMINED);
  appState.focus();
  await flush();
  expect(store.getState()).toMatchObject({ status: 'denied', coords: null, canAskAgain: true });
});

test('focus while the permission prompt is open does not override it', async () => {
  const ask = deferred<Permission>();
  const platform = fakePlatform({
    getPermission: jest.fn(async () => UNDETERMINED),
    requestPermission: jest.fn(() => ask.promise),
  });
  const { store, appState } = setup(platform);
  await store.getState().start();
  const pending = store.getState().request();
  // Android's permission dialog takes the window's focus and gives it back.
  appState.focus();
  await flush();
  expect(store.getState().status).toBe('asking');
  ask.resolve(GRANTED);
  await expect(pending).resolves.toMatchObject({ status: 'granted' });
});

test('dispose removes the focus listener too', async () => {
  const { store, appState } = setup();
  await store.getState().start();
  expect(appState.handlers.has('focus')).toBe(true);
  store.dispose();
  expect(appState.handlers.size).toBe(0);
});

test('a foreground that sends both active and focus takes one fix, not two', async () => {
  const { store, platform, appState } = setup();
  await store.getState().start();
  expect(platform.currentFix).toHaveBeenCalledTimes(1);
  appState.go('background');
  await jest.advanceTimersByTimeAsync(11 * MIN);
  // Android sends `change` to active and then `focus` on the same return.
  appState.go('active');
  appState.focus();
  await flush();
  expect(platform.getPermission).toHaveBeenCalledTimes(3);
  expect(platform.currentFix).toHaveBeenCalledTimes(2);
});
