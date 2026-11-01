import { RegistrationSchema } from '@airtruth/aqi';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { upsertRegistration } from '../src/db';
import type { Env } from '../src/env';
import { checkReceipts, EXPO_RECEIPTS_URL, RECEIPT_BATCH, ticketStatement } from '../src/receipts';
import { fetchMock, metricsSpy, PUSH_TOKEN, rawRegistration, receiptsServer } from './fixtures';

const db = env.DB;
const e: Env = { DB: db };
const NOW = new Date('2026-10-25T08:00:00Z');
const MIN = 60_000;
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MIN);
const A = 'install-a000000000';
const B = 'install-b000000000';
const DEAD = {
  status: 'error',
  message: 'gone',
  details: { error: 'DeviceNotRegistered' },
} as const;

async function register(id: string, at: Date) {
  // Each install its own token: a save deletes other installs with the same one.
  const reg = RegistrationSchema.parse(rawRegistration({ pushToken: `ExponentPushToken[${id}]` }));
  expect(await upsertRegistration(db, id, `hash-${id}`, reg, at)).toBe('saved');
  await db
    .prepare(
      "INSERT OR IGNORE INTO place_state (install_id, place_key, last_band, armed) VALUES (?, 'home', 3, 1)",
    )
    .bind(id)
    .run();
}
const ticket = (id: string, installId: string, createdAt: Date) =>
  ticketStatement(db, id, installId, createdAt).run();
const tickets = async () =>
  (
    await db
      .prepare('SELECT ticket_id FROM push_tickets ORDER BY ticket_id')
      .all<{ ticket_id: string }>()
  ).results.map((r) => r.ticket_id);
const count = async (table: 'registrations' | 'place_state', installId: string) =>
  (
    await db
      .prepare(`SELECT count(*) AS n FROM ${table} WHERE install_id = ?`)
      .bind(installId)
      .first<{ n: number }>()
  )?.n;

let logs: string[];
beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM registrations'),
    db.prepare('DELETE FROM place_state'),
    db.prepare('DELETE FROM push_tickets'),
  ]);
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});
const logged = (event: string) =>
  logs.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === event);

test('tickets younger than 15 minutes are not checked', async () => {
  await ticket('t1', A, ago(14));
  const f = receiptsServer();
  expect(await checkReceipts(e, NOW, f)).toEqual({ checked: 0, failed: 0, unregistered: 0 });
  expect(f).not.toHaveBeenCalled();
  expect(await tickets()).toEqual(['t1']);
});

test('ok receipts delete their tickets', async () => {
  await ticket('t1', A, ago(15));
  await ticket('t2', A, ago(30));
  const f = receiptsServer();
  expect(await checkReceipts(e, NOW, f)).toMatchObject({ checked: 2 });
  expect(f).toHaveBeenCalledTimes(1);
  const [url, init] = f.mock.calls[0]!;
  expect(url).toBe(EXPO_RECEIPTS_URL);
  expect(init?.method).toBe('POST');
  expect([...f.requests[0]!].sort()).toEqual(['t1', 't2']);
  expect(await tickets()).toEqual([]);
});

test('a DeviceNotRegistered receipt deletes the registration, its place_state and the ticket, and counts push_fail', async () => {
  await register(A, ago(60));
  await register(B, ago(60));
  await ticket('t1', A, ago(20));
  await ticket('t2', B, ago(20));
  const m = metricsSpy();
  const f = receiptsServer((id) => (id === 't1' ? DEAD : { status: 'ok' }));
  expect(await checkReceipts({ ...e, METRICS: m.binding }, NOW, f)).toEqual({
    checked: 2,
    failed: 0,
    unregistered: 1,
  });
  expect(await count('registrations', A)).toBe(0);
  expect(await count('place_state', A)).toBe(0);
  expect(await count('registrations', B)).toBe(1);
  expect(await count('place_state', B)).toBe(1);
  expect(await tickets()).toEqual([]);
  // The same reason the send path uses for an unregistered ticket.
  expect(m.points).toEqual([
    { indexes: ['push_fail'], blobs: ['', '', '', 'DeviceNotRegistered'], doubles: [1, 0] },
  ]);
  expect(logged('push_receipt_unregistered')).toHaveLength(1);
});

test('a DeviceNotRegistered receipt does not delete a registration updated after the push', async () => {
  await register(A, ago(60));
  await ticket('t1', A, ago(20));
  // The app re-registered a minute after the push, perhaps with a new token.
  await register(A, ago(19));
  const f = receiptsServer(() => DEAD);
  expect(await checkReceipts(e, NOW, f)).toMatchObject({ unregistered: 0 });
  expect(await count('registrations', A)).toBe(1);
  expect(await count('place_state', A)).toBe(1);
  expect(await tickets()).toEqual([]);
});

test('another receipt error is logged by code and its ticket deleted', async () => {
  await register(A, ago(60));
  await ticket('t1', A, ago(20));
  const m = metricsSpy();
  const f = receiptsServer(() => ({
    status: 'error',
    message: 'too big',
    details: { error: 'MessageTooBig' },
  }));
  expect(await checkReceipts({ ...e, METRICS: m.binding }, NOW, f)).toEqual({
    checked: 1,
    failed: 1,
    unregistered: 0,
  });
  expect(logged('push_receipt_error')).toEqual([
    { event: 'push_receipt_error', error: 'MessageTooBig' },
  ]);
  expect(await tickets()).toEqual([]);
  expect(await count('registrations', A)).toBe(1);
  expect(m.points).toEqual([
    { indexes: ['push_fail'], blobs: ['', '', '', 'MessageTooBig'], doubles: [1, 0] },
  ]);
});

test('a ticket with no receipt is kept until 24 hours, then purged and counted', async () => {
  await ticket('young', A, ago(60));
  await ticket('old', A, ago(24 * 60));
  const m = metricsSpy();
  await checkReceipts(
    { ...e, METRICS: m.binding },
    NOW,
    receiptsServer(() => undefined),
  );
  expect(await tickets()).toEqual(['young']);
  expect(logged('push_receipts_missing')).toEqual([{ event: 'push_receipts_missing', count: 1 }]);
  expect(m.points).toEqual([
    { indexes: ['push_fail'], blobs: ['', '', '', 'receipt_missing'], doubles: [1, 0] },
  ]);
});

test('a failed getReceipts request keeps the tickets for the next tick', async () => {
  await ticket('young', A, ago(60));
  await ticket('old', A, ago(25 * 60));
  await checkReceipts(e, NOW, receiptsServer(undefined, 500));
  // Past 24 hours Expo has dropped the receipt anyway.
  expect(await tickets()).toEqual(['young']);
  expect(logged('push_receipts_failed')).toEqual([{ event: 'push_receipts_failed', status: 500 }]);
  await checkReceipts(
    e,
    NOW,
    fetchMock(() => Promise.reject(new Error('offline'))),
  );
  expect(await tickets()).toEqual(['young']);
  expect(logged('push_receipts_failed')).toHaveLength(2);
});

test('a 200 with request-level errors keeps the tickets and logs push_receipts_failed', async () => {
  await ticket('t1', A, ago(60));
  const f = fetchMock(() =>
    Promise.resolve(Response.json({ errors: [{ code: 'PUSH_TOO_MANY_RECEIPTS', message: 'x' }] })),
  );
  await checkReceipts(e, NOW, f);
  expect(await tickets()).toEqual(['t1']);
  expect(logged('push_receipts_failed')).toEqual([
    { event: 'push_receipts_failed', reason: 'errors' },
  ]);
});

test('at most 1000 ids per request, oldest first', async () => {
  // t0000 is the oldest, t1000 the newest.
  await db.batch(
    Array.from({ length: RECEIPT_BATCH + 1 }, (_, i) =>
      ticketStatement(db, `t${String(i).padStart(4, '0')}`, A, ago(60 + RECEIPT_BATCH - i)),
    ),
  );
  const f = receiptsServer();
  await checkReceipts(e, NOW, f);
  expect(f.requests[0]).toHaveLength(RECEIPT_BATCH);
  expect(await tickets()).toEqual([`t${RECEIPT_BATCH}`]);
});

test('the bearer is sent only when EXPO_ACCESS_TOKEN is set', async () => {
  await ticket('t1', A, ago(60));
  const without = receiptsServer();
  await checkReceipts(e, NOW, without);
  expect(new Headers(without.mock.calls[0]![1]?.headers).has('authorization')).toBe(false);
  await ticket('t2', A, ago(60));
  const withToken = receiptsServer();
  await checkReceipts({ ...e, EXPO_ACCESS_TOKEN: 'secret-token' }, NOW, withToken);
  expect(new Headers(withToken.mock.calls[0]![1]?.headers).get('authorization')).toBe(
    'Bearer secret-token',
  );
});

test('logs carry no ticket id, token or install id', async () => {
  await register(A, ago(60));
  await ticket('ticket-secret-1', A, ago(20));
  await ticket('ticket-secret-2', A, ago(20));
  await checkReceipts(
    { ...e, EXPO_ACCESS_TOKEN: 'secret-token' },
    NOW,
    receiptsServer((id) =>
      id === 'ticket-secret-1'
        ? DEAD
        : { status: 'error', details: { error: 'MessageRateExceeded' } },
    ),
  );
  expect(logs.length).toBeGreaterThan(0);
  for (const line of logs) {
    for (const secret of ['ticket-secret', PUSH_TOKEN, A, 'secret-token']) {
      expect(line).not.toContain(secret);
    }
  }
});

test('a malformed receipt value is treated as no receipt and does not stall the others', async () => {
  await ticket('bad', A, ago(60));
  await ticket('good', A, ago(30));
  const f = fetchMock(() =>
    Promise.resolve(Response.json({ data: { bad: null, good: { status: 'ok' } } })),
  );
  expect(await checkReceipts(e, NOW, f)).toMatchObject({ checked: 2 });
  expect(await tickets()).toEqual(['bad']);
});
