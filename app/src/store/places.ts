import {
  MAX_PLACES,
  PLACE_NAME_MAX,
  placeName,
  ProviderId,
  sameCity,
  type LatLon,
} from '@airtruth/aqi';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { randomId } from '../platform/crypto';
import { finishHydration, storage, zustandStorage, type KeyValueStore } from './storage';

interface PlaceBase {
  key: string;
  name: string;
  /** Threshold pushes for this place; the morning digest covers every place. */
  alerts: boolean;
  createdAt: number;
}

export type StationPlace = PlaceBase & {
  kind: 'station';
  provider: ProviderId;
  stationId: string;
  lat: number;
  lon: number;
};
export type PointPlace = PlaceBase & { kind: 'point'; lat: number; lon: number };
/** lat/lon is the city's centroid when it was saved; findCity matches it later (Task 13). */
export type CityPlace = PlaceBase & { kind: 'city'; city: string; lat: number; lon: number };
export type Place = StationPlace | PointPlace | CityPlace;

/** Omit applied to each member of a union, so the kinds stay apart. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewPlace = DistributiveOmit<Place, 'key' | 'createdAt'>;

export class PlacesFullError extends Error {
  constructor() {
    super(`at most ${MAX_PLACES} places`);
  }
}

export class PlaceNameError extends Error {
  constructor() {
    super('a place needs a name');
  }
}

/** A place the store could not restore on the next launch, e.g. a NaN or out-of-range coordinate. */
export class PlaceInvalidError extends Error {
  constructor() {
    super('a place needs valid coordinates and fields');
  }
}

export interface PlacesState {
  places: Place[];
  selectedKey: string | null;
  add(p: NewPlace): Place;
  /** add, then select the place add returned; throws what add throws, selecting nothing (Task 15, D9). */
  addAndSelect(p: NewPlace): Place;
  /**
   * Moves a saved point to `at` (Task 15, D8); other kinds and unknown keys are
   * ignored. Throws PlaceInvalidError for a position the store could not restore.
   */
  relocate(key: string, at: LatLon): void;
  remove(key: string): void;
  rename(key: string, name: string): void;
  reorder(keys: string[]): void;
  toggleAlerts(key: string): void;
  select(key: string | null): void;
}

type StoredPlaces = Pick<PlacesState, 'places' | 'selectedKey'>;

const KEY = 'places';

const base = {
  key: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  name: z.string().min(1).max(PLACE_NAME_MAX),
  alerts: z.boolean(),
  createdAt: z.number(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
};
const StoredPlace = z.discriminatedUnion('kind', [
  z.object({
    ...base,
    kind: z.literal('station'),
    provider: ProviderId,
    stationId: z.string().min(1).max(64),
  }),
  z.object({ ...base, kind: z.literal('point') }),
  z.object({ ...base, kind: z.literal('city'), city: z.string().min(1) }),
]);

// Invalid entries are dropped one by one and the rest keep their order; the
// selection survives only if it still names a kept place (plan D4, P5).
function restore(persisted: unknown): StoredPlaces & { repaired: boolean } {
  const raw = (persisted ?? {}) as { places?: unknown; selectedKey?: unknown };
  const places: Place[] = [];
  for (const entry of Array.isArray(raw.places) ? raw.places : []) {
    const parsed = StoredPlace.safeParse(entry);
    if (parsed.success && !places.some((p) => p.key === parsed.data.key)) places.push(parsed.data);
  }
  const selectedKey = places.some((p) => p.key === raw.selectedKey)
    ? (raw.selectedKey as string)
    : null;
  // Stored places are written in the schema's own shape, so any difference
  // means something was dropped or cleaned. Empty storage needs no write.
  const repaired =
    persisted != null &&
    JSON.stringify({ places, selectedKey }) !==
      JSON.stringify({ places: raw.places, selectedKey: raw.selectedKey });
  return { places, selectedKey, repaired };
}

// The same station, or the same city by findCity's rule (sameCity), is one
// place: tapping a result twice must not take two of the ten slots (plan D8).
// Points are never merged.
function sameAs(saved: Place, p: NewPlace): boolean {
  if (saved.kind === 'station' && p.kind === 'station') {
    return saved.provider === p.provider && saved.stationId === p.stationId;
  }
  if (saved.kind === 'city' && p.kind === 'city') return sameCity(saved, p);
  return false;
}

function nameOf(raw: string): string {
  const name = placeName(raw);
  if (name === null) throw new PlaceNameError();
  return name;
}

export function createPlacesStore(
  kv: KeyValueStore,
  deps: { now?: () => number; newKey?: () => string } = {},
) {
  const now = deps.now ?? Date.now;
  const newKey = deps.newKey ?? (() => randomId(12));
  const update = (places: Place[], key: string, change: (p: Place) => Place) =>
    places.map((p) => (p.key === key ? change(p) : p));
  // Set by merge when the stored blob had entries to drop or clean.
  let repaired = false;

  const store = create<PlacesState>()(
    persist(
      (set, get) => ({
        places: [],
        selectedKey: null,
        add: (p) => {
          const { places } = get();
          const existing = places.find((saved) => sameAs(saved, p));
          if (existing) return existing;
          if (places.length >= MAX_PLACES) throw new PlacesFullError();
          const name = nameOf(p.name);
          let key = newKey();
          while (places.some((saved) => saved.key === key)) key = newKey();
          // Checked against the schema restore() uses, so a place that would be
          // dropped on the next launch (NaN, out-of-range) fails here instead.
          const parsed = StoredPlace.safeParse({ ...p, name, key, createdAt: now() });
          if (!parsed.success) throw new PlaceInvalidError();
          const place = parsed.data;
          set({ places: [...places, place] });
          return place;
        },
        addAndSelect: (p) => {
          const place = get().add(p);
          set({ selectedKey: place.key });
          return place;
        },
        relocate: (key, { lat, lon }) => {
          const saved = get().places.find((p) => p.key === key);
          if (saved?.kind !== 'point') return;
          // The same check add makes, so a moved point survives the next launch.
          const parsed = StoredPlace.safeParse({ ...saved, lat, lon });
          if (!parsed.success) throw new PlaceInvalidError();
          const moved = parsed.data;
          set(({ places }) => ({ places: update(places, key, () => moved) }));
        },
        remove: (key) =>
          set(({ places, selectedKey }) => ({
            places: places.filter((p) => p.key !== key),
            selectedKey: selectedKey === key ? null : selectedKey,
          })),
        rename: (key, raw) => {
          if (!get().places.some((p) => p.key === key)) return;
          const name = nameOf(raw);
          set(({ places }) => ({ places: update(places, key, (p) => ({ ...p, name })) }));
        },
        reorder: (keys) => {
          const { places } = get();
          const byKey = new Map(places.map((p) => [p.key, p]));
          if (
            keys.length !== places.length ||
            new Set(keys).size !== keys.length ||
            !keys.every((k) => byKey.has(k))
          ) {
            throw new Error('reorder needs every saved place key exactly once');
          }
          set({ places: keys.flatMap((k) => byKey.get(k) ?? []) });
        },
        toggleAlerts: (key) =>
          set(({ places }) => ({
            places: update(places, key, (p) => ({ ...p, alerts: !p.alerts })),
          })),
        select: (key) => {
          if (key === null || get().places.some((p) => p.key === key)) set({ selectedKey: key });
        },
      }),
      {
        name: KEY,
        version: 1,
        storage: zustandStorage<StoredPlaces>(kv),
        partialize: ({ places, selectedKey }) => ({ places, selectedKey }),
        // Another version reaches merge, which validates it, instead of being dropped.
        migrate: (persisted) => persisted as StoredPlaces,
        merge: (persisted, current) => {
          const { places, selectedKey, repaired: changed } = restore(persisted);
          repaired = changed;
          return { ...current, places, selectedKey };
        },
      },
    ),
  );
  // persist writes only on a change; save the cleaned blob now so the next
  // launch does not repair the same one again.
  if (repaired) store.setState({});
  finishHydration(store);
  return store;
}

export const usePlaces = createPlacesStore(storage);
