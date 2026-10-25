// Signed remote config (A3): `meta.config`, served byte for byte with an
// Ed25519 signature the app checks against the public key it ships with.
import { CONFIG_MAX_BYTES, RemoteConfigSchema } from '@airtruth/aqi';
import { getMeta } from './db';
import { log } from './log';

export const CONFIG_KEY = 'config';

/** CONFIG_SIGNING_KEY is missing or is not an Ed25519 PKCS8 key. */
export class ConfigKeyError extends Error {
  override name = 'ConfigKeyError';
}

/**
 * The stored config text, exactly as written, when it parses, matches
 * RemoteConfigSchema and fits CONFIG_MAX_BYTES (the app's limit, Task 11b D4);
 * otherwise null (logged), so nothing invalid is signed.
 */
export async function readConfigBody(db: D1Database): Promise<string | null> {
  const text = await getMeta(db, CONFIG_KEY);
  if (text === null) {
    log('config_invalid', { reason: 'missing' });
    return null;
  }
  if (new TextEncoder().encode(text).length > CONFIG_MAX_BYTES) {
    log('config_invalid', { reason: 'size' });
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    log('config_invalid', { reason: 'json' });
    return null;
  }
  if (!RemoteConfigSchema.safeParse(parsed).success) {
    log('config_invalid', { reason: 'schema' });
    return null;
  }
  return text;
}

// One import per isolate and key: importKey is the slow part of signing.
const keys = new Map<string, Promise<CryptoKey>>();

function signingKey(pkcs8Base64: string): Promise<CryptoKey> {
  let key = keys.get(pkcs8Base64);
  if (!key) {
    key = (async () => {
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(pkcs8Base64), (c) => c.charCodeAt(0));
      } catch {
        throw new ConfigKeyError('not base64');
      }
      try {
        return await crypto.subtle.importKey('pkcs8', bytes, 'Ed25519', false, ['sign']);
      } catch {
        throw new ConfigKeyError('not an Ed25519 PKCS8 key');
      }
    })();
    // A bad key is not cached, so a fixed secret works without a restart.
    key.catch(() => keys.delete(pkcs8Base64));
    keys.set(pkcs8Base64, key);
  }
  return key;
}

/** The base64url Ed25519 signature of the body's UTF-8 bytes. */
export async function signConfig(body: string, pkcs8Base64: string): Promise<string> {
  const key = await signingKey(pkcs8Base64);
  const sig = await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(body));
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
