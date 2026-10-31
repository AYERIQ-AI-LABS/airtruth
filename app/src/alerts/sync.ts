// Keeps the worker's copy of this install's alerts in step with the stores
// (Task 19; plan D3, D4, D6, D7, D10, D13, R1-R6). Every trigger calls
// syncAlerts; a sync with nothing new to say sends nothing.
import { WORKER_URL } from '../api/config';
import { notificationsPlatform, type NotificationsPlatform } from '../platform/notifications';
import { deleteInstallSecret, getInstallSecret } from '../platform/secureStore';
import { DEFAULT_ALERTS, useAlerts } from '../store/alerts';
import { usePlaces } from '../store/places';
import { useSettings } from '../store/settings';
import { deleteRegistration, putRegistration, type AlertsApiDeps } from './api';
import { buildRegistration, deviceTimeZone } from './registration';

/** An unchanged registration is sent again after this, since the worker deletes idle ones at 90 days (Task 8, D10). */
export const HEARTBEAT_MS = 7 * 24 * 60 * 60 * 1000;

export type SyncResult = 'registered' | 'deleted' | 'skipped' | 'failed';

export interface SyncDeps {
  settings: typeof useSettings;
  places: typeof usePlaces;
  alerts: typeof useAlerts;
  notifications: Pick<NotificationsPlatform, 'getPermission' | 'getExpoPushToken' | 'deleteToken'>;
  secret: { get(): Promise<string>; remove(): Promise<void> };
  fetch: typeof fetch;
  workerUrl: string | null;
  now: () => number;
  tz: () => string;
  /** How long a call into the OS may take before the sync gives up on it. */
  timeoutMs: number;
}

/**
 * FCM's getToken waits for a network, so a sync started during a flap never
 * settled, and every later sync queued behind it until the app was killed
 * (device check). Each OS call is bounded; past the bound it counts as failed.
 */
const OS_CALL_TIMEOUT_MS = 20_000;

/** `promise`, or `fallback` once it has taken `ms` or rejected. */
export function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

export const defaultSyncDeps: SyncDeps = {
  settings: useSettings,
  places: usePlaces,
  alerts: useAlerts,
  notifications: notificationsPlatform,
  secret: { get: () => getInstallSecret(), remove: () => deleteInstallSecret() },
  fetch: (input, init) => fetch(input, init),
  workerUrl: WORKER_URL,
  now: Date.now,
  tz: () => deviceTimeZone(),
  timeoutMs: OS_CALL_TIMEOUT_MS,
};

/** The digest and every place alert off: Delete my alert registration, and a reset. */
export function turnAlertsOff(stores: Pick<SyncDeps, 'settings' | 'places'>): void {
  stores.settings.getState().set('digestEnabled', false);
  for (const place of stores.places.getState().places) {
    if (place.alerts) stores.places.getState().toggleAlerts(place.key);
  }
}

// A 403: the server holds this id under another secret, for example after the
// Keystore lost ours. A new id and secret, alerts off, and the FCM token
// dropped (D10, R3). The orphaned row keeps the same Expo push token, which is
// stable per installation, so once alerts are back on it reaches this phone
// again until it idles out; only the worker can purge it (Task 8, D11).
async function reset(deps: SyncDeps): Promise<'failed'> {
  await deps.secret.remove();
  deps.settings.getState().resetInstallId();
  turnAlertsOff(deps);
  deps.alerts.getState().patch({ ...DEFAULT_ALERTS, status: 'reset' });
  void within(deps.notifications.deleteToken(), deps.timeoutMs, undefined);
  return 'failed';
}

async function secretOf(deps: SyncDeps): Promise<string | null> {
  try {
    return await deps.secret.get();
  } catch {
    deps.alerts.getState().patch({ status: 'noSecureStore' });
    return null;
  }
}

async function remove(deps: SyncDeps, api: AlertsApiDeps): Promise<SyncResult> {
  const secret = await secretOf(deps);
  if (secret === null) return 'skipped';
  const result = await deleteRegistration(api, deps.settings.getState().installId, secret);
  if (result === 'forbidden') return reset(deps);
  if (result === 'failed') {
    deps.alerts.getState().patch({ status: 'failed' });
    return 'failed';
  }
  deps.alerts.getState().patch({
    status: 'off',
    registered: false,
    consentAt: null,
    sentBody: null,
    sentAt: null,
  });
  return 'deleted';
}

async function runSync(deps: SyncDeps): Promise<SyncResult> {
  const settings = deps.settings.getState();
  const places = deps.places.getState().places;
  const alerts = deps.alerts.getState();
  const patch = alerts.patch;
  const enabled = settings.digestEnabled || places.some((p) => p.alerts);
  // With no place, the digest would only ever say "no reading" (D2, owner).
  const deliverable = enabled && places.length > 0;

  if (!deliverable) {
    if (alerts.registered && deps.workerUrl !== null) {
      return remove(deps, { fetch: deps.fetch, workerUrl: deps.workerUrl });
    }
    // Consent given for an attempt that never reached the server lapses with
    // it (D7). The reset line stays until alerts are turned on again.
    patch({ consentAt: null, ...(alerts.status === 'reset' ? {} : { status: 'off' }) });
    return 'skipped';
  }

  const permission = await within(deps.notifications.getPermission(), deps.timeoutMs, null);
  // An answer that never came says nothing about the permission; try again later.
  if (permission === null) return 'skipped';
  if (!permission.granted) {
    patch({ status: 'permissionOff' });
    return 'skipped';
  }
  if (deps.workerUrl === null) {
    patch({ status: 'unavailable' });
    return 'skipped';
  }
  const api = { fetch: deps.fetch, workerUrl: deps.workerUrl };
  const secret = await secretOf(deps);
  if (secret === null) return 'skipped';

  // Saved before anything is sent, so a retried PUT carries the same consent (R5).
  const consentAt = alerts.consentAt ?? new Date(deps.now()).toISOString();
  if (alerts.consentAt === null) patch({ consentAt });
  const build = (token: string) => buildRegistration(settings, places, deps.tz(), consentAt, token);

  // Asking Expo for the token needs the network, so the cached one decides
  // whether anything changed (R1).
  let token = alerts.pushToken;
  const fresh = alerts.sentAt !== null && deps.now() - alerts.sentAt < HEARTBEAT_MS;
  const unchanged = (t: string) =>
    alerts.registered && fresh && JSON.stringify(build(t)) === alerts.sentBody;
  const upToDate = (): 'registered' => {
    if (alerts.status !== 'registered') patch({ status: 'registered' });
    return 'registered';
  };
  if (token !== null && unchanged(token)) return upToDate();
  const fetched = await within(deps.notifications.getExpoPushToken(), deps.timeoutMs, {
    error: 'network',
  } as const);
  if ('token' in fetched) {
    token = fetched.token;
    patch({ pushToken: token });
    // FCM reports its first token through the listener, which clears the
    // cache; the same token is not worth another PUT (final review, I2).
    if (unchanged(token)) return upToDate();
  } else if (fetched.error === 'unavailable') {
    patch({ status: 'unavailable' });
    return 'skipped';
  }
  if (token === null) {
    patch({ status: 'failed' });
    return 'failed';
  }

  const body = build(token);
  // The PUT may land even if its answer is lost, so a later "off" must DELETE.
  patch({ registered: true });
  const result = await putRegistration(api, settings.installId, secret, body);
  if (result === 'forbidden') return reset(deps);
  if (result === 'failed') {
    patch({ status: 'failed' });
    return 'failed';
  }
  patch({ status: 'registered', sentBody: JSON.stringify(body), sentAt: deps.now() });
  return 'registered';
}

async function safeRun(deps: SyncDeps): Promise<SyncResult> {
  try {
    return await runSync(deps);
  } catch {
    deps.alerts.getState().patch({ status: 'failed' });
    return 'failed';
  }
}

// One sync at a time; calls made meanwhile share one more run with the
// stores as they are then, so the last state wins (D13).
let current: Promise<SyncResult> | null = null;
let queued: Promise<SyncResult> | null = null;

function start(deps: SyncDeps): Promise<SyncResult> {
  const run = safeRun(deps).finally(() => {
    if (current === run) current = null;
  });
  current = run;
  return run;
}

export function syncAlerts(deps: SyncDeps = defaultSyncDeps): Promise<SyncResult> {
  if (queued) return queued;
  if (!current) return start(deps);
  queued = current.then(() => {
    queued = null;
    return start(deps);
  });
  return queued;
}
