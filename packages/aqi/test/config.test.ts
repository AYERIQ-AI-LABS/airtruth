import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  compareVersions,
  CONFIG_MAX_BYTES,
  DEFAULT_REMOTE_CONFIG,
  isUpdateRequired,
  MAP_ENGINES,
  MAX_FLAGS,
  RemoteConfigSchema,
} from '../src/index';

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

describe('DEFAULT_REMOTE_CONFIG (Task 11b D7)', () => {
  test('is the seeded default, parses unchanged and is deep-frozen', () => {
    expect(DEFAULT_REMOTE_CONFIG).toEqual(DEFAULT);
    expect(RemoteConfigSchema.parse(DEFAULT_REMOTE_CONFIG)).toEqual(DEFAULT_REMOTE_CONFIG);
    expect(Object.isFrozen(DEFAULT_REMOTE_CONFIG)).toBe(true);
    expect(Object.isFrozen(DEFAULT_REMOTE_CONFIG.flags)).toBe(true);
  });
});

describe('config size (Task 11b D4)', () => {
  const flagName = (i: number) => `f${String(i).padStart(39, '0')}`;
  const flags = (n: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [flagName(i), false]));

  test(`flags: ${MAX_FLAGS} entries pass, ${MAX_FLAGS + 1} fail`, () => {
    expect(RemoteConfigSchema.safeParse({ ...DEFAULT, flags: flags(MAX_FLAGS) }).success).toBe(
      true,
    );
    expect(RemoteConfigSchema.safeParse({ ...DEFAULT, flags: flags(MAX_FLAGS + 1) }).success).toBe(
      false,
    );
  });

  test('the largest valid config serialises under CONFIG_MAX_BYTES', () => {
    const big = '9'.repeat(20);
    const largest = {
      ...DEFAULT,
      minAppVersion: `${big}.${big}.${big}`,
      // A control character is escaped to six bytes (\u0001), the most any character takes.
      maintenanceMessage: '\u0001'.repeat(280),
      flags: flags(MAX_FLAGS),
    };
    expect(RemoteConfigSchema.safeParse(largest).success).toBe(true);
    const bytes = new TextEncoder().encode(JSON.stringify(largest)).length;
    expect(bytes).toBeLessThan(CONFIG_MAX_BYTES / 2);
  });
});

describe('compareVersions and isUpdateRequired (Task 11b D10)', () => {
  test.each([
    ['1.0.0', '1.0.1', true],
    ['1.0.1', '1.0.0', false],
    ['1.0.0', '1.0.0', false],
    ['1.9.0', '1.10.0', true],
    ['2.0.0', '1.99.99', false],
    ['01.0.0', '1.0.0', false],
    ['1.0.0', '01.0.1', true],
    ['1.0.0', '99999999999999999999.0.0', true],
    ['99999999999999999999.0.0', '99999999999999999998.0.0', false],
    [null, '9.0.0', false],
    ['1.0.0-beta', '9.0.0', false],
    ['1.0', '9.0.0', false],
    ['', '9.0.0', false],
    [' 1.0.0', '9.0.0', false],
  ])('isUpdateRequired(%j, %j) is %j', (current, min, want) => {
    expect(isUpdateRequired(current, min)).toBe(want);
  });

  const part = fc.bigInt({ min: 0n, max: 10n ** 20n });
  const tuple = fc.tuple(part, part, part);
  const str = ([a, b, c]: readonly [bigint, bigint, bigint]) => `${a}.${b}.${c}`;
  const order = (x: readonly bigint[], y: readonly bigint[]): -1 | 0 | 1 => {
    for (let i = 0; i < 3; i++) {
      if (x[i]! < y[i]!) return -1;
      if (x[i]! > y[i]!) return 1;
    }
    return 0;
  };

  test('agrees with the numeric tuple order (so it is reflexive and antisymmetric)', () => {
    fc.assert(
      fc.property(tuple, tuple, (a, b) => {
        expect(compareVersions(str(a), str(b))).toBe(order(a, b));
        expect(compareVersions(str(b), str(a))).toBe(-order(a, b) || 0);
        expect(compareVersions(str(a), str(a))).toBe(0);
      }),
    );
  });

  test('is transitive', () => {
    fc.assert(
      fc.property(tuple, tuple, tuple, (a, b, c) => {
        const ab = compareVersions(str(a), str(b))!;
        const bc = compareVersions(str(b), str(c))!;
        if (ab <= 0 && bc <= 0) expect(compareVersions(str(a), str(c))).toBeLessThanOrEqual(0);
      }),
    );
  });

  test('leading zeros do not change the order', () => {
    fc.assert(
      fc.property(tuple, fc.nat(3), (a, zeros) => {
        const padded = a.map((p) => '0'.repeat(zeros) + String(p)).join('.');
        expect(compareVersions(padded, str(a))).toBe(0);
      }),
    );
  });

  test('a bump of any part is required', () => {
    fc.assert(
      fc.property(tuple, ([a, b, c]) => {
        const v = str([a, b, c]);
        expect(isUpdateRequired(v, str([a, b, c + 1n]))).toBe(true);
        expect(isUpdateRequired(v, str([a, b + 1n, 0n]))).toBe(true);
        expect(isUpdateRequired(v, str([a + 1n, 0n, 0n]))).toBe(true);
        expect(isUpdateRequired(v, v)).toBe(false);
      }),
    );
  });

  test('a string that is not x.y.z is never ordered and never blocks', () => {
    const notVersion = fc.string().filter((s) => !/^\d+\.\d+\.\d+$/.test(s));
    fc.assert(
      fc.property(notVersion, tuple, (bad, a) => {
        expect(compareVersions(bad, str(a))).toBeNull();
        expect(compareVersions(str(a), bad)).toBeNull();
        expect(isUpdateRequired(bad, str(a))).toBe(false);
      }),
    );
  });
});

// Task 16, D10: the app's engine setting and the remote config share one list.
describe('MAP_ENGINES', () => {
  test('lists google and maplibre, and the config accepts exactly those', () => {
    expect(MAP_ENGINES).toEqual(['google', 'maplibre']);
    for (const engine of MAP_ENGINES) {
      expect(RemoteConfigSchema.safeParse({ ...DEFAULT, defaultMapEngine: engine }).success).toBe(
        true,
      );
    }
  });
});
