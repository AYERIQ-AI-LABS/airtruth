// The one importer of expo-secure-store (Task 19, D9). The install secret lives
// in the Android Keystore / iOS Keychain, never in MMKV (S1, owner 23 October).
import { AFTER_FIRST_UNLOCK, deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';

import { randomId } from './crypto';

const SECRET_KEY = 'installSecret';
/** The worker's Bearer shape: 43 base64url characters (Task 8, D1). */
const SECRET_LENGTH = 43;

/** The phone cannot keep a secret; alerts stay off rather than fall back to MMKV. */
export class SecureStoreUnavailable extends Error {
  constructor() {
    super('secure storage is not available');
  }
}

export interface SecureStorePlatform {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

// AFTER_FIRST_UNLOCK lets a sync run after a reboot; it only matters on iOS.
const options = { keychainAccessible: AFTER_FIRST_UNLOCK };

export const secureStorePlatform: SecureStorePlatform = {
  get: (key) => getItemAsync(key, options),
  set: (key, value) => setItemAsync(key, value, options),
  remove: (key) => deleteItemAsync(key, options),
};

/**
 * The install secret, drawn once. A read that throws (a Keystore key lost after
 * a restore) draws a new one, which the worker then refuses with 403 and the
 * sync resets (plan R4). Only a failed write is SecureStoreUnavailable.
 */
export async function getInstallSecret(store = secureStorePlatform): Promise<string> {
  let stored: string | null = null;
  try {
    stored = await store.get(SECRET_KEY);
  } catch {
    await store.remove(SECRET_KEY).catch(() => undefined);
  }
  if (stored !== null && stored.length === SECRET_LENGTH) return stored;
  const secret = randomId(SECRET_LENGTH);
  try {
    await store.set(SECRET_KEY, secret);
  } catch {
    throw new SecureStoreUnavailable();
  }
  return secret;
}

export async function deleteInstallSecret(store = secureStorePlatform): Promise<void> {
  await store.remove(SECRET_KEY).catch(() => undefined);
}
