import { DEFAULT_REMOTE_CONFIG, RemoteConfigSchema, type RemoteConfig } from '@airtruth/aqi';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { ApiDepsContext } from '../src/api/context';
import type { ApiDeps } from '../src/api/deps';
import { createQueryClient } from '../src/api/queryClient';
import { REMOTE_CONFIG_KEY, type ConfigFailure } from '../src/config/remote';
import { useRemoteConfig, useUpdateRequired } from '../src/config/useRemoteConfig';
import { calledUrls, makeDeps, NOW, WORKER, type Answer } from '../test/apiFakes';
import {
  fakeIdleCallbacks,
  newConfigKeyPair,
  TestRemoteConfigProvider,
  type ConfigKeyPair,
} from '../test/configFakes';

const MIN = 60_000;
const HOUR = 60 * MIN;

const body = (c: Partial<RemoteConfig>) => JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, ...c });
const blob = (b: string | null, checkedAt: number, failure: ConfigFailure | null = null) =>
  JSON.stringify({ body: b, checkedAt, failure });

let key: ConfigKeyPair;
beforeAll(async () => {
  key = await newConfigKeyPair();
});

async function signed(text: string): Promise<Response> {
  return new Response(text, {
    status: 200,
    headers: { 'X-Config-Signature': await key.sign(text) },
  });
}

// The mount check runs from requestIdleCallback (D9, R13); tests run it by hand.
let fakeIdle: ReturnType<typeof fakeIdleCallbacks>;
let idle: (() => void)[];
let appStateHandler: ((s: AppStateStatus) => void) | undefined;
let removeListener: jest.Mock;
let cancelIdle: jest.Mock;
beforeEach(() => {
  fakeIdle = fakeIdleCallbacks();
  idle = fakeIdle.queue;
  cancelIdle = fakeIdle.cancel;
  removeListener = jest.fn();
  appStateHandler = undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, h) => {
    appStateHandler = h as (s: AppStateStatus) => void;
    return { remove: removeListener };
  });
});
afterEach(() => {
  fakeIdle.restore();
  jest.restoreAllMocks();
});

const runIdle = async () => {
  await act(async () => fakeIdle.run());
};
const foreground = async (state: AppStateStatus = 'active') => {
  await act(async () => {
    appStateHandler?.(state);
  });
};
// The fetch of the test being run, so settle can wait for its answers.
let lastFetch: jest.Mock | undefined;
const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * Lets every answered fetch reach the provider's state: waits for the fetch
 * answers (a WebCrypto signature resolves on another turn, which a single
 * tick missed on a slow CI runner), then for the verify and setState turns.
 * A hanging answer is given 2 s.
 */
const settle = () =>
  act(async () => {
    for (let round = 0; round < 3; round++) {
      const answers = (lastFetch?.mock.results ?? []).map((r) => r.value as unknown);
      await Promise.race([Promise.allSettled(answers), new Promise((r) => setTimeout(r, 2000))]);
      for (let i = 0; i < 5; i++) await tick();
    }
  });

function setup(route: (url: string) => Answer | Promise<Answer>, o: Partial<ApiDeps> = {}) {
  let now = NOW;
  const deps = makeDeps(route, { now: () => now, ...o });
  lastFetch = deps.fetch;
  const client: QueryClient = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ApiDepsContext.Provider value={deps}>
        <TestRemoteConfigProvider configKey={key}>{children}</TestRemoteConfigProvider>
      </ApiDepsContext.Provider>
    </QueryClientProvider>
  );
  return {
    deps,
    client,
    wrapper,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('outside any provider, useRemoteConfig is the bundled default', async () => {
  const { result } = await renderHook(() => useRemoteConfig());
  expect(result.current).toEqual(DEFAULT_REMOTE_CONFIG);
});

test('the first render already has the cached config, before any fetch', async () => {
  const s = setup(() => 'hang');
  s.deps.store.set(
    REMOTE_CONFIG_KEY,
    blob(body({ maintenanceMessage: 'Planned work' }), NOW - 2 * HOUR),
  );
  const seen: RemoteConfig[] = [];
  await renderHook(
    () => {
      const c = useRemoteConfig();
      seen.push(c);
      return c;
    },
    { wrapper: s.wrapper },
  );
  expect(seen[0]?.maintenanceMessage).toBe('Planned work');
});

test('the mount check waits for the idle callback (R13)', async () => {
  const s = setup(() => signed(body({ dataPath: 'proxy' })));
  await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  expect(s.deps.fetch).not.toHaveBeenCalled();
  expect(idle).toHaveLength(1);
  await runIdle();
  await settle();
  expect(calledUrls(s.deps.fetch)).toEqual([`${WORKER}/v1/config?t=${NOW}`]);
});

test('mount with no record fetches once and applies it; a second mount inside the hour does not fetch', async () => {
  const s = setup(() => signed(body({ dataPath: 'proxy' })));
  const first = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await runIdle();
  await settle();
  expect(first.result.current.dataPath).toBe('proxy');
  await first.unmount();
  s.advance(HOUR - 1);
  const second = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  expect(second.result.current.dataPath).toBe('proxy');
  await runIdle();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
});

test('a foreground after an hour fetches, and the new config reaches the hook', async () => {
  let text = body({});
  const s = setup(() => signed(text));
  const { result } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await runIdle();
  await settle();
  text = body({ maintenanceMessage: 'Back soon' });
  s.advance(HOUR - 1);
  await foreground();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  s.advance(1);
  await foreground();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(2);
  expect(result.current.maintenanceMessage).toBe('Back soon');
});

test('an AppState change that is not "active" does nothing', async () => {
  const s = setup(() => signed(body({})));
  await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await foreground('background');
  await settle();
  expect(s.deps.fetch).not.toHaveBeenCalled();
});

test('two checks at once make one fetch (single flight)', async () => {
  let release: (() => void) | undefined;
  const s = setup(
    () =>
      new Promise<Answer>((resolve) => {
        release = () => void signed(body({})).then(resolve);
      }),
  );
  await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await runIdle();
  await foreground();
  await foreground();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  await act(async () => release?.());
  await settle();
});

test('after a network failure, a foreground 5 minutes later fetches again (R7)', async () => {
  let ok = false;
  const s = setup(() => (ok ? signed(body({ dataPath: 'proxy' })) : 'network'));
  const { result } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await runIdle();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  ok = true;
  s.advance(5 * MIN - 1);
  await foreground();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  s.advance(1);
  await foreground();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(2);
  expect(result.current.dataPath).toBe('proxy');
});

// Review Focus 3: a mistaken block can be undone without a restart.
test('blocked: inside 5 minutes nothing is fetched; 5 minutes later a lowered minAppVersion unblocks', async () => {
  const s = setup(() => signed(body({ minAppVersion: '1.0.0' })));
  s.deps.store.set(REMOTE_CONFIG_KEY, blob(body({ minAppVersion: '9.0.0' }), NOW));
  const { result } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  expect(result.current.minAppVersion).toBe('9.0.0');
  await runIdle();
  s.advance(5 * MIN - 1);
  await foreground();
  await settle();
  expect(s.deps.fetch).not.toHaveBeenCalled();
  s.advance(1);
  await foreground();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  expect(result.current.minAppVersion).toBe('1.0.0');
});

test('a dataPath change invalidates ["stations"]; an identical config keeps the same object', async () => {
  let text = body({});
  const s = setup(() => signed(text));
  const invalidate = jest.spyOn(s.client, 'invalidateQueries');
  const { result } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  const before = result.current;
  await runIdle();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  expect(invalidate).not.toHaveBeenCalled();
  expect(result.current).toBe(before);
  text = body({ dataPath: 'proxy' });
  s.advance(HOUR);
  await foreground();
  await settle();
  expect(result.current.dataPath).toBe('proxy');
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['stations'] });
});

test('with no worker URL nothing is fetched, ever', async () => {
  const s = setup(() => signed(body({})), { workerUrl: null });
  await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await runIdle();
  s.advance(2 * HOUR);
  await foreground();
  await settle();
  expect(s.deps.fetch).not.toHaveBeenCalled();
});

test('unmount removes the AppState listener and cancels a pending idle callback', async () => {
  const s = setup(() => signed(body({})));
  const { unmount } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await unmount();
  expect(removeListener).toHaveBeenCalledTimes(1);
  expect(cancelIdle).toHaveBeenCalledWith(1);
});

// First code review, I2: the gate and the refresh rate read one app version,
// the provider's, so they cannot disagree.
test.each([
  ['1.0.0', '9.0.0', true],
  ['9.9.9', '9.0.0', false],
  [null, '9.0.0', false],
  ['1.0.0', '1.0.0', false],
])(
  'useUpdateRequired with appVersion %p and a cached minimum %p is %p',
  async (appVersion, min, want) => {
    const s = setup(() => 'hang');
    s.deps.store.set(REMOTE_CONFIG_KEY, blob(body({ minAppVersion: min }), NOW));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={s.client}>
        <ApiDepsContext.Provider value={s.deps}>
          <TestRemoteConfigProvider configKey={key} appVersion={appVersion}>
            {children}
          </TestRemoteConfigProvider>
        </ApiDepsContext.Provider>
      </QueryClientProvider>
    );
    const { result } = await renderHook(() => useUpdateRequired(), { wrapper });
    expect(result.current).toBe(want);
  },
);

test('outside any provider, useUpdateRequired is false', async () => {
  const { result } = await renderHook(() => useUpdateRequired());
  expect(result.current).toBe(false);
});

// First code review, M5: a foreground that is not due reads only the cached
// record, never re-parsing the cached body.
test('a check that is not due does not parse the cached body', async () => {
  const s = setup(() => signed(body({})));
  s.deps.store.set(REMOTE_CONFIG_KEY, blob(body({ dataPath: 'proxy' }), NOW));
  await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  const parse = jest.spyOn(RemoteConfigSchema, 'safeParse');
  await runIdle();
  await foreground();
  await settle();
  expect(s.deps.fetch).not.toHaveBeenCalled();
  expect(parse).not.toHaveBeenCalled();
});

// First code review, M6: the first check cannot wait forever on a busy start,
// and a runtime without cancelIdleCallback does not throw on unmount.
test('the idle callback is requested with a 5 s timeout', async () => {
  const s = setup(() => signed(body({})));
  await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  expect(fakeIdle.request).toHaveBeenCalledWith(expect.any(Function), { timeout: 5000 });
});

test('requestIdleCallback without cancelIdleCallback: unmount does not throw', async () => {
  delete (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;
  const s = setup(() => signed(body({})));
  const { unmount } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await expect(unmount()).resolves.toBeUndefined();
});

test('with neither idle API, the first check still runs on a timer', async () => {
  fakeIdle.restore();
  delete (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
  delete (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;
  const s = setup(() => signed(body({ dataPath: 'proxy' })));
  const { result } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await settle();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  expect(result.current.dataPath).toBe('proxy');
});

// Second code review, M2: a cold start with a cached proxy config must not
// invalidate the stations (that would refetch on every launch, past staleTime).
test('a cached proxy config and the same signed config: no invalidation on mount', async () => {
  const text = body({ dataPath: 'proxy' });
  const s = setup(() => signed(text));
  s.deps.store.set(REMOTE_CONFIG_KEY, blob(text, NOW - 2 * HOUR));
  const invalidate = jest.spyOn(s.client, 'invalidateQueries');
  const { result } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await runIdle();
  await settle();
  expect(s.deps.fetch).toHaveBeenCalledTimes(1);
  expect(result.current.dataPath).toBe('proxy');
  expect(invalidate).not.toHaveBeenCalled();
});

// Second code review, M3: only a dataPath change refetches the stations.
test('a change to the maintenance message or flags alone does not invalidate the stations', async () => {
  let text = body({});
  const s = setup(() => signed(text));
  const invalidate = jest.spyOn(s.client, 'invalidateQueries');
  const { result } = await renderHook(() => useRemoteConfig(), { wrapper: s.wrapper });
  await runIdle();
  await settle();
  text = body({ maintenanceMessage: 'Planned work', flags: { beta: true } });
  s.advance(HOUR);
  await foreground();
  await settle();
  expect(result.current.maintenanceMessage).toBe('Planned work');
  expect(invalidate).not.toHaveBeenCalled();
});
