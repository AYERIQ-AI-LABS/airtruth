// Health advice lookup (spec §10). The file is parsed on the first lookup,
// not at import, so a bad file can only break advice, never the rest of the
// package. CI runs the same schema (`pnpm check:advice`), so a parse failure
// here means a file that skipped CI.
import type { Band } from '../breakpoints';
import en from './en.json';
import { AdviceFileSchema, type Advice, type AdviceFile, type Group } from './schema';

/**
 * Shown on every advice card. A literal, not read from en.json, so a bad file
 * cannot blank it; a test pins en.json's `disclaimer` to it.
 */
export const DISCLAIMER_EN = 'General guidance, not medical advice.';

function deepFreeze<T extends object>(value: T): Readonly<T> {
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) deepFreeze(child);
  }
  return Object.freeze(value);
}

let parsed: Readonly<AdviceFile> | undefined;

/**
 * Advice for a band and group. The object is frozen and shared, so callers
 * must not mutate it. `language` accepts only 'en' until a second file exists.
 * Throws if the advice file fails its schema.
 */
export function getAdvice(band: Band, group: Group, _language: 'en' = 'en'): Readonly<Advice> {
  parsed ??= deepFreeze(AdviceFileSchema.parse(en));
  return parsed.entries[band][group];
}
