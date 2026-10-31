import {
  DigestTimeSchema,
  GROUPS,
  InstallIdSchema,
  MAP_ENGINES,
  THRESHOLD_BANDS,
  type Group,
  type MapEngine,
} from '@airtruth/aqi';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { randomId } from '../platform/crypto';
import type { ThemeSetting } from '../theme/tokens';
import { finishHydration, storage, zustandStorage, type KeyValueStore } from './storage';

export type ThresholdBand = (typeof THRESHOLD_BANDS)[number];

export interface Settings {
  group: Group;
  theme: ThemeSetting;
  digestEnabled: boolean;
  digestTime: string;
  thresholdBand: ThresholdBand;
  crashReports: boolean;
  onboarded: boolean;
  /** The user's map engine; undefined follows the remote config's default (Task 16, D10). */
  mapEngine: MapEngine | undefined;
  /** Generated once per install; the alert registration id (Task 8). */
  installId: string;
}

/** Everything `set` may change; the installId is not a user setting. */
export type SettingKey = Exclude<keyof Settings, 'installId'>;

export type SettingsState = Settings & {
  set<K extends SettingKey>(key: K, value: Settings[K]): void;
  /** A new installId, after the worker refused the old one with 403 (Task 19, D10). */
  resetInstallId(): void;
};

export const DEFAULT_SETTINGS: Omit<Settings, 'installId'> = {
  group: 'general',
  theme: 'system',
  digestEnabled: false,
  digestTime: '07:30',
  thresholdBand: 'very_poor',
  crashReports: false,
  onboarded: false,
  mapEngine: undefined,
};

const KEY = 'settings';
const THEMES = ['system', 'dark', 'light'] as const satisfies readonly ThemeSetting[];

// A stored blob is checked field by field: one bad field falls back to its
// default without resetting the others (plan D4, P5).
const StoredSettings = z.object({
  group: z.enum(GROUPS).catch(DEFAULT_SETTINGS.group),
  theme: z.enum(THEMES).catch(DEFAULT_SETTINGS.theme),
  digestEnabled: z.boolean().catch(DEFAULT_SETTINGS.digestEnabled),
  digestTime: DigestTimeSchema.catch(DEFAULT_SETTINGS.digestTime),
  thresholdBand: z.enum(THRESHOLD_BANDS).catch(DEFAULT_SETTINGS.thresholdBand),
  crashReports: z.boolean().catch(DEFAULT_SETTINGS.crashReports),
  onboarded: z.boolean().catch(DEFAULT_SETTINGS.onboarded),
  mapEngine: z.enum(MAP_ENGINES).optional().catch(undefined),
  installId: InstallIdSchema.optional().catch(undefined),
});

export function createSettingsStore(kv: KeyValueStore, deps: { newId?: () => string } = {}) {
  const newId = deps.newId ?? (() => randomId(32));
  // Set by merge when the stored blob needed a default somewhere.
  let repaired = false;
  const store = create<SettingsState>()(
    persist(
      (set) => ({
        ...DEFAULT_SETTINGS,
        // Filled below from storage, or drawn once if storage has none.
        installId: '',
        set: (key, value) => {
          if (key === 'digestTime') DigestTimeSchema.parse(value);
          set({ [key]: value } as Pick<Settings, typeof key>);
        },
        resetInstallId: () => set({ installId: newId() }),
      }),
      {
        name: KEY,
        version: 1,
        storage: zustandStorage<Settings>(kv),
        partialize: ({ set: _set, resetInstallId: _reset, ...settings }) => settings,
        // Another version reaches merge, which validates it, instead of being dropped.
        migrate: (persisted) => persisted as Settings,
        merge: (persisted, current) => {
          const parsed = StoredSettings.safeParse(persisted);
          if (!parsed.success) {
            repaired = true;
            return current;
          }
          const raw = persisted as Record<string, unknown>;
          repaired = Object.entries(parsed.data).some(([k, v]) => raw[k] !== v);
          const { installId, ...values } = parsed.data;
          return { ...current, ...values, installId: installId ?? current.installId };
        },
      },
    ),
  );
  // persist writes only on a change, so an id drawn here, or a blob merge had
  // to repair, would otherwise stay unsaved, and the next launch would draw a
  // new id or repair the same blob again (plan P2, P5).
  if (!InstallIdSchema.safeParse(store.getState().installId).success) {
    store.setState({ installId: newId() });
  } else if (repaired) {
    store.setState({});
  }
  finishHydration(store);
  return store;
}

export const useSettings = createSettingsStore(storage);
