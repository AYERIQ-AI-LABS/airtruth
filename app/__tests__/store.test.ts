import { InstallIdSchema } from '@airtruth/aqi';
import { createMMKV, type MMKV } from 'react-native-mmkv';

import { createSettingsStore, DEFAULT_SETTINGS } from '../src/store/settings';

// Each createMMKV() under Jest is a fresh in-memory store (plan P1), so a test
// re-creates a store over the same `kv` to stand in for an app restart.
let kv: MMKV;
beforeEach(() => {
  kv = createMMKV({ id: 'store-test' });
});

const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${String(n++).padStart(30, '0')}`;
};

const stored = (key: string) =>
  JSON.parse(kv.getString(key)!) as { state: Record<string, unknown> };

describe('settings', () => {
  test('defaults: general, system, digest off at 07:30, very_poor, crash reports off, not onboarded', () => {
    const {
      set: _set,
      installId: _id,
      ...values
    } = createSettingsStore(kv, {
      newId: counter('A'),
    }).getState();
    expect(values).toEqual({
      group: 'general',
      theme: 'system',
      digestEnabled: false,
      digestTime: '07:30',
      thresholdBand: 'very_poor',
      crashReports: false,
      onboarded: false,
    });
    expect(DEFAULT_SETTINGS).toEqual(values);
  });

  test.each([
    ['empty', undefined],
    ['corrupt', 'not json'],
    ['wrong-typed id', JSON.stringify({ state: { installId: 42 }, version: 1 })],
  ])('installId is generated once and stable across re-creation (%s storage)', (_, blob) => {
    if (blob !== undefined) kv.set('settings', blob);
    const a = createSettingsStore(kv, { newId: () => 'A'.repeat(32) }).getState().installId;
    const b = createSettingsStore(kv, { newId: () => 'B'.repeat(32) }).getState().installId;
    expect(a).toBe('A'.repeat(32));
    expect(b).toBe(a);
    // Written at creation, not at the first set (plan P2, P5).
    expect(stored('settings').state.installId).toBe(a);
  });

  test('the real generator gives an installId that InstallIdSchema accepts', () => {
    const { installId } = createSettingsStore(kv).getState();
    expect(installId).toHaveLength(32);
    expect(InstallIdSchema.safeParse(installId).success).toBe(true);
  });

  test('set persists across re-creation', () => {
    createSettingsStore(kv, { newId: counter('A') })
      .getState()
      .set('theme', 'dark');
    const again = createSettingsStore(kv, { newId: counter('B') }).getState();
    expect(again.theme).toBe('dark');
    expect(stored('settings').state.theme).toBe('dark');
  });

  test('set rejects a malformed digestTime and keeps the old value', () => {
    const store = createSettingsStore(kv, { newId: counter('A') });
    expect(() => store.getState().set('digestTime', '7:30')).toThrow();
    expect(store.getState().digestTime).toBe('07:30');
    store.getState().set('digestTime', '06:45');
    expect(store.getState().digestTime).toBe('06:45');
  });

  test('a bad field falls back alone', () => {
    const id = 'C'.repeat(32);
    kv.set(
      'settings',
      JSON.stringify({
        state: { installId: id, theme: 'dark', thresholdBand: 'bogus' },
        version: 1,
      }),
    );
    const s = createSettingsStore(kv, { newId: counter('A') }).getState();
    expect(s.thresholdBand).toBe('very_poor');
    expect(s.theme).toBe('dark');
    expect(s.installId).toBe(id);
  });

  test('a blob of another version is validated, not dropped', () => {
    kv.set('settings', JSON.stringify({ state: { theme: 'light' }, version: 0 }));
    expect(createSettingsStore(kv, { newId: counter('A') }).getState().theme).toBe('light');
  });
});
