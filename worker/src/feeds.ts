// The proxy feed (A1): every cached station in one response, for the app's
// `dataPath: 'proxy'` (Task 11b).
import { getMeta } from './db';
import { log } from './log';
import { feedRowKey, PROVIDERS, readFeedsState } from './oaq';

/** Clients may keep it 5 minutes; workers.dev has no edge cache of its own. */
export const FEEDS_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=600';

/**
 * `{"generatedAt":…,"stations":[…]}` from the five cached rows, spliced as
 * text: each row is a JSON array that refreshFeeds wrote after validating
 * it, and parsing 1,500 stations again would cost the CPU Workers Free does
 * not have. Missing and empty rows are skipped. Null until a round has
 * succeeded.
 */
export async function feedsLatestBody(db: D1Database): Promise<string | null> {
  const state = await readFeedsState(db);
  if (state?.refreshedAt == null) return null;
  const rows = await Promise.all(PROVIDERS.map((p) => getMeta(db, feedRowKey(p))));
  const parts: string[] = [];
  rows.forEach((raw, i) => {
    if (raw === null) return;
    const text = raw.trim();
    if (!text.startsWith('[') || !text.endsWith(']')) {
      log('feed_row_corrupt', { provider: PROVIDERS[i] });
      return;
    }
    const inner = text.slice(1, -1).trim();
    if (inner !== '') parts.push(inner);
  });
  const generatedAt = JSON.stringify(new Date(state.refreshedAt * 1000).toISOString());
  return `{"generatedAt":${generatedAt},"stations":[${parts.join(',')}]}`;
}
