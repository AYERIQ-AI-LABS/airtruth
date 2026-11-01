import { createMMKV, type MMKV } from 'react-native-mmkv';

import { createAlertsStore } from '../src/store/alerts';

// Task 19, D5 and R1: the sync's own bookkeeping, apart from the user's settings.
let kv: MMKV;
beforeEach(() => {
  kv = createMMKV({ id: 'alerts-store-test' });
});

const state = (s: ReturnType<typeof createAlertsStore>) => {
  const { patch: _patch, ...rest } = s.getState();
  return rest;
};

test('defaults: off, not registered, nothing sent', () => {
  expect(state(createAlertsStore(kv))).toEqual({
    status: 'off',
    registered: false,
    consentAt: null,
    sentBody: null,
    sentAt: null,
    pushToken: null,
  });
});

test('patch persists across re-creation', () => {
  const values = {
    status: 'registered',
    registered: true,
    consentAt: '2026-10-31T06:00:00.000Z',
    sentBody: '{}',
    sentAt: 1_000,
    pushToken: 'ExponentPushToken[abc]',
  } as const;
  createAlertsStore(kv).getState().patch(values);
  expect(state(createAlertsStore(kv))).toEqual(values);
});

test('a corrupt field falls back alone', () => {
  kv.set(
    'alerts',
    JSON.stringify({
      state: { status: 'nonsense', registered: true, consentAt: 7, sentBody: null, sentAt: 5 },
      version: 1,
    }),
  );
  expect(state(createAlertsStore(kv))).toMatchObject({
    status: 'off',
    registered: true,
    consentAt: null,
    sentAt: 5,
    pushToken: null,
  });
});

test('a blob that is not JSON still ends hydrated', () => {
  kv.set('alerts', '{not json');
  const store = createAlertsStore(kv);
  expect(store.persist.hasHydrated()).toBe(true);
  expect(store.getState().status).toBe('off');
});
