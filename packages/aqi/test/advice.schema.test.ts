import { describe, expect, test } from 'vitest';
import { BANDS } from '../src';
import {
  AdviceSchema,
  BAND_KEYS,
  checkAdviceFile,
  GENERAL_ADVICE_SUFFIX,
  GROUPS,
} from '../src/advice/schema';

interface Draft {
  language: string;
  disclaimer: string;
  entries: Record<string, Record<string, Record<string, string>>>;
}

const ok = {
  effects: 'x',
  mask: 'x',
  outdoors: 'x',
  indoors: 'x',
  watch_for: 'x',
  source: 'CPCB National AQI',
};

/**
 * A schema-valid file: every band × group present, every field 'x', except
 * that the group entries' mask is 'y' so they do not repeat the general one.
 */
function validFile(): Draft {
  return {
    language: 'en',
    disclaimer: 'General guidance, not medical advice.',
    entries: Object.fromEntries(
      BANDS.map((b) => [
        b.band,
        Object.fromEntries(
          GROUPS.map((g) => [g, g === 'general' ? { ...ok } : { ...ok, mask: 'y' }]),
        ),
      ]),
    ),
  };
}

/** Makes `group` repeat the general precautions for `band`. */
function repeatGeneral(f: Draft, band: string, group: string): void {
  f.entries[band]![group] = { ...f.entries[band]!.general!, effects: 'z' };
}

describe('advice keys', () => {
  test('BAND_KEYS matches BANDS order', () => {
    expect(BAND_KEYS).toEqual(BANDS.map((b) => b.band));
  });

  test('GROUPS are in the spec order', () => {
    expect(GROUPS).toEqual(['general', 'children', 'asthma_copd', 'elderly', 'heart', 'pregnant']);
  });
});

describe('checkAdviceFile', () => {
  test('a valid file has no problems', () => {
    expect(checkAdviceFile('en', validFile())).toEqual([]);
  });

  test('a file missing severe.heart fails with that path', () => {
    const f = validFile();
    delete f.entries.severe!.heart;
    expect(checkAdviceFile('en', f)).toEqual([expect.stringMatching(/^entries\.severe\.heart: /)]);
  });

  test.each<[string, (f: Draft) => void, RegExp]>([
    [
      'unknown group',
      (f) => void (f.entries.good!.asthma = f.entries.good!.general!),
      /^entries\.good: .*"asthma"/,
    ],
    ['unknown band', (f) => void (f.entries.Severe = f.entries.severe!), /^entries: .*"Severe"/],
    [
      'unknown field',
      (f) => void (f.entries.good!.general!.notes = 'x'),
      /^entries\.good\.general: .*"notes"/,
    ],
    [
      'blank field',
      (f) => void (f.entries.good!.general!.mask = '   '),
      /^entries\.good\.general\.mask: /,
    ],
    [
      'mask over 140',
      (f) => void (f.entries.good!.general!.mask = 'a'.repeat(141)),
      /^entries\.good\.general\.mask: /,
    ],
    [
      'watch_for over 160',
      (f) => void (f.entries.good!.general!.watch_for = 'a'.repeat(161)),
      /^entries\.good\.general\.watch_for: /,
    ],
    [
      'effects over 200',
      (f) => void (f.entries.good!.general!.effects = 'a'.repeat(201)),
      /^entries\.good\.general\.effects: /,
    ],
  ])('rejects %s at its path', (_name, mutate, path) => {
    const f = validFile();
    mutate(f);
    expect(checkAdviceFile('en', f)).toEqual([expect.stringMatching(path)]);
  });

  test('accepts the longest allowed fields', () => {
    const f = validFile();
    f.entries.good!.general!.mask = 'a'.repeat(140);
    f.entries.good!.general!.effects = 'a'.repeat(200);
    f.entries.good!.general!.watch_for = 'a'.repeat(160);
    expect(checkAdviceFile('en', f)).toEqual([]);
  });

  test('language must match the file name', () => {
    expect(checkAdviceFile('hi', validFile())).toEqual(['language: expected "hi", got "en"']);
  });

  test('a non-object is reported at the root', () => {
    expect(checkAdviceFile('en', null)).toEqual([expect.stringMatching(/^\(root\): /)]);
  });

  test.each(['mai', 'kok', 'hi'])('accepts the language code %j', (code) => {
    const f = validFile();
    f.language = code;
    expect(checkAdviceFile(code, f)).toEqual([]);
  });

  test.each(['EN', 'e', 'maith', 'en-IN'])('rejects the language code %j', (code) => {
    const f = validFile();
    f.language = code;
    expect(checkAdviceFile(code, f)).toEqual([expect.stringMatching(/^language: /)]);
  });
});

describe('general advice suffix', () => {
  const suffixed = `CPCB National AQI${GENERAL_ADVICE_SUFFIX}`;

  test('accepts a group that repeats the general precautions and says so', () => {
    const f = validFile();
    repeatGeneral(f, 'poor', 'children');
    f.entries.poor!.children!.source = suffixed;
    expect(checkAdviceFile('en', f)).toEqual([]);
  });

  test('rejects a suffix on a group whose precautions differ', () => {
    const f = validFile();
    f.entries.poor!.children!.source = suffixed;
    expect(checkAdviceFile('en', f)).toEqual([
      expect.stringMatching(/^entries\.poor\.children\.source: /),
    ]);
  });

  test('rejects a group that repeats the general precautions without the suffix', () => {
    const f = validFile();
    repeatGeneral(f, 'severe', 'heart');
    expect(checkAdviceFile('en', f)).toEqual([
      expect.stringMatching(/^entries\.severe\.heart\.source: /),
    ]);
  });

  test('rejects the suffix on the general entry', () => {
    const f = validFile();
    f.entries.good!.general!.source = suffixed;
    expect(checkAdviceFile('en', f)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^entries\.good\.general\.source: /)]),
    );
  });
});

describe('advice source', () => {
  test.each([
    'CPCB',
    'CPCB blog',
    'see CPCB National AQI page',
    'CPCB National AQI + CPCB National AQI',
    'CPCB National AQI +',
    ' (general advice)',
    '',
  ])('rejects source %j', (source) => {
    expect(AdviceSchema.safeParse({ ...ok, source }).success).toBe(false);
  });

  test.each([
    'WHO AQG 2021',
    'CPCB National AQI + MoHFW air pollution advisory',
    'MoHFW air pollution advisory (general advice)',
    'CPCB National AQI + MoHFW air pollution advisory (general advice)',
  ])('accepts source %j', (source) => {
    expect(AdviceSchema.safeParse({ ...ok, source }).success).toBe(true);
  });
});
