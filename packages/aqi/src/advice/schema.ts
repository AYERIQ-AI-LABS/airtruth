// Health advice file schema (spec §10). Advice is data, one JSON file per
// language; CI rejects a file that is missing an entry, has an unknown key,
// cites anything but the named sources, or misuses the "(general advice)"
// suffix.
import { z } from 'zod';
import type { Band } from '../breakpoints';

/** Advice groups, in the order the app shows them. */
export const GROUPS = [
  'general',
  'children',
  'asthma_copd',
  'elderly',
  'heart',
  'pregnant',
] as const;
export type Group = (typeof GROUPS)[number];

/** The bands as a tuple for zod; a test pins it to `BANDS` order. */
export const BAND_KEYS = [
  'good',
  'satisfactory',
  'moderate',
  'poor',
  'very_poor',
  'severe',
] as const satisfies readonly Band[];

/** The only sources an entry may cite (`SOURCES.md` quotes them). */
export const SOURCE_NAMES = [
  'CPCB National AQI',
  'MoHFW air pollution advisory',
  'WHO AQG 2021',
] as const;

/** Marks a group entry whose mask, outdoors and indoors repeat the general entry. */
export const GENERAL_ADVICE_SUFFIX = ' (general advice)';

const SOURCE_JOIN = ' + ';

function isValidSource(source: string): boolean {
  const names = (
    source.endsWith(GENERAL_ADVICE_SUFFIX) ? source.slice(0, -GENERAL_ADVICE_SUFFIX.length) : source
  ).split(SOURCE_JOIN);
  return (
    names.every((n) => (SOURCE_NAMES as readonly string[]).includes(n)) &&
    new Set(names).size === names.length
  );
}

const text = (max: number) => z.string().trim().min(1).max(max);

export const AdviceSchema = z.strictObject({
  effects: text(200),
  mask: text(140),
  outdoors: text(140),
  indoors: text(140),
  // Longer than the other fields: the full p.15 I.12 symptom list plus a
  // group's own symptoms and medicines must fit (asthma_copd from Poor).
  watch_for: text(160),
  source: z.string().refine(isValidSource, {
    message: `must be ${SOURCE_NAMES.join(', ')} or a combination joined by "${SOURCE_JOIN}", optionally ending "${GENERAL_ADVICE_SUFFIX}"`,
  }),
});
export type Advice = z.infer<typeof AdviceSchema>;

/** True when `a` gives the same precautions (mask, outdoors, indoors) as `b`. */
function samePrecautions(a: Advice, b: Advice): boolean {
  return a.mask === b.mask && a.outdoors === b.outdoors && a.indoors === b.indoors;
}

export const AdviceFileSchema = z
  .strictObject({
    // ISO 639-1, or 639-2/3 for languages with no two-letter code (mai, kok).
    language: z.string().regex(/^[a-z]{2,3}$/),
    disclaimer: text(200),
    entries: z.record(z.enum(BAND_KEYS), z.record(z.enum(GROUPS), AdviceSchema)),
  })
  .superRefine((file, ctx) => {
    for (const band of BAND_KEYS) {
      const general = file.entries[band].general;
      for (const group of GROUPS) {
        const entry = file.entries[band][group];
        const marked = entry.source.endsWith(GENERAL_ADVICE_SUFFIX);
        const path = ['entries', band, group, 'source'];
        if (group === 'general') {
          if (marked) {
            ctx.addIssue({ code: 'custom', path, message: 'general cannot cite itself' });
          }
        } else if (marked !== samePrecautions(entry, general)) {
          ctx.addIssue({
            code: 'custom',
            path,
            message: marked
              ? `ends "${GENERAL_ADVICE_SUFFIX}" but the precautions differ from general`
              : `repeats the general precautions, so must end "${GENERAL_ADVICE_SUFFIX}"`,
          });
        }
      }
    }
  });
export type AdviceFile = z.infer<typeof AdviceFileSchema>;

/**
 * Problems with one advice file, one `path: message` line each; `[]` when
 * valid. `name` is the file's stem, which must equal its `language`.
 */
export function checkAdviceFile(name: string, data: unknown): string[] {
  const parsed = AdviceFileSchema.safeParse(data);
  if (!parsed.success) {
    return parsed.error.issues.map(
      (issue) => `${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`,
    );
  }
  return parsed.data.language === name
    ? []
    : [`language: expected "${name}", got "${parsed.data.language}"`];
}
