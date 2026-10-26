import { CONFIG_MAX_BYTES, DEFAULT_REMOTE_CONFIG, RemoteConfigSchema } from '@airtruth/aqi';
import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { generateConfigKey } from '../scripts/config-key';
import { CONFIG_KEY } from '../src/config';
import { deleteMeta, getMeta, setMeta } from '../src/db';
import type { Env } from '../src/env';
import { createApp } from '../src/index';

/** `text` (a JSON object) with `insert` just after its opening brace. */
function afterBrace(text: string, insert: string): string {
  if (!text.startsWith('{')) throw new Error('afterBrace: not a JSON object');
  return `{${insert}${text.slice(1)}`;
}

const db = env.DB;
const SEEDED =
  '{"version":1,"minAppVersion":"1.0.0","dataPath":"direct","defaultMapEngine":"google","maintenanceMessage":null,"flags":{}}';

const fromBase64Url = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function verifies(publicKey: string, signature: string, body: string): Promise<boolean> {
  const key = await crypto.subtle.importKey('raw', fromBase64Url(publicKey), 'Ed25519', false, [
    'verify',
  ]);
  return crypto.subtle.verify(
    'Ed25519',
    key,
    fromBase64Url(signature),
    new TextEncoder().encode(body),
  );
}

let keys: { privateKey: string; publicKey: string };
let seeded: string | null;
let logs: string[];
beforeAll(async () => {
  keys = await generateConfigKey();
  seeded = await getMeta(db, CONFIG_KEY);
});
beforeEach(async () => {
  await setMeta(db, CONFIG_KEY, seeded ?? SEEDED);
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const app = createApp();
const get = (e: Partial<Env> = {}) =>
  app.request('/v1/config', {}, { DB: db, CONFIG_SIGNING_KEY: keys.privateKey, ...e });

describe('GET /v1/config', () => {
  test('the migration seeds the default config', () => {
    expect(seeded).toBe(SEEDED);
    expect(RemoteConfigSchema.safeParse(JSON.parse(SEEDED)).success).toBe(true);
  });

  test('GET /v1/config serves the seeded default byte for byte with a signature that verifies', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toBe(SEEDED);
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const sig = res.headers.get('x-config-signature') ?? '';
    expect(sig).toMatch(/^[A-Za-z0-9_-]{86}$/);
    expect(await verifies(keys.publicKey, sig, body)).toBe(true);
  });

  test('a signature from a different key fails verification', async () => {
    const other = await generateConfigKey();
    const res = await get({ CONFIG_SIGNING_KEY: other.privateKey });
    const body = await res.text();
    const sig = res.headers.get('x-config-signature') ?? '';
    expect(await verifies(other.publicKey, sig, body)).toBe(true);
    expect(await verifies(keys.publicKey, sig, body)).toBe(false);
  });

  test('one changed byte in the body fails verification', async () => {
    const res = await get();
    const body = await res.text();
    const sig = res.headers.get('x-config-signature') ?? '';
    const i = body.indexOf('direct');
    const tampered = `${body.slice(0, i)}D${body.slice(i + 1)}`;
    expect(tampered).not.toBe(body);
    expect(tampered).toHaveLength(body.length);
    expect(await verifies(keys.publicKey, sig, tampered)).toBe(false);
  });

  test('a hand-edited row is served exactly as stored', async () => {
    const edited = `{
  "version": 1, "minAppVersion": "1.2.0", "dataPath": "proxy",
  "defaultMapEngine": "maplibre", "maintenanceMessage": "Data may be late today.", "flags": {"x": true}
}`;
    await setMeta(db, CONFIG_KEY, edited);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toBe(edited);
    expect(await verifies(keys.publicKey, res.headers.get('x-config-signature') ?? '', body)).toBe(
      true,
    );
  });

  test('an invalid row is 503 no-store and is never signed', async () => {
    const invalid = ['{"version":1,', SEEDED.replace('"direct"', '"cdn"'), 'null'];
    for (const row of invalid) {
      await setMeta(db, CONFIG_KEY, row);
      const res = await get();
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'config unavailable' });
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('x-config-signature')).toBeNull();
    }
    await deleteMeta(db, CONFIG_KEY);
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get('x-config-signature')).toBeNull();
    expect(logs.filter((l) => l.includes('"event":"config_invalid"'))).toHaveLength(4);
  });

  test('a missing or garbled CONFIG_SIGNING_KEY is 503 no-store and logs no key material', async () => {
    const missing = await get({ CONFIG_SIGNING_KEY: undefined });
    expect(missing.status).toBe(503);
    expect(missing.headers.get('cache-control')).toBe('no-store');
    expect(logs.some((l) => l.includes('"event":"config_key_missing"'))).toBe(true);

    const garbled = keys.privateKey.slice(0, 20) + 'AAAA';
    const bad = await get({ CONFIG_SIGNING_KEY: garbled });
    expect(bad.status).toBe(503);
    expect(bad.headers.get('x-config-signature')).toBeNull();
    expect(logs.some((l) => l.includes('"event":"config_key_invalid"'))).toBe(true);
    for (const line of logs) {
      expect(line).not.toContain(keys.privateKey.slice(0, 16));
      expect(line).not.toContain(garbled.slice(0, 16));
    }
  });
});

test('generateConfigKey makes a key pair in the formats the route and the app use', async () => {
  const k = await generateConfigKey();
  // 48-byte PKCS8 in standard base64; 32-byte raw public key in base64url.
  expect(k.privateKey).toMatch(/^[A-Za-z0-9+/]{64}$/);
  expect(k.publicKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(k.privateKey).not.toBe(keys.privateKey);
});

describe('the config shared with the app (Task 11b)', () => {
  test('the migration seed equals DEFAULT_REMOTE_CONFIG, the app bundled default', () => {
    expect(seeded).not.toBeNull();
    expect(JSON.parse(seeded!)).toEqual(DEFAULT_REMOTE_CONFIG);
  });

  test('a stored body over CONFIG_MAX_BYTES is 503 no-store, never signed, logged with reason size', async () => {
    // Valid JSON and on-schema, made too long by whitespace a hand edit could add.
    const long = afterBrace(SEEDED, ' '.repeat(CONFIG_MAX_BYTES));
    expect(RemoteConfigSchema.safeParse(JSON.parse(long)).success).toBe(true);
    await setMeta(db, CONFIG_KEY, long);
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-config-signature')).toBeNull();
    expect(
      logs.some((l) => l.includes('"event":"config_invalid"') && l.includes('"reason":"size"')),
    ).toBe(true);
  });

  test('a body of exactly CONFIG_MAX_BYTES is still served', async () => {
    const exact = afterBrace(SEEDED, ' '.repeat(CONFIG_MAX_BYTES - SEEDED.length));
    expect(new TextEncoder().encode(exact).length).toBe(CONFIG_MAX_BYTES);
    await setMeta(db, CONFIG_KEY, exact);
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(exact);
  });
});
