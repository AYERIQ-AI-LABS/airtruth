// Alert registration: what the app sends to `PUT /v1/alerts/:installId` and
// what the worker stores. One schema, imported by both, so they cannot drift.
import { z } from 'zod';
import { parseTimestamp, ProviderId } from './station';

/** At most this many places per registration (spec §7.2, Task 12's store limit). */
export const MAX_PLACES = 10;
export const THRESHOLD_BANDS = ['poor', 'very_poor', 'severe'] as const;

/**
 * Half away from zero to 3 decimals (about 100 m), so coordinates are coarse
 * before they leave the phone. `+ 0` turns -0 into 0 and keeps NaN as NaN.
 */
export function roundCoord(x: number): number {
  return (Math.sign(x) * Math.round(Math.abs(x) * 1000)) / 1000 + 0;
}

/** Longest place name, in UTF-16 code units (`String.length`). */
export const PLACE_NAME_MAX = 40;

// A high surrogate with no low one after it, or a low one with no high one before it.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * The name the app stores and sends: lone surrogates removed, trimmed and cut
 * to PLACE_NAME_MAX. A high surrogate the cut leaves at the end (half an
 * emoji) is dropped too. `null` when nothing is left.
 */
export function placeName(raw: string): string | null {
  let name = raw.replace(LONE_SURROGATE, '').trim().slice(0, PLACE_NAME_MAX);
  if (/[\uD800-\uDBFF]$/.test(name)) name = name.slice(0, -1);
  name = name.trimEnd();
  return name === '' ? null : name;
}

/** Local `HH:MM`, 24-hour. */
export const DigestTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

/** Generated once per install on the phone (Task 12). */
export const InstallIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

const coord = (limit: number) => z.number().min(-limit).max(limit).transform(roundCoord);

const placeBase = {
  key: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  // Shown only in the user's own pushes ("Riya's school is Very Poor").
  name: z.string().trim().min(1).max(PLACE_NAME_MAX),
  /** Threshold pushes for this place; the morning digest covers every place. */
  alerts: z.boolean(),
};

export const PlaceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...placeBase,
    kind: z.literal('station'),
    provider: ProviderId,
    stationId: z.string().min(1).max(64),
  }),
  z.strictObject({ ...placeBase, kind: z.literal('point'), lat: coord(90), lon: coord(180) }),
]);
export type Place = z.output<typeof PlaceSchema>;

// Intl also accepts offsets such as "+05:30"; the name must look like IANA too.
const IANA_SHAPE = /^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)*$/;
function isTimeZone(tz: string): boolean {
  if (!IANA_SHAPE.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const RegistrationSchema = z.strictObject({
  pushToken: z.string().regex(/^Expo(?:nent)?PushToken\[[^\]\s]{1,200}\]$/),
  tz: z.string().refine(isTimeZone, 'tz must be an IANA time zone'),
  digestTime: DigestTimeSchema,
  digestEnabled: z.boolean(),
  thresholdBand: z.enum(THRESHOLD_BANDS),
  places: z
    .array(PlaceSchema)
    .max(MAX_PLACES)
    .refine((ps) => new Set(ps.map((p) => p.key)).size === ps.length, 'place keys must be unique'),
  /** When the user turned alerts on (S9: consent is recorded with a timestamp). */
  consentAt: z
    .string()
    .refine((t) => parseTimestamp(t) !== null, 'consentAt must be a date-time with a UTC offset'),
});
export type Registration = z.output<typeof RegistrationSchema>;
