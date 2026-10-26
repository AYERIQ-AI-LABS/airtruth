// Search over every city and station of the five networks (Task 15, D1, D4–D6).
// Pure: the index is built once per stations snapshot, and a query only matches
// strings against it. Bands, AQI, validity and city groups come from @airtruth/aqi.
import {
  cityKey,
  cityLookup,
  cityRows,
  computeAqi,
  concentrationsOf,
  hasLocation,
  isReporting,
  type AqiResult,
  type CityGroup,
  type Located,
} from '@airtruth/aqi';

import { stationKey, type StationsSnapshot } from '../hooks/useNearest';

/** At most this many stations, and this many cities, per query (master plan, D4). */
export const SEARCH_MAX = 30;

export interface CityResult {
  /** Unique within one snapshot's index. */
  key: string;
  group: CityGroup;
  /** cityAverage's AQI; null when none of its monitors reports ("No current reading"). */
  aqi: AqiResult | null;
  /** Reporting monitors averaged; 0 without a reading. */
  count: number;
  /** The first station's name when another city row has the same name, else null. */
  near: string | null;
}

export interface StationResult {
  key: string;
  station: Located;
  /** Its AQI when reporting as of the data's fetch time, else null (D6). */
  aqi: AqiResult | null;
  /** The city row it is listed under. */
  city: CityResult;
}

export interface StationSection {
  city: CityResult;
  stations: StationResult[];
}

export interface SearchResults {
  cities: CityResult[];
  stations: StationResult[];
  /** `stations` grouped by city, in the order their best match appears. */
  sections: StationSection[];
}

interface Entry<T> {
  result: T;
  /** normalise(name), and for a station normalise(city). */
  name: string;
  city: string;
  /** Feed order, the last tie-breaker. */
  order: number;
}

export interface SearchIndex {
  readonly cities: readonly Entry<CityResult>[];
  readonly stations: readonly Entry<StationResult>[];
}

export const EMPTY_RESULTS: SearchResults = Object.freeze({
  cities: [],
  stations: [],
  sections: [],
}) as SearchResults;

/** Trimmed, lowercased, runs of white space collapsed. */
export function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * A letter, combining mark or number in any script (review pass 1, N3): after one, a
 * match is inside a word. A space, comma or hyphen starts a word. Devanagari has no
 * case, so a case test would read its vowel signs as word breaks.
 */
const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;
const isWordChar = (c: string) => WORD_CHAR.test(c);

/**
 * 0 when `field` starts with `q`, 1 when a word in it does, 2 when it contains `q`
 * anywhere else, null when it does not contain it (spec §7.3: prefix and contains).
 */
export function matchRank(field: string, q: string): number | null {
  let best: number | null = null;
  for (let i = field.indexOf(q); i !== -1; i = field.indexOf(q, i + 1)) {
    if (i === 0) return 0;
    const r = isWordChar(field.charAt(i - 1)) ? 2 : 1;
    if (best === null || r < best) best = r;
  }
  return best;
}

const better = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : Math.min(a, b);

/** Rank, then name in code-unit order (no Intl, Task 14 D15), then feed order. */
function ranked<T>(entries: readonly Entry<T>[], score: (e: Entry<T>) => number | null) {
  const hits: { entry: Entry<T>; rank: number }[] = [];
  for (const entry of entries) {
    const r = score(entry);
    if (r !== null) hits.push({ entry, rank: r });
  }
  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.entry.name < b.entry.name ? -1 : a.entry.name > b.entry.name ? 1 : 0) ||
      a.entry.order - b.entry.order,
  );
  return hits.map((h) => h.entry.result);
}

/**
 * The city rows of @airtruth/aqi's cityRows (D5), as results: the AQI and count of
 * the average, and the first station's name when two rows share a name.
 */
function cityResults(snapshot: StationsSnapshot): CityResult[] {
  const rows = cityRows(snapshot.stations, snapshot.asOf, snapshot.groups);
  const named = new Map<string, number>();
  for (const { group } of rows) {
    named.set(cityKey(group.city), (named.get(cityKey(group.city)) ?? 0) + 1);
  }
  return rows.map(({ group, average }, i) => ({
    key: `city-${i}`,
    group,
    aqi: average?.aqi ?? null,
    count: average?.count ?? 0,
    near: (named.get(cityKey(group.city)) ?? 0) > 1 ? (group.stations[0]?.name ?? null) : null,
  }));
}

function build(snapshot: StationsSnapshot): SearchIndex {
  const rows = cityResults(snapshot);
  const cityOf = cityLookup(rows);
  const stations: Entry<StationResult>[] = [];
  snapshot.stations.forEach((s, order) => {
    // A station without coordinates cannot be saved or measured (D6, P4).
    if (!hasLocation(s)) return;
    // Every located station has a row: its own group, or the reporting one it joins.
    const city = cityOf(s);
    if (city === null) return;
    const aqi = isReporting(s, snapshot.asOf) ? computeAqi(concentrationsOf(s)) : null;
    stations.push({
      result: { key: stationKey(s.provider, s.id), station: s, aqi, city },
      name: normalise(s.name),
      city: normalise(s.city),
      order,
    });
  });
  return {
    cities: rows.map((result, order) => {
      const name = normalise(result.group.city);
      return { result, name, city: name, order };
    }),
    stations,
  };
}

// Keyed on the snapshot, itself one per stations result, so Search builds its
// index once per data update however often the query changes (#67, D14).
const indexes = new WeakMap<StationsSnapshot, SearchIndex>();

/** The searchable cities and stations of one snapshot, built once and cached (D14). */
export function searchIndex(snapshot: StationsSnapshot): SearchIndex {
  const cached = indexes.get(snapshot);
  if (cached) return cached;
  const index = build(snapshot);
  indexes.set(snapshot, index);
  return index;
}

/**
 * The matches for `query` (D4): a station whose name or city contains it, a city
 * whose name does, ranked, at most SEARCH_MAX each. The cities are the name
 * matches, then the cities of the stations found.
 */
export function search(index: SearchIndex, query: string): SearchResults {
  const q = normalise(query);
  if (q === '') return EMPTY_RESULTS;
  const stations = ranked(index.stations, (e) =>
    better(matchRank(e.name, q), matchRank(e.city, q)),
  ).slice(0, SEARCH_MAX);
  const cities = ranked(index.cities, (e) => matchRank(e.name, q));
  const seen = new Set(cities);
  for (const s of stations) {
    if (!seen.has(s.city)) {
      seen.add(s.city);
      cities.push(s.city);
    }
  }
  const sections = new Map<CityResult, StationResult[]>();
  for (const s of stations) sections.set(s.city, [...(sections.get(s.city) ?? []), s]);
  return {
    cities: cities.slice(0, SEARCH_MAX),
    stations,
    sections: [...sections].map(([city, list]) => ({ city, stations: list })),
  };
}
