import { RegistrationSchema } from '@airtruth/aqi';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  deleteIdleRegistrations,
  deleteRegistration,
  getSecretHash,
  listRegistrations,
  upsertRegistration,
} from '../src/db';
import { INSTALL_ID, NOW_IST, PUSH_TOKEN, rawRegistration } from './fixtures';

const db = env.DB;
const now = new Date(NOW_IST);
const reg = (overrides: Record<string, unknown> = {}) =>
  RegistrationSchema.parse(rawRegistration(overrides));
const DAY = 86_400_000;

let logs: string[];
beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM registrations'),
    db.prepare('DELETE FROM place_state'),
    db.prepare('DELETE FROM meta'),
  ]);
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const placeState = async (installId = INSTALL_ID) =>
  (
    await db
      .prepare('SELECT place_key FROM place_state WHERE install_id = ? ORDER BY place_key')
      .bind(installId)
      .all<{ place_key: string }>()
  ).results.map((r) => r.place_key);
const addPlaceState = (key: string, installId = INSTALL_ID) =>
  db
    .prepare(
      'INSERT INTO place_state (install_id, place_key, last_band, armed) VALUES (?, ?, 4, 0)',
    )
    .bind(installId, key)
    .run();

describe('registration storage', () => {
  test('migration adds secret_hash and consent_at', async () => {
    const cols = (
      await db.prepare('PRAGMA table_info(registrations)').all<{ name: string; notnull: number }>()
    ).results;
    for (const name of ['secret_hash', 'consent_at']) {
      expect(cols.find((c) => c.name === name)?.notnull).toBe(1);
    }
  });

  test('the first upsert stores the hash, places and the band index', async () => {
    expect(await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now)).toBe('saved');
    expect(await getSecretHash(db, INSTALL_ID)).toBe('hash-a');
    const { rows } = await listRegistrations(db);
    expect(rows).toEqual([
      {
        installId: INSTALL_ID,
        pushToken: PUSH_TOKEN,
        tz: 'Asia/Kolkata',
        digestTime: '07:30',
        digestEnabled: true,
        thresholdIndex: 4,
        places: reg().places,
        consentAt: '2026-10-24T12:00:00.000Z',
        lastDigestDate: null,
        updatedAt: now.toISOString(),
      },
    ]);
    expect(rows[0]?.places[0]).toMatchObject({ lat: 28.551, lon: 77.274, alerts: true });
  });

  test('a different secret is forbidden and changes nothing', async () => {
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now);
    const other = reg({ pushToken: 'ExpoPushToken[other]' });
    expect(await upsertRegistration(db, INSTALL_ID, 'hash-b', other, now)).toBe('forbidden');
    expect((await listRegistrations(db)).rows[0]?.pushToken).toBe(PUSH_TOKEN);
    expect(await getSecretHash(db, INSTALL_ID)).toBe('hash-a');
  });

  test('two first upserts racing with different secrets: exactly one wins', async () => {
    const results = await Promise.all([
      upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now),
      upsertRegistration(db, INSTALL_ID, 'hash-b', reg(), now),
    ]);
    expect([...results].sort()).toEqual(['forbidden', 'saved']);
  });

  test('an update keeps last_digest_date', async () => {
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now);
    await db
      .prepare('UPDATE registrations SET last_digest_date = ? WHERE install_id = ?')
      .bind('2026-10-24', INSTALL_ID)
      .run();
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg({ digestTime: '08:15' }), now);
    const row = (await listRegistrations(db)).rows[0];
    expect(row?.digestTime).toBe('08:15');
    expect(row?.lastDigestDate).toBe('2026-10-24');
  });

  test('removed places lose their place_state; kept places keep it', async () => {
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now);
    await addPlaceState('home');
    await addPlaceState('school');
    const homeOnly = reg({ places: [rawRegistration().places[0]] });
    expect(await upsertRegistration(db, INSTALL_ID, 'hash-a', homeOnly, now)).toBe('saved');
    expect(await placeState()).toEqual(['home']);
  });

  test('a changed threshold resets every place_state row of the install', async () => {
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now);
    await addPlaceState('home');
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg({ thresholdBand: 'poor' }), now);
    expect(await placeState()).toEqual([]);
    expect((await listRegistrations(db)).rows[0]?.thresholdIndex).toBe(3);
  });

  test('a forbidden upsert leaves the owner place_state alone', async () => {
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now);
    await addPlaceState('home');
    await addPlaceState('school');
    await upsertRegistration(db, INSTALL_ID, 'hash-b', reg({ places: [] }), now);
    expect(await placeState()).toEqual(['home', 'school']);
  });

  test('deleteRegistration removes the row and its place_state, and is idempotent', async () => {
    await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now);
    await addPlaceState('home');
    await addPlaceState('home', 'someoneelse000000');
    await deleteRegistration(db, INSTALL_ID);
    await deleteRegistration(db, INSTALL_ID);
    expect(await getSecretHash(db, INSTALL_ID)).toBeNull();
    expect(await placeState()).toEqual([]);
    expect(await placeState('someoneelse000000')).toEqual(['home']);
  });

  test('listRegistrations pages by cursor', async () => {
    const ids = [
      'id-e0000000000000',
      'id-a0000000000000',
      'id-c0000000000000',
      'id-b0000000000000',
      'id-d0000000000000',
    ];
    for (const id of ids) await upsertRegistration(db, id, `hash-${id}`, reg(), now);
    const seen: string[] = [];
    const cursors: (string | null)[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof listRegistrations>> = await listRegistrations(
        db,
        cursor,
        2,
      );
      seen.push(...page.rows.map((r) => r.installId));
      cursors.push(page.nextCursor);
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual([...ids].sort());
    expect(cursors.map((c) => c !== null)).toEqual([true, true, false]);
  });

  test('a corrupt places_json row is skipped and logged, and paging still reaches the rows after it', async () => {
    for (const id of ['id-a0000000000000', 'id-b0000000000000', 'id-c0000000000000']) {
      await upsertRegistration(db, id, `hash-${id}`, reg(), now);
    }
    await db
      .prepare('UPDATE registrations SET places_json = ? WHERE install_id = ?')
      .bind('{oops', 'id-b0000000000000')
      .run();
    const page1 = await listRegistrations(db, null, 2);
    expect(page1.rows.map((r) => r.installId)).toEqual(['id-a0000000000000']);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await listRegistrations(db, page1.nextCursor, 2);
    expect(page2.rows.map((r) => r.installId)).toEqual(['id-c0000000000000']);
    const corrupt = logs.map((l) => JSON.parse(l) as { event: string; id?: string });
    const lines = corrupt.filter((l) => l.event === 'registration_corrupt');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.id).toMatch(/^[0-9a-f]{8}$/);
    expect(logs.join('\n')).not.toContain('id-b0000000000000');
  });

  test('deleteIdleRegistrations removes rows idle 90 days, with their place_state', async () => {
    await upsertRegistration(
      db,
      'old-0000000000000',
      'h1',
      reg(),
      new Date(now.getTime() - 91 * DAY),
    );
    await upsertRegistration(
      db,
      'new-0000000000000',
      'h2',
      reg(),
      new Date(now.getTime() - 89 * DAY),
    );
    await addPlaceState('home', 'old-0000000000000');
    await addPlaceState('home', 'new-0000000000000');
    expect(await deleteIdleRegistrations(db, new Date(now.getTime() - 90 * DAY))).toBe(1);
    expect((await listRegistrations(db)).rows.map((r) => r.installId)).toEqual([
      'new-0000000000000',
    ]);
    expect(await placeState('old-0000000000000')).toEqual([]);
    expect(await placeState('new-0000000000000')).toEqual(['home']);
  });
});
