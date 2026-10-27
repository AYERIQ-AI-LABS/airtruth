// The OAQ signature: from the worker when it has one, else from the keyless
// handshake, cached in the store until 30 minutes before it expires.
import { z } from 'zod';

import {
  HANDSHAKE_URL,
  REFRESH_BACKOFF_MS,
  REFRESH_MARGIN_SECONDS,
  SESSION_TIMEOUT_MS,
} from './config';
import type { ApiDeps, KeyValueStore } from './deps';
import { ApiError } from './errors';

export interface Session {
  baseUrl: string;
  signature: string;
  /** Unix seconds, from the signature's `Expires=` parameter. */
  expiresAt: number;
}

/** The MMKV key of the cached OAQ session (Task 11). */
export const SESSION_KEY = 'session';

const HandshakeSchema = z.object({
  baseUrl: z.url({ protocol: /^https$/ }),
  signature: z.string(),
});
const SessionSchema = HandshakeSchema.extend({ expiresAt: z.number().int() });

/** One refresh at a time per store: five feeds refused at once cause one handshake. */
const inflight = new WeakMap<KeyValueStore, Promise<Session>>();
/** When the last refresh failed, per store, so an outage does not stall every fetch. */
const failedAt = new WeakMap<KeyValueStore, number>();

const toSeconds = (ms: number): number => Math.floor(ms / 1000);

function isFresh(s: Session, nowMs: number): boolean {
  return s.expiresAt - toSeconds(nowMs) > REFRESH_MARGIN_SECONDS;
}

function readStored(store: KeyValueStore): Session | null {
  const raw = store.getString(SESSION_KEY);
  if (raw == null) return null;
  try {
    const parsed = SessionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The JSON body of a 2xx answer, or null on any failure, including the timeout. */
async function getJson(deps: ApiDeps, url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SESSION_TIMEOUT_MS);
  try {
    const res = await deps.fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fromWorker(deps: ApiDeps): Promise<Session | null> {
  if (deps.workerUrl == null) return null;
  const parsed = SessionSchema.safeParse(await getJson(deps, `${deps.workerUrl}/v1/session`));
  return parsed.success && isFresh(parsed.data, deps.now()) ? parsed.data : null;
}

async function fromHandshake(deps: ApiDeps): Promise<Session | null> {
  const parsed = HandshakeSchema.safeParse(await getJson(deps, HANDSHAKE_URL));
  if (!parsed.success) return null;
  // The worker's rule: digits only, and a safe integer.
  const expires = new URLSearchParams(parsed.data.signature).get('Expires');
  if (expires == null || !/^\d+$/.test(expires) || !Number.isSafeInteger(Number(expires))) {
    return null;
  }
  const session: Session = { ...parsed.data, expiresAt: Number(expires) };
  return isFresh(session, deps.now()) ? session : null;
}

async function refresh(
  deps: ApiDeps,
  stored: Session | null,
  rejected: string | undefined,
): Promise<Session> {
  let session = await fromWorker(deps);
  // The worker's cache (or the phone's HTTP cache) may still hold the
  // signature OAQ just refused; take the direct handshake instead.
  if (session != null && rejected != null && session.signature === rejected) session = null;
  session ??= await fromHandshake(deps);
  if (session != null) {
    deps.store.set(SESSION_KEY, JSON.stringify(session));
    failedAt.delete(deps.store);
    return session;
  }
  failedAt.set(deps.store, deps.now());
  // Refreshing failed: a stored session still inside its validity serves,
  // unless it is the one OAQ refused.
  if (stored != null && stored.signature !== rejected && stored.expiresAt > toSeconds(deps.now())) {
    return stored;
  }
  throw new ApiError(0, 'no session');
}

/**
 * The current OAQ session. `rejected` is a signature that just drew a 403:
 * if the stored one is still that signature it is refreshed; if it already
 * differs, another call refreshed it and it is returned as is.
 */
export async function getSignature(deps: ApiDeps, rejected?: string): Promise<Session> {
  const stored = readStored(deps.store);
  const usable = stored != null && (rejected == null || stored.signature !== rejected);
  if (usable && isFresh(stored, deps.now())) return stored;
  // Inside its last 30 minutes, a stored session still serves while a recent
  // refresh failed: without this, an OAQ outage costs every fetch 20 s of
  // timeouts before it falls back to the same session.
  const lastFailure = failedAt.get(deps.store);
  if (
    usable &&
    stored.expiresAt > toSeconds(deps.now()) &&
    lastFailure != null &&
    deps.now() - lastFailure < REFRESH_BACKOFF_MS
  ) {
    return stored;
  }
  const running = inflight.get(deps.store);
  if (running) return running;
  const next = refresh(deps, stored, rejected).finally(() => inflight.delete(deps.store));
  inflight.set(deps.store, next);
  return next;
}
