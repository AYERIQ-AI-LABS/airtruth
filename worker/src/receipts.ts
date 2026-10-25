// Expo push receipts (R3): the delivery outcome of each accepted push, read
// on a later cron tick. A DeviceNotRegistered receipt removes the install.
import { idTag } from './auth';
import type { Env } from './env';
import { log } from './log';
import { metric } from './metrics';

export const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
/** Expo's advice: check about 15 minutes after sending. */
export const RECEIPT_DELAY_SECONDS = 900;
/** Expo deletes receipts after 24 hours. */
export const RECEIPT_MAX_AGE_SECONDS = 86_400;
/** Expo's limit of ids per getReceipts request. */
export const RECEIPT_BATCH = 1000;
export const RECEIPT_TIMEOUT_MS = 10_000;

/** Records one accepted push's ticket, as a statement for the scheduler's page batch. */
export function ticketStatement(
  db: D1Database,
  ticketId: string,
  installId: string,
  createdAt: Date,
): D1PreparedStatement {
  return db
    .prepare(
      'INSERT OR IGNORE INTO push_tickets (ticket_id, install_id, created_at) VALUES (?, ?, ?)',
    )
    .bind(ticketId, installId, createdAt.toISOString());
}

interface Receipt {
  status?: string;
  details?: { error?: unknown };
}

/** The receipts Expo has so far, or null when the request failed. Never throws. */
async function fetchReceipts(
  ids: string[],
  env: Env,
  fetchImpl: typeof fetch,
): Promise<Record<string, Receipt> | null> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  };
  if (env.EXPO_ACCESS_TOKEN) headers.authorization = `Bearer ${env.EXPO_ACCESS_TOKEN}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RECEIPT_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetchImpl(EXPO_RECEIPTS_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ids }),
        signal: controller.signal,
      });
    } catch {
      log('push_receipts_failed', { reason: controller.signal.aborted ? 'timeout' : 'network' });
      return null;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      log('push_receipts_failed', { status: res.status });
      return null;
    }
    let body: { data?: unknown; errors?: unknown };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      log('push_receipts_failed', {
        reason: controller.signal.aborted ? 'timeout' : 'invalid_body',
      });
      return null;
    }
    if (body.data === null || typeof body.data !== 'object' || Array.isArray(body.data)) {
      // A request-level error (such as PUSH_TOO_MANY_RECEIPTS) comes as a 200 with `errors`.
      log('push_receipts_failed', {
        reason: body.errors === undefined ? 'invalid_body' : 'errors',
      });
      return null;
    }
    return body.data as Record<string, Receipt>;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads the receipts of up to 1,000 tickets that are at least 15 minutes old,
 * oldest first, and settles them in one batch: an ok receipt drops its
 * ticket; DeviceNotRegistered removes the install unless it re-registered
 * after the push; another error is logged by code. A ticket without a receipt
 * waits until Expo would have dropped it (24 h). When the request fails, the
 * tickets wait for the next tick.
 */
export async function checkReceipts(
  env: Env,
  now: Date,
  fetchImpl: typeof fetch = fetch,
): Promise<{ checked: number; failed: number; unregistered: number }> {
  const db = env.DB;
  const dueIso = new Date(now.getTime() - RECEIPT_DELAY_SECONDS * 1000).toISOString();
  const expiredIso = new Date(now.getTime() - RECEIPT_MAX_AGE_SECONDS * 1000).toISOString();
  const rows = (
    await db
      .prepare(
        'SELECT ticket_id, install_id, created_at FROM push_tickets WHERE created_at <= ? ORDER BY created_at, ticket_id LIMIT ?',
      )
      .bind(dueIso, RECEIPT_BATCH)
      .all<{ ticket_id: string; install_id: string; created_at: string }>()
  ).results;
  if (rows.length === 0) return { checked: 0, failed: 0, unregistered: 0 };

  const dropExpired = db.prepare('DELETE FROM push_tickets WHERE created_at <= ?').bind(expiredIso);
  const receipts = await fetchReceipts(
    rows.map((r) => r.ticket_id),
    env,
    fetchImpl,
  );
  if (receipts === null) {
    await dropExpired.run();
    return { checked: 0, failed: 0, unregistered: 0 };
  }

  const statements: D1PreparedStatement[] = [];
  const dropTicket = (id: string) =>
    statements.push(db.prepare('DELETE FROM push_tickets WHERE ticket_id = ?').bind(id));
  const errors = new Map<string, number>();
  const removals: { index: number; installId: string }[] = [];
  let missing = 0;
  for (const row of rows) {
    const value: unknown = receipts[row.ticket_id];
    // Anything but an object counts as no receipt yet, so one malformed value
    // can never stall the oldest-first window.
    const r = typeof value === 'object' && value !== null ? (value as Receipt) : undefined;
    if (r === undefined) {
      if (row.created_at <= expiredIso) {
        missing++;
        dropTicket(row.ticket_id);
      }
      continue;
    }
    dropTicket(row.ticket_id);
    if (r.status === 'ok') continue;
    const error = typeof r.details?.error === 'string' ? r.details.error : 'unknown';
    errors.set(error, (errors.get(error) ?? 0) + 1);
    if (error === 'DeviceNotRegistered') {
      // Only when the install has not re-registered since the push: a PUT
      // after it (perhaps with a new token) means the app is alive.
      statements.push(
        db
          .prepare(
            'DELETE FROM place_state WHERE install_id IN (SELECT install_id FROM registrations WHERE install_id = ? AND updated_at <= ?)',
          )
          .bind(row.install_id, row.created_at),
        db
          .prepare('DELETE FROM registrations WHERE install_id = ? AND updated_at <= ?')
          .bind(row.install_id, row.created_at),
      );
      removals.push({ index: statements.length - 1, installId: row.install_id });
    } else {
      log('push_receipt_error', { error });
    }
  }
  const results = statements.length > 0 ? await db.batch(statements) : [];
  let unregistered = 0;
  for (const { index, installId } of removals) {
    if ((results[index]?.meta.changes ?? 0) === 0) continue;
    unregistered++;
    log('push_receipt_unregistered', { id: await idTag(installId) });
  }
  if (missing > 0) {
    log('push_receipts_missing', { count: missing });
    metric(env, 'push_fail', { reason: 'receipt_missing' }, missing);
  }
  for (const [reason, n] of errors) metric(env, 'push_fail', { reason }, n);
  const failed = [...errors].reduce(
    (sum, [code, n]) => sum + (code === 'DeviceNotRegistered' ? 0 : n),
    0,
  );
  return { checked: rows.length, failed, unregistered };
}
