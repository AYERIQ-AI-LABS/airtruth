import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { AdviceSchema, GENERAL_ADVICE_SUFFIX, SOURCE_NAMES } from '../src/advice/schema';

const LIMITS = [
  ['effects', 200],
  ['mask', 140],
  ['outdoors', 140],
  ['indoors', 140],
  ['watch_for', 160],
] as const;

/**
 * Text of `min..max` characters with no whitespace at either end. The length
 * is drawn first, because fast-check otherwise keeps strings short and never
 * reaches the limit.
 */
const core = (min: number, max: number) =>
  fc
    .integer({ min, max })
    .chain((n) =>
      fc.string({
        unit: fc.constantFrom('a', 'B', '9', '.', ',', ' '),
        minLength: n,
        maxLength: n,
      }),
    )
    .map((s) => s.replace(/^ /, 'a').replace(/ $/, 'a'));
const pad = fc.string({ unit: fc.constantFrom(' ', '\t', '\n') });

describe.each(LIMITS)('%s', (field, max) => {
  const schema = AdviceSchema.shape[field];

  test(`accepts 1..${max} characters after trim, and trims`, () => {
    fc.assert(
      fc.property(pad, core(1, max), pad, (before, text, after) => {
        expect(schema.safeParse(before + text + after)).toEqual({ success: true, data: text });
      }),
    );
  });

  test(`rejects more than ${max} characters after trim`, () => {
    fc.assert(
      fc.property(pad, core(max + 1, max + 50), pad, (before, text, after) => {
        expect(schema.safeParse(before + text + after).success).toBe(false);
      }),
    );
  });

  test('rejects whitespace only', () => {
    fc.assert(
      fc.property(pad, (blank) => {
        expect(schema.safeParse(blank).success).toBe(false);
      }),
    );
  });
});

describe('source grammar', () => {
  const source = AdviceSchema.shape.source;
  const names = fc.shuffledSubarray([...SOURCE_NAMES], { minLength: 1 });
  const suffix = fc.constantFrom('', GENERAL_ADVICE_SUFFIX);

  test('any distinct names in any order, joined by " + ", optional suffix, is accepted', () => {
    fc.assert(
      fc.property(names, suffix, (ns, s) => {
        expect(source.safeParse(ns.join(' + ') + s).success).toBe(true);
      }),
    );
  });

  test('a repeated name is rejected', () => {
    fc.assert(
      fc.property(names, fc.nat(), fc.nat(), suffix, (ns, pick, at, s) => {
        const withDup = [...ns];
        withDup.splice(at % (ns.length + 1), 0, ns[pick % ns.length]!);
        expect(source.safeParse(withDup.join(' + ') + s).success).toBe(false);
      }),
    );
  });

  test('any other separator is rejected', () => {
    const sep = fc.constantFrom('+', ' +', '+ ', '  +  ', ', ', ' & ', ' and ', ' / ');
    fc.assert(
      fc.property(
        fc.shuffledSubarray([...SOURCE_NAMES], { minLength: 2 }),
        sep,
        suffix,
        (ns, j, s) => {
          expect(source.safeParse(ns.join(j) + s).success).toBe(false);
        },
      ),
    );
  });

  test('padding or a changed case is rejected', () => {
    const spoil = fc.constantFrom(
      (v: string) => ` ${v}`,
      (v: string) => `${v} `,
      (v: string) => v.toLowerCase(),
      (v: string) => v.toUpperCase(),
    );
    fc.assert(
      fc.property(names, suffix, spoil, (ns, s, f) => {
        const valid = ns.join(' + ') + s;
        fc.pre(f(valid) !== valid); // "WHO AQG 2021" is already upper case
        expect(source.safeParse(f(valid)).success).toBe(false);
      }),
    );
  });
});
