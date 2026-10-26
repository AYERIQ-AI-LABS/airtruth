import { createElement, type ReactNode } from 'react';

import { RemoteConfigProvider } from '../src/config/useRemoteConfig';

// Remote-config signing for tests, made exactly as worker/src/config.ts signs:
// WebCrypto Ed25519 over the body's UTF-8 bytes, base64url without padding.
// Jest's environment has crypto.subtle (Hermes does not; the app verifies with
// noble). Keys are generated per test run; no key material is committed.

export const toBase64Url = (bytes: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** Standard, padded base64 of the same bytes. */
export const toBase64 = (base64Url: string): string => {
  const s = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return s + '='.repeat((4 - (s.length % 4)) % 4);
};

export const fromBase64Url = (s: string): Uint8Array =>
  Uint8Array.from(atob(toBase64(s)), (c) => c.charCodeAt(0));

const fromHex = (hex: string): Uint8Array =>
  Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

export interface ConfigKeyPair {
  /** Raw 32 bytes, base64url: the app's `extra.configPublicKey` format. */
  publicKey: string;
  /** The `X-Config-Signature` value for `body`. */
  sign(body: string): Promise<string>;
}

export async function newConfigKeyPair(): Promise<ConfigKeyPair> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
  return {
    publicKey: toBase64Url(raw),
    sign: async (body) =>
      toBase64Url(
        await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(body)),
      ),
  };
}

/** RFC 8032 §7.1 TEST 1: the empty message, with its public key and signature. */
export const RFC8032_TEST1 = {
  publicKey: toBase64Url(
    fromHex('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a'),
  ),
  signature: toBase64Url(
    fromHex(
      'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
    ),
  ),
  message: '',
};

/** The worker's seeded config text (worker/migrations/0001_init.sql). */
export const SEEDED_BODY =
  '{"version":1,"minAppVersion":"1.0.0","dataPath":"direct","defaultMapEngine":"google","maintenanceMessage":null,"flags":{}}';

/**
 * RemoteConfigProvider with the test key. Under Jest the provider's default
 * public key is the real app key (jest.setup.js), which refuses every
 * test-signed config; a test that forgot `publicKey` would silently see the
 * bundled default. This helper makes the key a required prop (review M9).
 */
export function TestRemoteConfigProvider({
  configKey,
  appVersion = '1.0.0',
  children,
}: {
  configKey: ConfigKeyPair;
  appVersion?: string | null;
  children?: ReactNode;
}) {
  return createElement(
    RemoteConfigProvider,
    { publicKey: configKey.publicKey, appVersion },
    children,
  );
}

interface IdleGlobals {
  requestIdleCallback?: unknown;
  cancelIdleCallback?: unknown;
}

/**
 * Installs fake requestIdleCallback and cancelIdleCallback (Jest's environment
 * has neither). The provider's first check waits for the idle callback (D9),
 * so tests run the queue by hand with `run`. Call `restore` in afterEach.
 */
export function fakeIdleCallbacks() {
  const g = globalThis as IdleGlobals;
  const had = { request: 'requestIdleCallback' in g, cancel: 'cancelIdleCallback' in g };
  const saved = { request: g.requestIdleCallback, cancel: g.cancelIdleCallback };
  const queue: (() => void)[] = [];
  const request = jest.fn((cb: () => void, _opts?: { timeout?: number }) => {
    queue.push(cb);
    return queue.length;
  });
  const cancel = jest.fn();
  g.requestIdleCallback = request;
  g.cancelIdleCallback = cancel;
  return {
    queue,
    request,
    cancel,
    run: () => {
      for (const cb of queue.splice(0)) cb();
    },
    restore: () => {
      if (had.request) g.requestIdleCallback = saved.request;
      else delete g.requestIdleCallback;
      if (had.cancel) g.cancelIdleCallback = saved.cancel;
      else delete g.cancelIdleCallback;
    },
  };
}
