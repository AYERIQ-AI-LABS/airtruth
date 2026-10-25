// Delivery through the Expo Push API. Pure I/O: no D1. The caller decides
// what an outcome means for its own state (Task 9, D6 and D7).
import { idTag } from './auth';
import type { Env } from './env';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts at most this many messages per request. */
export const PUSH_CHUNK = 100;
/** A request that has not finished by then fails its chunk. */
export const PUSH_TIMEOUT_MS = 10_000;

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  /** The Android channel the app creates (Task 19). */
  channelId: 'alerts';
  priority: 'default' | 'high';
  /** Seconds Expo may hold the message for an offline phone. */
  ttl: number;
}

export interface OutgoingPush {
  installId: string;
  message: PushMessage;
}

export type PushOutcome =
  { status: 'ok'; ticketId: string } | { status: 'failed' } | { status: 'unregistered' };

interface Ticket {
  status?: unknown;
  id?: unknown;
  details?: { error?: unknown };
}

function log(event: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, ...fields }));
}

const failed = (n: number): PushOutcome[] =>
  Array.from({ length: n }, () => ({ status: 'failed' }));

/** Posts one chunk; one outcome per message, in order. Never throws. */
async function sendChunk(
  chunk: readonly OutgoingPush[],
  env: Env,
  fetchImpl: typeof fetch,
): Promise<PushOutcome[]> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  };
  if (env.EXPO_ACCESS_TOKEN) headers.authorization = `Bearer ${env.EXPO_ACCESS_TOKEN}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
  let tickets: unknown;
  try {
    let res: Response;
    try {
      res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers,
        // Only the message: the install id never leaves the worker.
        body: JSON.stringify(chunk.map((p) => p.message)),
        signal: controller.signal,
      });
    } catch {
      log('push_failed', { reason: controller.signal.aborted ? 'timeout' : 'network' });
      return failed(chunk.length);
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      log('push_failed', { status: res.status });
      return failed(chunk.length);
    }
    try {
      tickets = ((await res.json()) as { data?: unknown }).data;
    } catch {
      log('push_failed', { reason: controller.signal.aborted ? 'timeout' : 'invalid_body' });
      return failed(chunk.length);
    }
  } finally {
    clearTimeout(timer);
  }
  if (!Array.isArray(tickets) || tickets.length !== chunk.length) {
    log('push_failed', { reason: 'invalid_body' });
    return failed(chunk.length);
  }
  const answered = tickets as Ticket[];
  return Promise.all(
    chunk.map(async (push, i): Promise<PushOutcome> => {
      const t = answered[i] ?? {};
      if (t.status === 'ok' && typeof t.id === 'string') return { status: 'ok', ticketId: t.id };
      const error = typeof t.details?.error === 'string' ? t.details.error : 'unknown';
      if (error === 'DeviceNotRegistered') {
        log('push_unregistered', { id: await idTag(push.installId) });
        return { status: 'unregistered' };
      }
      log('push_ticket_error', { error });
      return { status: 'failed' };
    }),
  );
}

/**
 * Sends the pushes in chunks of 100, one request after another, and reports
 * one outcome per push in input order: `ok` with its ticket id (Task 9b
 * checks receipts), `unregistered` (the caller deletes that install), or
 * `failed` (the caller retries next tick). No log carries a token or text.
 */
export async function sendPush(
  pushes: readonly OutgoingPush[],
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<PushOutcome[]> {
  const outcomes: PushOutcome[] = [];
  for (let i = 0; i < pushes.length; i += PUSH_CHUNK) {
    outcomes.push(...(await sendChunk(pushes.slice(i, i + PUSH_CHUNK), env, fetchImpl)));
  }
  return outcomes;
}
