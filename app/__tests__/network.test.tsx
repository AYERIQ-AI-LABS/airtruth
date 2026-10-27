import NetInfo from '@react-native-community/netinfo';
import { onlineManager, QueryObserver } from '@tanstack/react-query';

import { render } from '@testing-library/react-native';

import { ApiProviders } from '../src/api/ApiProviders';
import { createQueryClient, watchNetwork, type NetworkListener } from '../src/api/queryClient';

// Task 16, D20 (Task 11 D11, Task 14 D8): NetInfo tells TanStack when the phone is
// offline, and the client's defaults keep Now's "Could not refresh" semantics.
// Each client is cleared after its test: a cached query's 24-hour gc timer would
// keep Jest from exiting.
const clients: ReturnType<typeof createQueryClient>[] = [];
// Mounted as QueryClientProvider mounts it: only a mounted client hears onlineManager.
const newClient = () => {
  const client = createQueryClient();
  client.mount();
  clients.push(client);
  return client;
};
afterEach(() => {
  onlineManager.setOnline(true);
  for (const client of clients.splice(0)) {
    client.unmount();
    client.clear();
  }
});

function fakeNetInfo() {
  let listener: NetworkListener | null = null;
  const unsubscribe = jest.fn();
  const subscribe = jest.fn((l: NetworkListener) => {
    listener = l;
    return unsubscribe;
  });
  return {
    subscribe,
    unsubscribe,
    emit: (isConnected: boolean | null) => listener?.({ isConnected }),
  };
}

const hung = Symbol('hung');
function settles<T>(p: Promise<T>) {
  return Promise.race([p, new Promise<typeof hung>((r) => setTimeout(() => r(hung), 300))]);
}

describe('watchNetwork', () => {
  test('offline only when NetInfo says not connected; unknown counts as online', () => {
    const net = fakeNetInfo();
    const stop = watchNetwork(net.subscribe);
    expect(net.subscribe).toHaveBeenCalledTimes(1);
    net.emit(false);
    expect(onlineManager.isOnline()).toBe(false);
    net.emit(true);
    expect(onlineManager.isOnline()).toBe(true);
    net.emit(false);
    net.emit(null);
    expect(onlineManager.isOnline()).toBe(true);
    stop();
    expect(net.unsubscribe).toHaveBeenCalledTimes(1);
  });

  test('stopping leaves TanStack online', () => {
    const net = fakeNetInfo();
    const stop = watchNetwork(net.subscribe);
    net.emit(false);
    stop();
    expect(onlineManager.isOnline()).toBe(true);
  });

  test('by default it listens to NetInfo', () => {
    const stop = watchNetwork();
    expect(NetInfo.addEventListener).toHaveBeenCalled();
    stop();
  });
});

test('the app listens to NetInfo while mounted, and stops on unmount', async () => {
  const unsubscribe = jest.fn();
  const listen = jest.mocked(NetInfo.addEventListener);
  listen.mockClear();
  listen.mockReturnValue(unsubscribe);
  const { unmount } = await render(<ApiProviders>{null}</ApiProviders>);
  expect(listen).toHaveBeenCalledTimes(1);
  const listener = listen.mock.calls[0]![0] as unknown as NetworkListener;
  listener({ isConnected: false });
  expect(onlineManager.isOnline()).toBe(false);
  await unmount();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(onlineManager.isOnline()).toBe(true);
});

describe('the query client while offline (P6, P7)', () => {
  const FIFTEEN_MIN = 15 * 60_000;

  test('a refetch that fails offline ends in error, not paused, and refetch() settles', async () => {
    const client = newClient();
    const queryFn = jest.fn().mockRejectedValue(new Error('network'));
    client.setQueryData(['stations'], 'cached');
    const observer = new QueryObserver(client, {
      queryKey: ['stations'],
      queryFn,
      staleTime: FIFTEEN_MIN,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    onlineManager.setOnline(false);
    const result = await settles(observer.refetch());
    expect(result).not.toBe(hung);
    const state = client.getQueryState(['stations']);
    expect(state?.fetchStatus).toBe('idle');
    expect(state?.status).toBe('error');
    expect(state?.data).toBe('cached');
    unsubscribe();
  });

  test('a first load offline fails rather than waiting forever', async () => {
    const client = newClient();
    onlineManager.setOnline(false);
    const result = await settles(
      client.prefetchQuery({
        queryKey: ['first'],
        queryFn: () => Promise.reject(new Error('network')),
      }),
    );
    expect(result).not.toBe(hung);
    expect(client.getQueryState(['first'])?.status).toBe('error');
  });

  test('reconnecting retries a failed refresh, even while its data is fresh', async () => {
    const client = newClient();
    const queryFn = jest.fn().mockRejectedValue(new Error('network'));
    client.setQueryData(['stations'], 'cached');
    const observer = new QueryObserver(client, {
      queryKey: ['stations'],
      queryFn,
      staleTime: FIFTEEN_MIN,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    onlineManager.setOnline(false);
    await settles(observer.refetch());
    expect(queryFn).toHaveBeenCalledTimes(1);
    queryFn.mockResolvedValue('new');
    onlineManager.setOnline(true);
    await settles(new Promise((r) => setTimeout(r, 10)));
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(['stations'])).toBe('new');
    unsubscribe();
  });

  test('reconnecting leaves fresh, successful data alone', async () => {
    const client = newClient();
    const queryFn = jest.fn().mockResolvedValue('new');
    client.setQueryData(['stations'], 'cached');
    const observer = new QueryObserver(client, {
      queryKey: ['stations'],
      queryFn,
      staleTime: FIFTEEN_MIN,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await settles(new Promise((r) => setTimeout(r, 10)));
    expect(queryFn).not.toHaveBeenCalled();
    unsubscribe();
  });
});
