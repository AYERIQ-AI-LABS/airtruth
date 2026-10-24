// The OAQ handshake, cached in D1. The signature it returns is prefix-bound
// and expires in 24 hours, so it is safe to hand to the app; the API key is
// not, and appears only in the handshake URL (never in a log, error or row).
import { z } from 'zod';
import { deleteMeta, getMeta, setMeta } from './db';
import type { Env } from './env';

export const HANDSHAKE_URL =
  'https://us-central1-oaqdms.cloudfunctions.net/brokerData?action=api_session';
/** A session this close to its `Expires` is refreshed, and never handed to a client. */
export const REFRESH_MARGIN_SECONDS = 1800;
/** After a failed handshake, no new attempt for this long. */
export const RETRY_BACKOFF_SECONDS = 60;
/** A handshake that has not finished (headers and body) by then is a failure. */
export const HANDSHAKE_TIMEOUT_MS = 10_000;

const SESSION_KEY = 'session';
const RETRY_AT_KEY = 'session_retry_at';

export interface Session {
  baseUrl: string;
  signature: string;
  /** Unix seconds, from the signature's `Expires=` parameter. */
  expiresAt: number;
}

export class SessionUnavailableError extends Error {
  constructor() {
    super('OAQ session unavailable');
    this.name = 'SessionUnavailableError';
  }
}

const HandshakeSchema = z.object({
  baseUrl: z.url({ protocol: /^https$/ }),
  signature: z.string(),
});

const StoredSessionSchema = HandshakeSchema.extend({ expiresAt: z.number().int() });

type Failure =
  | { reason: 'network' | 'invalid_body' | 'no_expires' | 'expires_too_soon' }
  | {
      reason: 'http';
      status: number;
    };

const toSeconds = (now: Date): number => Math.floor(now.getTime() / 1000);

export function isFresh(session: Session, now: Date): boolean {
  return session.expiresAt - toSeconds(now) > REFRESH_MARGIN_SECONDS;
}

function log(event: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, ...fields }));
}

async function readStored(db: D1Database): Promise<Session | null> {
  const raw = await getMeta(db, SESSION_KEY);
  if (raw == null) return null;
  try {
    const parsed = StoredSessionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function handshake(env: Env, fetchImpl: typeof fetch, now: Date): Promise<Session | Failure> {
  const key = env.OAQ_API_KEY;
  const url = key ? `${HANDSHAKE_URL}&token=${encodeURIComponent(key)}` : HANDSHAKE_URL;
  // A stalled upstream must fail, not hang: the backoff is written only once
  // the attempt settles, so until then every request would start its own.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HANDSHAKE_TIMEOUT_MS);
  let body: unknown;
  try {
    let res: Response;
    try {
      res = await fetchImpl(url, { signal: controller.signal });
    } catch {
      // The runtime's message may contain the URL, and so the key: drop it.
      return { reason: 'network' };
    }
    if (!res.ok) {
      await res.body?.cancel();
      return { reason: 'http', status: res.status };
    }
    try {
      body = await res.json();
    } catch {
      return { reason: 'invalid_body' };
    }
  } finally {
    clearTimeout(timer);
  }
  const parsed = HandshakeSchema.safeParse(body);
  if (!parsed.success) return { reason: 'invalid_body' };
  const expires = new URLSearchParams(parsed.data.signature).get('Expires');
  // A safe integer only: anything the stored-row schema would reject would be
  // re-fetched on every request, with no backoff.
  if (expires == null || !/^\d+$/.test(expires) || !Number.isSafeInteger(Number(expires))) {
    return { reason: 'no_expires' };
  }
  const session: Session = { ...parsed.data, expiresAt: Number(expires) };
  return isFresh(session, now) ? session : { reason: 'expires_too_soon' };
}

/**
 * Forgets the stored session, so the next `getSession` handshakes (still
 * subject to the retry backoff). Used when OAQ refuses the signature on every
 * feed: `GET /v1/session` must stop handing that signature to the app.
 */
export async function clearSession(db: D1Database): Promise<void> {
  await deleteMeta(db, SESSION_KEY);
}

/**
 * The current OAQ session. Serves the stored one while fresh; otherwise
 * handshakes, at most once per backoff window after a failure. While
 * refreshing fails, a stored session is still returned until it expires
 * (callers that hand it to clients check `isFresh` themselves).
 */
export async function getSession(
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<Session> {
  const nowSec = toSeconds(now);
  const stored = await readStored(env.DB);
  if (stored && isFresh(stored, now)) return stored;

  const fallback = (): Session => {
    if (stored && stored.expiresAt > nowSec) return stored;
    throw new SessionUnavailableError();
  };

  const retryAt = Number(await getMeta(env.DB, RETRY_AT_KEY));
  if (nowSec < retryAt) return fallback();

  const result = await handshake(env, fetchImpl, now);
  if ('reason' in result) {
    await setMeta(env.DB, RETRY_AT_KEY, String(nowSec + RETRY_BACKOFF_SECONDS));
    log('session_handshake_failed', result);
    return fallback();
  }
  await setMeta(env.DB, SESSION_KEY, JSON.stringify(result));
  log('session_refreshed', { expiresAt: result.expiresAt });
  return result;
}
