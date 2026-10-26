import { DEFAULT_REMOTE_CONFIG, type ProviderId } from '@airtruth/aqi';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { HANDSHAKE_URL, OAQ_BASE, PROVIDERS } from '../src/api/config';
import { ApiDepsContext } from '../src/api/context';
import { useAllStations } from '../src/api/queries';
import { createQueryClient } from '../src/api/queryClient';
import { feedPath } from '../src/api/stations';
import { calledUrls, json, makeDeps, NOW_SEC, signature, WORKER } from '../test/apiFakes';
import {
  fakeIdleCallbacks,
  newConfigKeyPair,
  TestRemoteConfigProvider,
  type ConfigKeyPair,
} from '../test/configFakes';

// Task 11b, first code review I1: when a signed config switches dataPath, the
// stations query must refetch on the NEW path. Rendered end to end: the real
// provider, the real useAllStations and one fake network.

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
beforeEach(() => {
  idle = fakeIdleCallbacks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: () => undefined }));
});
afterEach(() => {
  idle.restore();
  jest.restoreAllMocks();
});

test('a signed config that switches to proxy makes the stations query refetch from the worker, not OAQ', async () => {
  const configText = JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, dataPath: 'proxy' });
  const sig = await key.sign(configText);
  const deps = makeDeps(
    (url) => {
      if (url.startsWith(`${WORKER}/v1/config`)) {
        return new Response(configText, { status: 200, headers: { 'X-Config-Signature': sig } });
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
    { random: () => 0 },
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

  try {
    const { result } = await renderHook(() => useAllStations(), { wrapper });
    // The bundled default is direct: the first read is the five OAQ feeds.
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.stations[0]?.id).toBe('direct-cpcb');
    const before = calledUrls(deps.fetch).length;

    // The first check finds the signed proxy config.
    await act(async () => idle.run());

    await waitFor(() => expect(result.current.data?.stations[0]?.id).toBe('proxy-cpcb'));
    const after = calledUrls(deps.fetch).slice(before);
    expect(after).toContain(PROXY_URL);
    expect(after.filter(isOaq)).toEqual([]);
  } finally {
    client.clear();
  }
});
