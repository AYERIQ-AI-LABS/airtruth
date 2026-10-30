// The two deployed environments, read through wrangler's own resolver so the
// test sees what `wrangler deploy [--env staging]` sees (Task 22 step 0 plan).
// Wrangler does not inherit bindings into an environment: a binding missing
// from [env.staging] would silently be production's (P2).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig } from 'wrangler';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// A JSON round trip: the TOML parser builds null-prototype objects, which
// deepStrictEqual would never find equal to a literal.
const resolved = (env) =>
  JSON.parse(
    JSON.stringify(
      unstable_readConfig({ config: join(root, 'wrangler.toml'), env }, { hideWarnings: true }),
    ),
  );
const prod = resolved(undefined);
const staging = resolved('staging');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';

test('staging is its own worker with its own D1', () => {
  assert.equal(prod.name, 'airtruth');
  assert.equal(staging.name, 'airtruth-staging');
  for (const [config, dbName] of [
    [prod, 'airtruth'],
    [staging, 'airtruth-staging'],
  ]) {
    assert.equal(config.d1_databases.length, 1);
    const [db] = config.d1_databases;
    assert.equal(db.binding, 'DB');
    assert.equal(db.database_name, dbName);
    assert.match(db.database_id, UUID);
    assert.notEqual(db.database_id, PLACEHOLDER);
    assert.equal(db.migrations_dir, 'migrations');
  }
  assert.notEqual(prod.d1_databases[0].database_id, staging.d1_databases[0].database_id);
});

test('staging rate limits use their own namespaces with the same limits', () => {
  const byName = (config) => Object.fromEntries(config.ratelimits.map((r) => [r.name, r]));
  const p = byName(prod);
  const s = byName(staging);
  assert.deepEqual(Object.keys(s).sort(), ['RL_ALERTS', 'RL_READ']);
  assert.deepEqual(Object.keys(p).sort(), ['RL_ALERTS', 'RL_READ']);
  assert.equal(p.RL_ALERTS.namespace_id, '1001');
  assert.equal(p.RL_READ.namespace_id, '1002');
  assert.equal(s.RL_ALERTS.namespace_id, '2001');
  assert.equal(s.RL_READ.namespace_id, '2002');
  assert.deepEqual(s.RL_ALERTS.simple, { limit: 60, period: 60 });
  assert.deepEqual(s.RL_READ.simple, { limit: 300, period: 60 });
  assert.deepEqual(p.RL_ALERTS.simple, s.RL_ALERTS.simple);
  assert.deepEqual(p.RL_READ.simple, s.RL_READ.simple);
});

test('staging writes metrics to its own dataset', () => {
  assert.deepEqual(prod.analytics_engine_datasets, [{ binding: 'METRICS', dataset: 'airtruth' }]);
  assert.deepEqual(staging.analytics_engine_datasets, [
    { binding: 'METRICS', dataset: 'airtruth_staging' },
  ]);
});

test('both environments keep invocation logs off and the 15-minute cron', () => {
  for (const config of [prod, staging]) {
    assert.equal(config.observability?.enabled, true);
    assert.equal(config.observability?.logs?.invocation_logs, false);
    assert.deepEqual(config.triggers.crons, ['*/15 * * * *']);
  }
});

test('both are served on workers.dev only, with no preview URLs', () => {
  for (const config of [prod, staging]) {
    assert.equal(config.workers_dev, true);
    assert.equal(config.preview_urls, false);
  }
});

// The first deploy applied this file to both D1s, and D1 never re-runs an
// applied migration. A schema change is a new numbered file (plan D11).
test('0001_init.sql is frozen after the first deploy (D11)', () => {
  const sql = readFileSync(join(root, 'migrations', '0001_init.sql'));
  assert.equal(
    createHash('sha256').update(sql).digest('hex'),
    '36c801683810d066285ab8cd7a7d5295ecd3f83419317c7ce662caab1f30e2d7',
  );
});
