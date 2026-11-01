import { RegistrationSchema } from '@airtruth/aqi';
import { createMMKV } from 'react-native-mmkv';

import { unregisterAlerts } from '../src/alerts/register';
import { HEARTBEAT_MS, syncAlerts, type SyncDeps } from '../src/alerts/sync';
import type { PushToken } from '../src/platform/notifications';
import { SecureStoreUnavailable } from '../src/platform/secureStore';
import { createAlertsStore } from '../src/store/alerts';
import { createPlacesStore } from '../src/store/places';
import { createSettingsStore } from '../src/store/settings';

// Task 19: syncAlerts decides PUT, DELETE or nothing from the stores, and records
// the outcome for Settings (plan D3, D4, D6, D7, D10, D11, D13 and R1-R6).
const WORKER = 'https://worker.test';
const SECRET = 'S'.repeat(43);
const TOKEN = 'ExponentPushToken[one]';
const T0 = Date.parse('2026-10-31T06:00:00Z');

interface Call {
  method: string;
  url: string;
  auth: string | null;
  body: unknown;
}

function setup() {
  let n = 0;
  const kv = createMMKV({ id: `alerts-test-${Math.random()}` });
  const settings = createSettingsStore(kv, {
    newId: () => `install${String(n++).padStart(25, '0')}`,
  });
  const places = createPlacesStore(kv);
  const alerts = createAlertsStore(kv);
  const calls: Call[] = [];
  // Each request takes the next status; a function lets a test hold one open.
  const replies: (number | 'network' | (() => Promise<number>))[] = [];
  const fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      method: init?.method ?? 'GET',
      url,
      auth: headers.get('Authorization'),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    const reply = replies.shift() ?? 204;
    if (reply === 'network') throw new TypeError('Network request failed');
    const status = typeof reply === 'function' ? await reply() : reply;
    return new Response(status === 204 ? null : '{}', { status });
  });
  let clock = T0;
  let token: PushToken = { token: TOKEN };
  let granted = true;
  const secret = { value: SECRET as string | null, unavailable: false };
  const notifications = {
    getPermission: jest.fn(async () => ({ granted, canAskAgain: true })),
    getExpoPushToken: jest.fn(async () => token),
    deleteToken: jest.fn(async () => undefined),
  };
  const deps: SyncDeps = {
    settings,
    places,
    alerts,
    notifications,
    secret: {
      get: async () => {
        if (secret.unavailable) throw new SecureStoreUnavailable();
        secret.value ??= 'N'.repeat(43);
        return secret.value;
      },
      remove: async () => {
        secret.value = null;
      },
    },
    fetch: fetch as unknown as typeof globalThis.fetch,
    workerUrl: WORKER,
    now: () => clock,
    tz: () => 'Asia/Kolkata',
    timeoutMs: 50,
  };
  return {
    deps,
    calls,
    replies,
    notifications,
    secret,
    settings,
    places,
    alerts,
    setToken: (t: PushToken) => {
      token = t;
    },
    setGranted: (g: boolean) => {
      granted = g;
    },
    advance: (ms: number) => {
      clock += ms;
    },
    addPlace: (alertsOn = false) =>
      places
        .getState()
        .add({ kind: 'point', name: 'Home', lat: 28.61394, lon: 77.20905, alerts: alertsOn }),
  };
}

const digestOn = (t: ReturnType<typeof setup>) => t.settings.getState().set('digestEnabled', true);

test('digest on with a place and permission: PUT with Bearer and a schema-valid body', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await expect(syncAlerts(t.deps)).resolves.toBe('registered');
  expect(t.calls).toHaveLength(1);
  const [call] = t.calls;
  expect(call?.method).toBe('PUT');
  expect(call?.url).toBe(`${WORKER}/v1/alerts/${t.settings.getState().installId}`);
  expect(call?.auth).toBe(`Bearer ${SECRET}`);
  const parsed = RegistrationSchema.safeParse(call?.body);
  expect(parsed.success).toBe(true);
  expect(parsed.data).toMatchObject({ pushToken: TOKEN, tz: 'Asia/Kolkata', digestEnabled: true });
  expect(parsed.data?.places[0]).toMatchObject({ lat: 28.614, lon: 77.209 });
  expect(t.alerts.getState()).toMatchObject({ status: 'registered', registered: true, sentAt: T0 });
});

test('a place alert alone, with the digest off, registers too', async () => {
  const t = setup();
  t.addPlace(true);
  await expect(syncAlerts(t.deps)).resolves.toBe('registered');
  expect(t.calls.map((c) => c.method)).toEqual(['PUT']);
});

test('digest on with no place: no request (D2)', async () => {
  const t = setup();
  digestOn(t);
  await expect(syncAlerts(t.deps)).resolves.toBe('skipped');
  expect(t.calls).toHaveLength(0);
  expect(t.alerts.getState().registered).toBe(false);
});

test('removing the last place deletes the registration (Review Focus 2)', async () => {
  const t = setup();
  const home = t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.places.getState().remove(home.key);
  await expect(syncAlerts(t.deps)).resolves.toBe('deleted');
  expect(t.calls.map((c) => c.method)).toEqual(['PUT', 'DELETE']);
  expect(t.alerts.getState().registered).toBe(false);
});

test('nothing enabled and never registered: no request', async () => {
  const t = setup();
  t.addPlace();
  await expect(syncAlerts(t.deps)).resolves.toBe('skipped');
  expect(t.calls).toHaveLength(0);
  expect(t.alerts.getState().status).toBe('off');
});

test('nothing enabled and registered: DELETE, consent cleared, token kept (R6)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.settings.getState().set('digestEnabled', false);
  await expect(syncAlerts(t.deps)).resolves.toBe('deleted');
  const del = t.calls[1];
  expect(del?.method).toBe('DELETE');
  expect(del?.auth).toBe(`Bearer ${SECRET}`);
  expect(t.alerts.getState()).toMatchObject({
    status: 'off',
    registered: false,
    consentAt: null,
    sentBody: null,
    pushToken: TOKEN,
  });
  expect(t.notifications.deleteToken).not.toHaveBeenCalled();
});

test('permission refused while enabled: no request, status permissionOff (R2)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.setGranted(false);
  t.settings.getState().set('digestTime', '08:00');
  await expect(syncAlerts(t.deps)).resolves.toBe('skipped');
  expect(t.calls).toHaveLength(1);
  expect(t.alerts.getState()).toMatchObject({ status: 'permissionOff', registered: true });
});

test('an unchanged body under 7 days sends nothing; after 7 days it is sent again (D4)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.advance(HEARTBEAT_MS - 1);
  await expect(syncAlerts(t.deps)).resolves.toBe('registered');
  expect(t.calls).toHaveLength(1);
  expect(t.notifications.getExpoPushToken).toHaveBeenCalledTimes(1);
  t.advance(1);
  await syncAlerts(t.deps);
  expect(t.calls.map((c) => c.method)).toEqual(['PUT', 'PUT']);
  expect(t.alerts.getState().sentAt).toBe(T0 + HEARTBEAT_MS);
});

test('a changed setting sends a PUT at once', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.settings.getState().set('thresholdBand', 'severe');
  await syncAlerts(t.deps);
  expect(t.calls).toHaveLength(2);
  expect(t.calls[1]?.body).toMatchObject({ thresholdBand: 'severe' });
});

test('a new push token is sent once the cached one is dropped (R1)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.setToken({ token: 'ExponentPushToken[two]' });
  t.alerts.getState().patch({ pushToken: null });
  await syncAlerts(t.deps);
  expect(t.calls[1]?.body).toMatchObject({ pushToken: 'ExponentPushToken[two]' });
  expect(t.alerts.getState().pushToken).toBe('ExponentPushToken[two]');
});

test('token fetch fails offline while registered: status stays registered (R1)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.setToken({ error: 'network' });
  await expect(syncAlerts(t.deps)).resolves.toBe('registered');
  expect(t.alerts.getState().status).toBe('registered');
});

test('a change offline with a cached token sends with the cached token', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.setToken({ error: 'network' });
  t.settings.getState().set('digestTime', '09:15');
  await syncAlerts(t.deps);
  expect(t.calls[1]?.body).toMatchObject({ pushToken: TOKEN, digestTime: '09:15' });
});

test('no cached token and a network error: failed, not unavailable', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  t.setToken({ error: 'network' });
  await expect(syncAlerts(t.deps)).resolves.toBe('failed');
  expect(t.calls).toHaveLength(0);
  expect(t.alerts.getState().status).toBe('failed');
});

test.each(['network', 500, 429] as const)(
  '%s on PUT: failed, and a later off still sends DELETE',
  async (reply) => {
    const t = setup();
    t.addPlace();
    digestOn(t);
    t.replies.push(reply);
    await expect(syncAlerts(t.deps)).resolves.toBe('failed');
    expect(t.alerts.getState()).toMatchObject({ status: 'failed', sentBody: null });
    // The PUT may have landed before the failure, so the server may hold it.
    t.settings.getState().set('digestEnabled', false);
    await expect(syncAlerts(t.deps)).resolves.toBe('deleted');
    expect(t.calls.map((c) => c.method)).toEqual(['PUT', 'DELETE']);
  },
);

test('403 on PUT resets id, secret and alerts (D10)', async () => {
  const t = setup();
  t.addPlace(true);
  digestOn(t);
  const oldId = t.settings.getState().installId;
  await syncAlerts(t.deps);
  t.replies.push(403);
  t.settings.getState().set('digestTime', '06:00');
  await expect(syncAlerts(t.deps)).resolves.toBe('failed');
  expect(t.settings.getState().installId).not.toBe(oldId);
  expect(t.secret.value).toBeNull();
  expect(t.settings.getState().digestEnabled).toBe(false);
  expect(t.places.getState().places.every((p) => !p.alerts)).toBe(true);
  expect(t.alerts.getState()).toMatchObject({
    status: 'reset',
    registered: false,
    consentAt: null,
    sentBody: null,
    pushToken: null,
  });
  expect(t.notifications.deleteToken).toHaveBeenCalled();
  // The reset line stays until alerts are turned on again.
  await syncAlerts(t.deps);
  expect(t.alerts.getState().status).toBe('reset');
});

test('403 on DELETE resets and unregister reports reset (R3)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.replies.push(403);
  await expect(unregisterAlerts(t.deps)).resolves.toBe('reset');
  expect(t.alerts.getState().status).toBe('reset');
});

test('no push on this build: unavailable, skipped', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  t.setToken({ error: 'unavailable' });
  await expect(syncAlerts(t.deps)).resolves.toBe('skipped');
  expect(t.calls).toHaveLength(0);
  expect(t.alerts.getState().status).toBe('unavailable');
});

test('no worker URL: unavailable, skipped', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await expect(syncAlerts({ ...t.deps, workerUrl: null })).resolves.toBe('skipped');
  expect(t.alerts.getState().status).toBe('unavailable');
});

test('no secure storage: noSecureStore, skipped', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  t.secret.unavailable = true;
  await expect(syncAlerts(t.deps)).resolves.toBe('skipped');
  expect(t.calls).toHaveLength(0);
  expect(t.alerts.getState().status).toBe('noSecureStore');
});

test('consentAt is set before the first PUT and kept across syncs (D7, R5)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  t.replies.push(500);
  await syncAlerts(t.deps);
  expect(t.alerts.getState().consentAt).toBe('2026-10-31T06:00:00.000Z');
  t.advance(60_000);
  await syncAlerts(t.deps);
  expect(t.calls.map((c) => (c.body as { consentAt: string }).consentAt)).toEqual([
    '2026-10-31T06:00:00.000Z',
    '2026-10-31T06:00:00.000Z',
  ]);
});

test('calls are serialized and the last state wins (Review Focus 3)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  let release!: () => void;
  t.replies.push(() => new Promise<number>((resolve) => (release = () => resolve(204))));
  const first = syncAlerts(t.deps);
  await new Promise((r) => setTimeout(r, 0));
  t.settings.getState().set('digestEnabled', false);
  const second = syncAlerts(t.deps);
  const third = syncAlerts(t.deps);
  expect(t.calls).toHaveLength(1);
  release();
  await expect(first).resolves.toBe('registered');
  await expect(second).resolves.toBe('deleted');
  await expect(third).resolves.toBe('deleted');
  expect(t.calls.map((c) => c.method)).toEqual(['PUT', 'DELETE']);
});

test('unregister turns alerts off, deletes, and clears the push token (D11, R6)', async () => {
  const t = setup();
  t.addPlace(true);
  digestOn(t);
  await syncAlerts(t.deps);
  await expect(unregisterAlerts(t.deps)).resolves.toBe('deleted');
  expect(t.settings.getState().digestEnabled).toBe(false);
  expect(t.places.getState().places.every((p) => !p.alerts)).toBe(true);
  expect(t.calls.map((c) => c.method)).toEqual(['PUT', 'DELETE']);
  expect(t.notifications.deleteToken).toHaveBeenCalledTimes(1);
  expect(t.alerts.getState().pushToken).toBeNull();
});

test('unregister offline keeps registered and the next sync deletes (Review Focus 1)', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.replies.push('network');
  await expect(unregisterAlerts(t.deps)).resolves.toBe('pending');
  expect(t.alerts.getState()).toMatchObject({ registered: true, status: 'failed' });
  expect(t.notifications.deleteToken).toHaveBeenCalledTimes(1);
  await expect(syncAlerts(t.deps)).resolves.toBe('deleted');
  expect(t.calls.map((c) => c.method)).toEqual(['PUT', 'DELETE', 'DELETE']);
});

test('unregister with nothing on the server makes no request', async () => {
  const t = setup();
  t.addPlace();
  await expect(unregisterAlerts(t.deps)).resolves.toBe('deleted');
  expect(t.calls).toHaveLength(0);
});

// Final review, I1: the token is dropped before the DELETE, so a re-enable that
// syncs meanwhile cannot send the token being deleted.
test('unregister drops the push token before it syncs', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  const order: string[] = [];
  t.notifications.deleteToken.mockImplementation(async () => void order.push('deleteToken'));
  const fetch = t.deps.fetch;
  await unregisterAlerts({
    ...t.deps,
    fetch: async (...args) => {
      order.push('fetch');
      return fetch(...args);
    },
  });
  expect(order).toEqual(['deleteToken', 'fetch']);
});

// Final review, I2: FCM reports its first token through the listener during the
// first enable, which clears the cache; the same token must not PUT again.
test('a refetched token that has not changed sends nothing', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.alerts.getState().patch({ pushToken: null });
  await expect(syncAlerts(t.deps)).resolves.toBe('registered');
  expect(t.calls).toHaveLength(1);
  expect(t.alerts.getState().pushToken).toBe(TOKEN);
});

// Final review, I3: consent recorded for an attempt that never reached the
// server is cleared when alerts go off, so a later PUT records new consent (D7).
test('turning alerts off with nothing on the server clears consentAt', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  t.setToken({ error: 'unavailable' });
  await syncAlerts(t.deps);
  expect(t.alerts.getState().consentAt).not.toBeNull();
  t.settings.getState().set('digestEnabled', false);
  await syncAlerts(t.deps);
  expect(t.alerts.getState().consentAt).toBeNull();
});

// Device check: FCM's getToken waits for a network, and a sync started during
// a flap never settled, so every later sync queued behind it until the app was
// killed. A token request that does not settle is a network failure.
test('a token request that never settles fails the sync, and later syncs still run', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  t.notifications.getExpoPushToken.mockImplementationOnce(
    () => new Promise<PushToken>(() => undefined),
  );
  await expect(syncAlerts(t.deps)).resolves.toBe('failed');
  expect(t.alerts.getState().status).toBe('failed');
  await expect(syncAlerts(t.deps)).resolves.toBe('registered');
  expect(t.calls.map((c) => c.method)).toEqual(['PUT']);
});

test('a permission read that never settles skips the sync instead of blocking it', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  t.notifications.getPermission.mockImplementationOnce(
    () => new Promise<{ granted: boolean; canAskAgain: boolean }>(() => undefined),
  );
  await expect(syncAlerts(t.deps)).resolves.toBe('skipped');
  await expect(syncAlerts(t.deps)).resolves.toBe('registered');
});

test('unregister completes even when dropping the token never settles', async () => {
  const t = setup();
  t.addPlace();
  digestOn(t);
  await syncAlerts(t.deps);
  t.notifications.deleteToken.mockImplementationOnce(() => new Promise<undefined>(() => undefined));
  await expect(unregisterAlerts(t.deps)).resolves.toBe('deleted');
  expect(t.calls.map((c) => c.method)).toEqual(['PUT', 'DELETE']);
});
