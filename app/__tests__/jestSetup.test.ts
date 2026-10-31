import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';
import * as Font from 'expo-font';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { createMMKV } from 'react-native-mmkv';

import appConfig from '../app.config';
import { WORKER_URL } from '../src/api/config';
import { CONFIG_PUBLIC_KEY } from '../src/config/remote';
import { verifyConfigSignature } from '../src/config/verify';
import { APP_VERSION, extra } from '../src/platform/constants';
import { newConfigKeyPair, SEEDED_BODY } from '../test/configFakes';
import type * as maplibreMock from '../test/maplibreMock';

// jest.setup.js stubs only what @expo/vector-icons needs; the rest of expo-font
// must stay real, or later code using it fails with "is not a function".
test('the expo-font mock keeps the module’s other exports', () => {
  expect(Font.isLoaded('Ionicons')).toBe(true);
  expect(typeof Font.useFonts).toBe('function');
  expect(typeof Font.renderToImageAsync).toBe('function');
});

// react-native-mmkv imports react-native-nitro-modules at module level, which
// throws under Jest without the jest.setup.js mock (Task 12 plan, P1).
test('react-native-mmkv imports under Jest and createMMKV is an in-memory store', () => {
  const kv = createMMKV({ id: 'jest-setup' });
  kv.set('a', 'b');
  expect(kv.getString('a')).toBe('b');
});

// jest.setup.js replaces only getRandomValues (jest-expo's automock left its
// array all zeros); the rest of expo-crypto must stay as it was.
test('the expo-crypto mock fills random bytes and keeps the other exports', () => {
  const a = Crypto.getRandomValues(new Uint8Array(16));
  const b = Crypto.getRandomValues(new Uint8Array(16));
  expect(a).not.toEqual(b);
  expect(typeof Crypto.randomUUID).toBe('function');
  expect(typeof Crypto.digestStringAsync).toBe('function');
});

// jest-expo's expo-constants mock has an empty expoConfig, so the app version
// and the config public key were missing in every test (Task 11b, P10).
// jest.setup.js puts app.config.ts's object there, as a device build has it.
test('expoConfig under Jest is app.config.ts: version 1.0.0, the real public key, no worker URL', () => {
  expect(APP_VERSION).toBe('1.0.0');
  expect(extra.configPublicKey).toBe(appConfig.extra?.configPublicKey);
  expect(WORKER_URL).toBeNull();
});

// @noble/* ship ESM only; jest.config.js lets babel transform them (Task 11b, P1).
test('@noble/ed25519 and @noble/hashes import under Jest', () => {
  expect(typeof ed.verify).toBe('function');
  expect(typeof sha512).toBe('function');
});

// First code review, M9: the mock adds only expoConfig, on an object whose
// prototype is the real Constants, so the real getters stay lazy and untouched.
test('expo-constants inherits from the real default object and adds only expoConfig', () => {
  const actual = jest.requireActual<{ default: typeof Constants }>('expo-constants').default;
  expect(Object.getPrototypeOf(Constants)).toBe(actual);
  expect(Object.getOwnPropertyNames(Constants)).toEqual(['expoConfig']);
  expect(Object.getOwnPropertyDescriptor(Constants, 'expoConfig')?.value).toBe(appConfig);
});

// First code review, M9: under Jest the provider's default public key is the
// real app key, which refuses every test-signed config. A provider test that
// forgot its key would see the bundled default; TestRemoteConfigProvider
// makes the test key a required prop. This pins why it exists.
test('a test-signed config does not verify under the default public key', async () => {
  const key = await newConfigKeyPair();
  expect(CONFIG_PUBLIC_KEY).not.toBe(key.publicKey);
  expect(verifyConfigSignature(SEEDED_BODY, await key.sign(SEEDED_BODY), CONFIG_PUBLIC_KEY)).toBe(
    false,
  );
  expect(verifyConfigSignature(SEEDED_BODY, await key.sign(SEEDED_BODY), key.publicKey)).toBe(true);
});

// Second code review, N13, as Task 16 resolved it: app.json is gone and the
// mock reads app.config.ts, so the two cannot drift apart.
test('app.json is gone, and the expo-constants mock serves app.config.ts', () => {
  expect(() => jest.requireActual('../app.json')).toThrow(/Cannot find module/);
  expect(Constants.expoConfig).toBe(appConfig);
});

// Task 16, D23: MapLibre and NetInfo import under Jest through their mocks.
test('MapLibre and NetInfo import under Jest, mocked', () => {
  const maplibre = jest.requireMock<typeof maplibreMock>('@maplibre/maplibre-react-native');
  expect(typeof maplibre.Map).toBe('function');
  expect(typeof maplibre.GeoJSONSource).toBe('function');
  expect(jest.isMockFunction(maplibre.LocationManager.start)).toBe(true);
  const netinfo = jest.requireMock<{ addEventListener: unknown }>(
    '@react-native-community/netinfo',
  );
  expect(jest.isMockFunction(netinfo.addEventListener)).toBe(true);
});

// jest-expo's stand-in for the native emitter returns subscriptions without
// remove(), so any screen test whose layout installs the alert listeners threw
// on unmount (Task 19). jest.setup.js stubs the listener calls; the rest of
// expo-notifications stays real.
test('the expo-notifications mock returns removable subscriptions and keeps the other exports', async () => {
  expect(() => Notifications.addPushTokenListener(() => undefined).remove()).not.toThrow();
  expect(() =>
    Notifications.addNotificationResponseReceivedListener(() => undefined).remove(),
  ).not.toThrow();
  expect(() => Notifications.setNotificationHandler(null)).not.toThrow();
  expect(() => Notifications.setNotificationHandler(null)).not.toThrow();
  await expect(Notifications.getLastNotificationResponseAsync()).resolves.toBeNull();
  expect(typeof Notifications.setNotificationChannelAsync).toBe('function');
});
