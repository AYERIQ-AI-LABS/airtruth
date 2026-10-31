import {
  deleteInstallSecret,
  getInstallSecret,
  SecureStoreUnavailable,
  type SecureStorePlatform,
} from '../src/platform/secureStore';
import { storage } from '../src/store/storage';

// Task 19 (S1, app half; plan D9, R4): the install secret is drawn once, kept in
// the Android Keystore / iOS Keychain, never in MMKV.
function fakeStore(): SecureStorePlatform & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (key) => data.get(key) ?? null,
    set: async (key, value) => void data.set(key, value),
    remove: async (key) => void data.delete(key),
  };
}

test('the secret is 43 base64url characters and stable across calls', async () => {
  const store = fakeStore();
  const first = await getInstallSecret(store);
  expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await expect(getInstallSecret(store)).resolves.toBe(first);
});

test('a new store over the same keychain reads the same secret', async () => {
  const store = fakeStore();
  const first = await getInstallSecret(store);
  const again: SecureStorePlatform = { ...fakeStore(), get: store.get, set: store.set };
  await expect(getInstallSecret(again)).resolves.toBe(first);
});

test('the secret is never written to MMKV', async () => {
  const set = jest.spyOn(storage, 'set');
  const secret = await getInstallSecret(fakeStore());
  for (const call of set.mock.calls) expect(String(call[1])).not.toContain(secret);
  set.mockRestore();
});

test('a read that throws draws a new secret (a Keystore key lost after a restore)', async () => {
  const store = fakeStore();
  const old = await getInstallSecret(store);
  const broken = { ...store, get: async () => Promise.reject(new Error('decrypt failed')) };
  const fresh = await getInstallSecret(broken);
  expect(fresh).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(fresh).not.toBe(old);
  expect(store.data.get('installSecret')).toBe(fresh);
});

test('a write that throws is SecureStoreUnavailable', async () => {
  const store = { ...fakeStore(), set: async () => Promise.reject(new Error('no keystore')) };
  await expect(getInstallSecret(store)).rejects.toBeInstanceOf(SecureStoreUnavailable);
});

test('deleteInstallSecret removes it, and the next get draws a new one', async () => {
  const store = fakeStore();
  const first = await getInstallSecret(store);
  await deleteInstallSecret(store);
  expect(store.data.has('installSecret')).toBe(false);
  await expect(getInstallSecret(store)).resolves.not.toBe(first);
});
