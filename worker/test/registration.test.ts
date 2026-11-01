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
import { bearerSecret, sameHash, sha256Hex } from '../src/auth';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { INSTALL_ID, NOW_IST, PUSH_TOKEN, rawRegistration, SECRET_A, SECRET_B } from './fixtures';

const db = env.DB;
const now = new Date(NOW_IST);
const reg = (overrides: Record<string, unknown> = {}) =>
  RegistrationSchema.parse(rawRegistration(overrides));
const DAY = 86_400_000;
/** A registration with a push token of its own; a save deletes other installs with the same one. */
const regOf = (id: string) => reg({ pushToken: `ExponentPushToken[${id}]` });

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

  // One phone, one registration: Expo keeps a push token stable per install,
  // so the row a 403 reset leaves behind (Task 19, D10) would keep pushing to
  // the same phone, and would outlive "Delete my alert registration".
  describe('one registration per push token', () => {
    const OTHER = 'orphanedinstall0000000';
    const THIRD = 'thirdinstall000000000';
    const tokenOf = async (id: string) =>
      (
        await db
          .prepare('SELECT push_token FROM registrations WHERE install_id = ?')
          .bind(id)
          .first<{ push_token: string }>()
      )?.push_token ?? null;

    test('migration indexes push_token', async () => {
      const { results } = await db
        .prepare("SELECT name FROM pragma_index_list('registrations')")
        .all<{ name: string }>();
      const cols = await Promise.all(
        results.map(async ({ name }) =>
          (
            await db
              .prepare(`SELECT name FROM pragma_index_info('${name}')`)
              .all<{ name: string }>()
          ).results
            .map((c) => c.name)
            .join(','),
        ),
      );
      expect(cols).toContain('push_token');
    });

    test('a saved registration deletes other installs with the same push token, and their place_state', async () => {
      await upsertRegistration(db, OTHER, 'hash-old', reg(), now);
      await addPlaceState('home', OTHER);
      expect(await upsertRegistration(db, INSTALL_ID, 'hash-new', reg(), now)).toBe('saved');
      expect(await getSecretHash(db, OTHER)).toBeNull();
      expect(await placeState(OTHER)).toEqual([]);
      expect(await tokenOf(INSTALL_ID)).toBe(PUSH_TOKEN);
      expect(logs.map((l) => JSON.parse(l) as { event: string; count?: number })).toContainEqual(
        expect.objectContaining({ event: 'registration_replaced', count: 1 }),
      );
    });

    test('installs with another push token are kept', async () => {
      await upsertRegistration(
        db,
        THIRD,
        'hash-3',
        reg({ pushToken: 'ExponentPushToken[other]' }),
        now,
      );
      await addPlaceState('home', THIRD);
      await upsertRegistration(db, INSTALL_ID, 'hash-new', reg(), now);
      expect(await getSecretHash(db, THIRD)).toBe('hash-3');
      expect(await placeState(THIRD)).toEqual(['home']);
    });

    test('a forbidden upsert deletes no other install', async () => {
      await upsertRegistration(
        db,
        INSTALL_ID,
        'hash-a',
        reg({ pushToken: 'ExponentPushToken[mine]' }),
        now,
      );
      await upsertRegistration(db, OTHER, 'hash-old', reg(), now);
      expect(await upsertRegistration(db, INSTALL_ID, 'hash-b', reg(), now)).toBe('forbidden');
      expect(await getSecretHash(db, OTHER)).toBe('hash-old');
    });

    test('re-saving the same install keeps it', async () => {
      await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now);
      expect(await upsertRegistration(db, INSTALL_ID, 'hash-a', reg(), now)).toBe('saved');
      expect(await getSecretHash(db, INSTALL_ID)).toBe('hash-a');
      expect(logs.some((l) => l.includes('registration_replaced'))).toBe(false);
    });
  });

  test('listRegistrations pages by cursor', async () => {
    const ids = [
      'id-e0000000000000',
      'id-a0000000000000',
      'id-c0000000000000',
      'id-b0000000000000',
      'id-d0000000000000',
    ];
    for (const id of ids) await upsertRegistration(db, id, `hash-${id}`, regOf(id), now);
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
      await upsertRegistration(db, id, `hash-${id}`, regOf(id), now);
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
      regOf('old'),
      new Date(now.getTime() - 91 * DAY),
    );
    await upsertRegistration(
      db,
      'new-0000000000000',
      'h2',
      regOf('new'),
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

describe('PUT and DELETE /v1/alerts/:installId', () => {
  const app = createApp({ now: () => now });
  const e: Env = { DB: env.DB };
  const path = `/v1/alerts/${INSTALL_ID}`;
  const put = (secret: string | null, body: unknown = rawRegistration(), id = INSTALL_ID) =>
    app.request(
      `/v1/alerts/${id}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(secret === null ? {} : { Authorization: `Bearer ${secret}` }),
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      },
      e,
    );
  const del = (headers: Record<string, string>, id = INSTALL_ID) =>
    app.request(`/v1/alerts/${id}`, { method: 'DELETE', headers }, e);
  const bearer = (secret: string) => ({ Authorization: `Bearer ${secret}` });

  test('PUT with a new id and a bearer stores it: 204 no-store', async () => {
    const res = await put(SECRET_A);
    expect(res.status).toBe(204);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await getSecretHash(db, INSTALL_ID)).toBe(await sha256Hex(SECRET_A));
  });

  test('PUT stores 28.5512005 as 28.551', async () => {
    await put(SECRET_A);
    expect((await listRegistrations(db)).rows[0]?.places[0]).toMatchObject({ lat: 28.551 });
  });

  test('the same id with another secret is 403 and changes nothing', async () => {
    await put(SECRET_A);
    const res = await put(SECRET_B, rawRegistration({ digestTime: '09:00' }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
    expect((await listRegistrations(db)).rows[0]?.digestTime).toBe('07:30');
  });

  test.each([
    ['missing', {}],
    ['Basic', { Authorization: 'Basic xyz' }],
    ['bare Bearer', { Authorization: 'Bearer' }],
    ['42 characters', { Authorization: `Bearer ${'A'.repeat(42)}` }],
    ['44 characters', { Authorization: `Bearer ${'A'.repeat(44)}` }],
    ['two spaces', { Authorization: `Bearer  ${SECRET_A}` }],
    ['lowercase scheme', { Authorization: `bearer ${SECRET_A}` }],
    ['a padding character', { Authorization: `Bearer ${'A'.repeat(42)}=` }],
  ])('Authorization %s is 401 with WWW-Authenticate', async (_name, headers) => {
    for (const res of [
      await app.request(
        path,
        { method: 'PUT', headers, body: JSON.stringify(rawRegistration()) },
        e,
      ),
      await del(headers),
    ]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'unauthorized' });
      expect(res.headers.get('www-authenticate')).toBe('Bearer');
    }
    expect(await getSecretHash(db, INSTALL_ID)).toBeNull();
  });

  test('an install id outside 16–64 url-safe characters is 400, for PUT and for DELETE', async () => {
    for (const id of ['short', 'a'.repeat(65), 'abcdefghijklmno%2F']) {
      const p = await put(SECRET_A, rawRegistration(), id);
      const d = await del(bearer(SECRET_A), id);
      for (const res of [p, d]) {
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'invalid install id' });
      }
    }
  });

  test('an invalid push token is 400 with zod issues', async () => {
    const res = await put(SECRET_A, rawRegistration({ pushToken: 'abc' }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; issues: { path: unknown[] }[] };
    expect(body.error).toBe('invalid registration');
    expect(body.issues[0]?.path).toContain('pushToken');
    expect(await getSecretHash(db, INSTALL_ID)).toBeNull();
  });

  test('11 places is 400', async () => {
    const one = rawRegistration().places[0]!;
    const places = Array.from({ length: 11 }, (_, i) => ({ ...one, key: `p${i}` }));
    expect((await put(SECRET_A, rawRegistration({ places }))).status).toBe(400);
  });

  test('a non-JSON body is 400 invalid json', async () => {
    const res = await put(SECRET_A, '{not json');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid json' });
  });

  test('a 17 KB body is 413', async () => {
    const res = await put(SECRET_A, rawRegistration({ padding: 'x'.repeat(17 * 1024) }));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'too large' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('a wrong secret is 403 even when the body is invalid', async () => {
    await put(SECRET_A);
    expect((await put(SECRET_B, rawRegistration({ pushToken: 'abc' }))).status).toBe(403);
  });

  test('DELETE is 204 twice and removes place_state', async () => {
    await put(SECRET_A);
    await addPlaceState('home');
    for (let i = 0; i < 2; i++) {
      const res = await del(bearer(SECRET_A));
      expect(res.status).toBe(204);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    expect(await getSecretHash(db, INSTALL_ID)).toBeNull();
    expect(await placeState()).toEqual([]);
  });

  test('DELETE of an unknown id is 204 with any secret; without a header it is 401', async () => {
    expect((await del(bearer(SECRET_B))).status).toBe(204);
    expect((await del({})).status).toBe(401);
  });

  test('DELETE with the wrong secret is 403 and deletes nothing', async () => {
    await put(SECRET_A);
    const res = await del(bearer(SECRET_B));
    expect(res.status).toBe(403);
    expect(await getSecretHash(db, INSTALL_ID)).not.toBeNull();
  });

  test('logs carry the id tag only', async () => {
    await put(SECRET_A);
    await put(SECRET_B);
    await del(bearer(SECRET_A));
    expect(logs.length).toBeGreaterThanOrEqual(3);
    for (const line of logs) {
      for (const secret of [INSTALL_ID, SECRET_A, SECRET_B, PUSH_TOKEN, '28.551', '77.274']) {
        expect(line).not.toContain(secret);
      }
      const parsed = JSON.parse(line) as { event?: unknown; id?: unknown };
      expect(typeof parsed.event).toBe('string');
      expect(parsed.id).toMatch(/^[0-9a-f]{8}$/);
    }
    expect(logs.map((l) => (JSON.parse(l) as { event: string }).event)).toEqual([
      'registration_saved',
      'registration_forbidden',
      'registration_deleted',
    ]);
  });
});

describe('auth helpers', () => {
  test('bearerSecret accepts exactly "Bearer " plus 43 base64url characters', () => {
    expect(bearerSecret(`Bearer ${SECRET_A}`)).toBe(SECRET_A);
    expect(bearerSecret(`Bearer ${'-_'.repeat(21)}a`)).toBe(`${'-_'.repeat(21)}a`);
    expect(bearerSecret(undefined)).toBeNull();
    expect(bearerSecret(`Bearer ${SECRET_A} `)).toBeNull();
  });

  test('sameHash is true only for identical strings', () => {
    expect(sameHash('abc', 'abc')).toBe(true);
    expect(sameHash('abc', 'abd')).toBe(false);
    expect(sameHash('abc', 'abcd')).toBe(false);
  });
});
