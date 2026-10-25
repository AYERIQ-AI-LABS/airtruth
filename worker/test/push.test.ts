import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Env } from '../src/env';
import {
  EXPO_PUSH_URL,
  PUSH_TIMEOUT_MS,
  sendPush,
  type OutgoingPush,
  type PushMessage,
} from '../src/push';
import { expoServer, fetchMock } from './fixtures';

// sendPush must not touch D1: this DB throws on any use.
const noDb = new Proxy(
  {},
  {
    get() {
      throw new Error('sendPush touched D1');
    },
  },
) as D1Database;
const e: Env = { DB: noDb };

const message = (i: number): PushMessage => ({
  to: `ExponentPushToken[token${i}]`,
  title: 'Morning air quality',
  body: `Severe at Home ${i}: 412.`,
  data: { type: 'digest', placeKey: 'home' },
  channelId: 'alerts',
  priority: 'default',
  ttl: 3600,
});
const pushes = (n: number): OutgoingPush[] =>
  Array.from({ length: n }, (_, i) => ({
    installId: `install-${i}-0000000000`,
    message: message(i),
  }));

let logs: string[];
beforeEach(() => {
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('sendPush', () => {
  test('posts the messages as a JSON array to Expo, without the install id', async () => {
    const f = expoServer();
    const out = await sendPush(pushes(2), e, f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]?.[0]).toBe(EXPO_PUSH_URL);
    expect(f.requests[0]?.headers.get('content-type')).toBe('application/json');
    expect(f.requests[0]?.body).toEqual([message(0), message(1)]);
    expect(JSON.stringify(f.requests)).not.toContain('install-');
    expect(out).toEqual([
      { status: 'ok', ticketId: 't0' },
      { status: 'ok', ticketId: 't1' },
    ]);
  });

  test('101 messages go in two requests of 100 and 1, outcomes in order', async () => {
    const f = expoServer();
    const out = await sendPush(pushes(101), e, f);
    expect(f.requests.map((r) => r.body.length)).toEqual([100, 1]);
    expect(out).toHaveLength(101);
    expect(out[100]).toEqual({ status: 'ok', ticketId: 't100' });
  });

  test('DeviceNotRegistered is reported as unregistered, and ok tickets carry their ids', async () => {
    const f = expoServer((_m, i) =>
      i === 1
        ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }
        : { status: 'ok', id: `t${i}` },
    );
    expect(await sendPush(pushes(3), e, f)).toEqual([
      { status: 'ok', ticketId: 't0' },
      { status: 'unregistered' },
      { status: 'ok', ticketId: 't2' },
    ]);
    const line = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l.event === 'push_unregistered');
    expect(line?.id).toMatch(/^[0-9a-f]{8}$/);
  });

  test('another ticket error is failed and logged by code', async () => {
    const f = expoServer(() => ({
      status: 'error',
      message: 'big',
      details: { error: 'MessageTooBig' },
    }));
    expect(await sendPush(pushes(1), e, f)).toEqual([{ status: 'failed' }]);
    expect(logs.map((l) => JSON.parse(l) as Record<string, unknown>)).toContainEqual({
      event: 'push_ticket_error',
      error: 'MessageTooBig',
    });
  });

  test('a 500 or a thrown fetch fails the whole chunk and logs it', async () => {
    expect(await sendPush(pushes(2), e, expoServer(undefined, 500))).toEqual([
      { status: 'failed' },
      { status: 'failed' },
    ]);
    const thrown = fetchMock(() => Promise.reject(new TypeError('network down')));
    expect(await sendPush(pushes(1), e, thrown)).toEqual([{ status: 'failed' }]);
    const events = logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(events).toContainEqual({ event: 'push_failed', status: 500 });
    expect(events).toContainEqual({ event: 'push_failed', reason: 'network' });
  });

  test('a stalled request is aborted after PUSH_TIMEOUT_MS', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stalled = fetchMock(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    const pending = sendPush(pushes(1), e, stalled);
    await vi.waitFor(() => {
      expect(stalled).toHaveBeenCalledTimes(1);
    });
    await vi.advanceTimersByTimeAsync(PUSH_TIMEOUT_MS);
    expect(await pending).toEqual([{ status: 'failed' }]);
    expect(logs.map((l) => JSON.parse(l) as Record<string, unknown>)).toContainEqual({
      event: 'push_failed',
      reason: 'timeout',
    });
  });

  test('Authorization is sent only when EXPO_ACCESS_TOKEN is set, and the token is never logged', async () => {
    const without = expoServer();
    await sendPush(pushes(1), e, without);
    expect(without.requests[0]?.headers.get('authorization')).toBeNull();
    const withToken = expoServer(undefined, 500);
    await sendPush(pushes(1), { ...e, EXPO_ACCESS_TOKEN: 'expo-secret-token' }, withToken);
    expect(withToken.requests[0]?.headers.get('authorization')).toBe('Bearer expo-secret-token');
    expect(logs.join('\n')).not.toContain('expo-secret-token');
  });

  test('logs carry no token, title, body or place name', async () => {
    const f = expoServer((_m, i) =>
      i === 0
        ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }
        : { status: 'error', message: 'x', details: { error: 'MessageTooBig' } },
    );
    await sendPush(pushes(2), e, f);
    await sendPush(pushes(1), e, expoServer(undefined, 503));
    expect(logs.length).toBeGreaterThanOrEqual(3);
    for (const line of logs) {
      for (const secret of [
        'ExponentPushToken',
        'Morning air quality',
        'Severe at Home',
        'install-',
      ]) {
        expect(line).not.toContain(secret);
      }
    }
  });

  test('no pushes means no request', async () => {
    const f = expoServer();
    expect(await sendPush([], e, f)).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });
});

// Keep the real env import used, so the test file runs in workerd like the others.
void env;
