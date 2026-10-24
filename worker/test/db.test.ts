import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { getMeta, setMeta } from '../src/db';

// D1 storage is shared by the tests in one file, so each test starts empty.
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM meta').run();
});

test('migration creates meta, registrations and place_state', async () => {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('meta', 'registrations', 'place_state') ORDER BY name",
  ).all<{ name: string }>();
  expect(results.map((r) => r.name)).toEqual(['meta', 'place_state', 'registrations']);
});

test('getMeta returns null for a missing key', async () => {
  expect(await getMeta(env.DB, 'nope')).toBeNull();
});

test('setMeta stores and then overwrites a value', async () => {
  await setMeta(env.DB, 'k', 'a');
  await setMeta(env.DB, 'k', 'b');
  expect(await getMeta(env.DB, 'k')).toBe('b');
  const row = await env.DB.prepare('SELECT count(*) AS n FROM meta WHERE key = ?')
    .bind('k')
    .first<{ n: number }>();
  expect(row?.n).toBe(1);
});
