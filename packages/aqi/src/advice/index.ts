// Health advice lookup (spec §10). The file is parsed once at load; CI runs
// the same schema (`pnpm check:advice`), so a parse failure here means a file
// that skipped CI.
import type { Band } from '../breakpoints';
import en from './en.json';
import { AdviceFileSchema, type Advice, type AdviceFile, type Group } from './schema';

/** Shown on every advice card. */
export const DISCLAIMER_EN = 'General guidance, not medical advice.';

function deepFreeze<T extends object>(value: T): Readonly<T> {
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) deepFreeze(child);
  }
  return Object.freeze(value);
}

const EN: Readonly<AdviceFile> = deepFreeze(AdviceFileSchema.parse(en));

/**
 * Advice for a band and group. The object is frozen and shared, so callers
 * must not mutate it. `language` accepts only 'en' until a second file exists.
 */
export function getAdvice(band: Band, group: Group, _language: 'en' = 'en'): Readonly<Advice> {
  return EN.entries[band][group];
}
