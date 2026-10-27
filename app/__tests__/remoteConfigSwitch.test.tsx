import { DEFAULT_REMOTE_CONFIG, type ProviderId, type RemoteConfig } from '@airtruth/aqi';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { HANDSHAKE_URL, OAQ_BASE, PROVIDERS } from '../src/api/config';
import { ApiDepsContext } from '../src/api/context';
import { useAllStations } from '../src/api/queries';
import { createQueryClient } from '../src/api/queryClient';
import { feedPath } from '../src/api/stations';
import { calledUrls, json, makeDeps, NOW, NOW_SEC, signature, WORKER } from '../test/apiFakes';
import {
  fakeIdleCallbacks,
  newConfigKeyPair,
  TestRemoteConfigProvider,
  type ConfigKeyPair,
} from '../test/configFakes';

// Task 11b, first code review I1 and second review M4: when a signed config
// switches dataPath, the stations query must refetch on the NEW path, in both
// directions. Rendered end to end: the real provider, the real useAllStations
// and one fake network.

const HOUR = 3_600_000;
const PROXY_URL = `${WORKER}/v1/feeds/latest`;
const isOaq = (url: string) => url.startsWith(OAQ_BASE) || url === HANDSHAKE_URL;

function station(provider: ProviderId, id: string) {
  return {
    id,
    name: `${provider} ${id}`,
    city: 'Delhi',
    lat: 28.6,
    lon: 77.2,
    provider,
    type: 'reference',
    last_seen: '2026-10-25T17:00:00+05:30',
    pm25: 50,
  };
}

let key: ConfigKeyPair;
beforeAll(async () => {
  key = await newConfigKeyPair();
});

let idle: ReturnType<typeof fakeIdleCallbacks>;
// Every 'change' handler registered, each removable, so an app-state change reaches
// all of them, not only the last one registered (Task 16 round 3, item 4).
let appStateHandlers: Set<(s: AppStateStatus) => void>;
const setAppState = (s: AppStateStatus) => {
  for (const h of [...appStateHandlers]) h(s);
};
beforeEach(() => {
  idle = fakeIdleCallbacks();
  appStateHandlers = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, h) => {
    const handler = h as (s: AppStateStatus) => void;
    if (type === 'change') appStateHandlers.add(handler);
    return { remove: () => appStateHandlers.delete(handler) };
  });
});

// Each phase runs pure-JS Ed25519 signing and verifying and the fake fetches; under
// pnpm check's parallel load that outlasts waitFor's 1 s default (Task 16 round 3,
// item 4), so the waits allow 5 s. The assertions are unchanged.
const LOADED = { timeout: 5000 };
afterEach(() => {
  idle.restore();
  jest.restoreAllMocks();
});

test('a signed config switch moves the stations query to the new path, proxy and back to direct', async () => {
  let configText = JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, dataPath: 'proxy' });
  const setConfig = (c: Partial<RemoteConfig>) => {
    configText = JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, ...c });
  };
  let now = NOW;
  const deps = makeDeps(
    async (url) => {
      if (url.startsWith(`${WORKER}/v1/config`)) {
        return new Response(configText, {
          status: 200,
          headers: { 'X-Config-Signature': await key.sign(configText) },
        });
      }
      if (url === PROXY_URL) {
        return json({ generatedAt: 'x', stations: PROVIDERS.map((p) => station(p, `proxy-${p}`)) });
      }
      if (url === HANDSHAKE_URL) return json({ baseUrl: OAQ_BASE, signature: signature('fresh') });
      const p = PROVIDERS.find((q) => url.startsWith(`${OAQ_BASE}${feedPath(q)}`));
      if (p) {
        return json({ provider: p, generated_at: 'x', stations: [station(p, `direct-${p}`)] });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
    { random: () => 0, now: () => now },
  );
  deps.store.set(
    'session',
    JSON.stringify({
      baseUrl: OAQ_BASE,
      signature: signature('stored'),
      expiresAt: NOW_SEC + 86_400,
    }),
  );
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ApiDepsContext.Provider value={deps}>
        <TestRemoteConfigProvider configKey={key}>{children}</TestRemoteConfigProvider>
      </ApiDepsContext.Provider>
    </QueryClientProvider>
  );

  const { result, unmount } = await renderHook(() => useAllStations(), { wrapper });
  try {
    // The bundled default is direct: the first read is the five OAQ feeds.
    await waitFor(() => expect(result.current.isSuccess).toBe(true), LOADED);
    expect(result.current.data?.stations[0]?.id).toBe('direct-cpcb');

    // The first check finds the signed proxy config.
    let before = calledUrls(deps.fetch).length;
    await act(async () => idle.run());
    await waitFor(() => expect(result.current.data?.stations[0]?.id).toBe('proxy-cpcb'), LOADED);
    let after = calledUrls(deps.fetch).slice(before);
    expect(after).toContain(PROXY_URL);
    expect(after.filter(isOaq)).toEqual([]);

    // An hour later the config goes back to direct (second code review, M4).
    setConfig({ dataPath: 'direct' });
    now += HOUR;
    before = calledUrls(deps.fetch).length;
    await act(async () => setAppState('active'));
    await waitFor(() => expect(result.current.data?.stations[0]?.id).toBe('direct-cpcb'), LOADED);
    after = calledUrls(deps.fetch).slice(before);
    expect(after.filter((u) => u.startsWith(OAQ_BASE))).toHaveLength(5);
    expect(after).not.toContain(PROXY_URL);
  } finally {
    // Unmount before clearing: the unmount removes the observer, which would
    // otherwise schedule a 24-hour gc timer that keeps Jest alive (review M1).
    await unmount();
    client.clear();
  }
});
