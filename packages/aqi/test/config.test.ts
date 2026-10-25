import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { RemoteConfigSchema } from '../src/index';

const DEFAULT = {
  version: 1,
  minAppVersion: '1.0.0',
  dataPath: 'direct',
  defaultMapEngine: 'google',
  maintenanceMessage: null,
  flags: {},
};

describe('RemoteConfigSchema', () => {
  test('RemoteConfigSchema accepts the seeded default', () => {
    expect(RemoteConfigSchema.parse(DEFAULT)).toEqual(DEFAULT);
  });

  test('rejects a wrong version, a bad minAppVersion, an unknown dataPath or map engine, and a 281-character message', () => {
    const bad = [
      { ...DEFAULT, version: 2 },
      { ...DEFAULT, minAppVersion: '1.0' },
      { ...DEFAULT, minAppVersion: 'v1.0.0' },
      { ...DEFAULT, dataPath: 'cdn' },
      { ...DEFAULT, defaultMapEngine: 'apple' },
      { ...DEFAULT, maintenanceMessage: 'x'.repeat(281) },
      { ...DEFAULT, maintenanceMessage: '' },
      { ...DEFAULT, flags: { proxy: 'yes' } },
      { ...DEFAULT, flags: undefined },
      { ...DEFAULT, flags: { 'Bad Key': true } },
      { ...DEFAULT, flags: { ['x'.repeat(41)]: true } },
    ];
    for (const c of bad) expect(RemoteConfigSchema.safeParse(c).success).toBe(false);
    expect(
      RemoteConfigSchema.safeParse({ ...DEFAULT, maintenanceMessage: 'x'.repeat(280) }).success,
    ).toBe(true);
  });

  test('a __proto__ flag is dropped, never set on any prototype', () => {
    const parsed = RemoteConfigSchema.parse({
      ...DEFAULT,
      flags: JSON.parse('{"__proto__":{"polluted":true},"proxy":true}') as Record<string, boolean>,
    });
    expect(parsed.flags).toEqual({ proxy: true });
    expect(Object.getPrototypeOf(parsed.flags)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test('strips unknown keys', () => {
    expect(RemoteConfigSchema.parse({ ...DEFAULT, futureKey: 1 })).toEqual(DEFAULT);
  });

  test('any valid config survives a JSON round trip unchanged', () => {
    const config = fc.record({
      version: fc.constant(1 as const),
      minAppVersion: fc
        .tuple(fc.nat(99), fc.nat(99), fc.nat(99))
        .map(([a, b, c]) => `${a}.${b}.${c}`),
      dataPath: fc.constantFrom('direct' as const, 'proxy' as const),
      defaultMapEngine: fc.constantFrom('google' as const, 'maplibre' as const),
      maintenanceMessage: fc.option(fc.string({ minLength: 1, maxLength: 280 }), { nil: null }),
      flags: fc.dictionary(fc.stringMatching(/^[a-z][a-zA-Z0-9_]{0,39}$/), fc.boolean()),
    });
    fc.assert(
      fc.property(config, (c) => {
        expect(RemoteConfigSchema.parse(JSON.parse(JSON.stringify(c)))).toEqual(c);
      }),
    );
  });
});
