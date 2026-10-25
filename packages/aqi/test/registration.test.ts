import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  DigestTimeSchema,
  InstallIdSchema,
  MAX_PLACES,
  PLACE_NAME_MAX,
  PlaceSchema,
  placeName,
  RegistrationSchema,
  roundCoord,
} from '../src/index';

const point = (key: string, lat = 28.5512005, lon = 77.2735737) => ({
  kind: 'point',
  key,
  name: 'Home',
  alerts: true,
  lat,
  lon,
});
const station = {
  kind: 'station',
  key: 'school',
  name: "Riya's school",
  alerts: false,
  provider: 'cpcb',
  stationId: '103',
};
const valid = {
  pushToken: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]',
  tz: 'Asia/Kolkata',
  digestTime: '07:30',
  digestEnabled: true,
  thresholdBand: 'very_poor',
  places: [point('home'), station],
  consentAt: '2026-10-24T12:00:00.000Z',
};

describe('RegistrationSchema', () => {
  test('a valid registration parses, with coordinates rounded to 3 decimals', () => {
    const r = RegistrationSchema.parse(valid);
    expect(r.places[0]).toEqual({
      kind: 'point',
      key: 'home',
      name: 'Home',
      alerts: true,
      lat: 28.551,
      lon: 77.274,
    });
    expect(r.places[1]).toEqual(station);
  });

  test.each([
    ['push token abc', { pushToken: 'abc' }],
    ['tz +05:30', { tz: '+05:30' }],
    ['tz Mars/Phobos', { tz: 'Mars/Phobos' }],
    ['tz empty', { tz: '' }],
    ['digestTime 7:30', { digestTime: '7:30' }],
    ['digestTime 24:00', { digestTime: '24:00' }],
    ['11 places', { places: Array.from({ length: MAX_PLACES + 1 }, (_, i) => point(`p${i}`)) }],
    ['duplicate place keys', { places: [point('home'), point('home')] }],
    ['place key with a space', { places: [point('my home')] }],
    ['place without alerts', { places: [{ ...station, alerts: undefined }] }],
    ['name of 41 characters', { places: [{ ...station, name: 'x'.repeat(41) }] }],
    ['blank name', { places: [{ ...station, name: '   ' }] }],
    ['lat NaN', { places: [point('home', Number.NaN)] }],
    ['lat Infinity', { places: [point('home', Number.POSITIVE_INFINITY)] }],
    ['lat 91', { places: [point('home', 91)] }],
    ['unknown provider', { places: [{ ...station, provider: 'purpleair' }] }],
    ['consentAt without offset', { consentAt: '2026-10-24T12:00:00' }],
    ['extra top-level key', { extra: 1 }],
  ])('%s is rejected', (_name, patch) => {
    expect(RegistrationSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });

  test('ExpoPushToken and ExponentPushToken are both accepted', () => {
    for (const pushToken of ['ExpoPushToken[abc-123_X]', 'ExponentPushToken[abc-123_X]']) {
      expect(RegistrationSchema.safeParse({ ...valid, pushToken }).success).toBe(true);
    }
  });

  test('Asia/Calcutta and UTC are accepted time zones', () => {
    for (const tz of ['Asia/Calcutta', 'UTC', 'America/Argentina/Buenos_Aires']) {
      expect(RegistrationSchema.safeParse({ ...valid, tz }).success).toBe(true);
    }
  });

  test('names are trimmed', () => {
    const r = RegistrationSchema.parse({ ...valid, places: [{ ...station, name: '  School  ' }] });
    expect(r.places[0]?.name).toBe('School');
  });
});

describe('roundCoord', () => {
  test.each([
    [28.5512005, 28.551],
    [-0.0004, 0],
    [12.3456, 12.346],
    [-12.3456, -12.346],
    [90, 90],
  ])('roundCoord(%d) is %d', (x, expected) => {
    expect(roundCoord(x)).toBe(expected);
  });

  test('never returns -0, and keeps NaN as NaN', () => {
    expect(Object.is(roundCoord(-0.0004), 0)).toBe(true);
    expect(Number.isNaN(roundCoord(Number.NaN))).toBe(true);
  });

  test('stays within half a thousandth and lands on a thousandth', () => {
    fc.assert(
      fc.property(fc.double({ min: -180, max: 180, noNaN: true }), (x) => {
        const r = roundCoord(x);
        expect(Math.abs(r - x)).toBeLessThanOrEqual(0.0005 + 1e-9);
        expect(Math.abs(r * 1000 - Math.round(r * 1000))).toBeLessThan(1e-6);
      }),
    );
  });
});

describe('InstallIdSchema', () => {
  test.each([
    ['15 characters', 'a'.repeat(15), false],
    ['16 characters', 'a'.repeat(16), true],
    ['64 characters', 'A_-'.repeat(21) + 'z', true],
    ['65 characters', 'a'.repeat(65), false],
    ['a slash', 'abcdefghijklmno/', false],
  ])('%s', (_name, id, ok) => {
    expect(InstallIdSchema.safeParse(id).success).toBe(ok);
  });
});

describe('placeName', () => {
  test.each([
    ['  Home  ', 'Home'],
    ['', null],
    ['   ', null],
    ['a'.repeat(41), 'a'.repeat(40)],
    // The cut at 40 leaves a trailing space, which is trimmed too.
    ['a'.repeat(39) + ' b', 'a'.repeat(39)],
    // The cut would split the surrogate pair, so the half is dropped.
    ['a'.repeat(39) + '😀', 'a'.repeat(39)],
    // Lone surrogates anywhere in the input are dropped as well.
    ['ab\uD83D', 'ab'],
    ['ab\uDE00', 'ab'],
    ['a\uD83Db', 'ab'],
    ['\uDE00\uD83D', null],
    ['😀'.repeat(20), '😀'.repeat(20)],
  ])('placeName(%j) is %j', (raw, expected) => {
    expect(placeName(raw)).toBe(expected);
  });

  // Lone surrogate: a high one not followed by a low one, or a low one not
  // preceded by a high one.
  const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  // Single UTF-16 code units, so the input can hold lone surrogates and split pairs.
  const codeUnit = fc.nat(0xffff).map((n) => String.fromCharCode(n));
  const raws = fc.oneof(
    fc.string({ unit: 'binary', maxLength: 120 }),
    fc.string({ unit: codeUnit, maxLength: 120 }),
  );

  test('a placeName result is well-formed and satisfies PlaceSchema names', () => {
    fc.assert(
      fc.property(raws, (raw) => {
        const name = placeName(raw);
        if (name === null) return true;
        return (
          name.length <= PLACE_NAME_MAX &&
          name === name.trim() &&
          !LONE_SURROGATE.test(name) &&
          PlaceSchema.safeParse({ ...point('k'), name }).success
        );
      }),
    );
  });
});

describe('DigestTimeSchema', () => {
  test.each(['07:30', '00:00', '23:59'])('accepts %s', (t) => {
    expect(DigestTimeSchema.safeParse(t).success).toBe(true);
  });

  test.each(['7:30', '24:00', '07:60', '07:30 ', ''])('rejects %j', (t) => {
    expect(DigestTimeSchema.safeParse(t).success).toBe(false);
  });
});
