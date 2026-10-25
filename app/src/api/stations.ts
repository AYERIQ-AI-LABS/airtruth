import { FeedSchema, parseFeed, type ProviderId, type Station } from '@airtruth/aqi';

import { fetchJson } from './client';
import { PROVIDERS } from './config';
import type { ApiDeps } from './deps';
import { ApiError } from './errors';

export interface StationsResult {
  stations: Station[];
  /** Providers whose latest fetch failed; their previous stations are still in `stations`. */
  failed: ProviderId[];
  /** Epoch milliseconds. */
  fetchedAt: number;
}

export const feedPath = (p: ProviderId): string =>
  `provider=${p}/live/global/all_stations_latest.json`;

async function fetchProvider(deps: ApiDeps, p: ProviderId): Promise<Station[]> {
  const feed = parseFeed(await fetchJson(deps, feedPath(p), FeedSchema));
  // `rejected` is ignored in 1.0: there is no analytics to report it to.
  if (feed.provider !== p) throw new ApiError(0, 'invalid feed');
  return feed.stations;
}

/**
 * The five feeds, fetched in parallel and merged in `PROVIDERS` order. A
 * provider that fails keeps its stations from `previous` (as the worker
 * does), so one network down does not empty its part of the map. When all
 * five fail, the first provider's error is thrown and the caller keeps its data.
 */
export async function fetchAllStations(
  deps: ApiDeps,
  previous?: StationsResult,
): Promise<StationsResult> {
  const results = await Promise.all(
    PROVIDERS.map(async (p) => {
      try {
        return { ok: true as const, p, stations: await fetchProvider(deps, p) };
      } catch (error) {
        return { ok: false as const, p, error };
      }
    }),
  );
  const errors = results.flatMap((r) => (r.ok ? [] : [r.error]));
  if (errors.length === results.length) throw errors[0];
  const stations: Station[] = [];
  const failed: ProviderId[] = [];
  for (const r of results) {
    if (r.ok) {
      stations.push(...r.stations);
    } else {
      failed.push(r.p);
      stations.push(...(previous?.stations.filter((s) => s.provider === r.p) ?? []));
    }
  }
  return { stations, failed, fetchedAt: deps.now() };
}
