import {
  DigestTimeSchema,
  GROUPS,
  InstallIdSchema,
  THRESHOLD_BANDS,
  type Group,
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
  /** Generated once per install; the alert registration id (Task 8). */
  installId: string;
}

/** Everything `set` may change; the installId is not a user setting. */
export type SettingKey = Exclude<keyof Settings, 'installId'>;

export type SettingsState = Settings & {
  set<K extends SettingKey>(key: K, value: Settings[K]): void;
};

export const DEFAULT_SETTINGS: Omit<Settings, 'installId'> = {
  group: 'general',
  theme: 'system',
  digestEnabled: false,
  digestTime: '07:30',
  thresholdBand: 'very_poor',
  crashReports: false,
  onboarded: false,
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
  installId: InstallIdSchema.optional().catch(undefined),
});

function storedInstallId(kv: KeyValueStore): unknown {
  try {
    return (JSON.parse(kv.getString(KEY) ?? 'null') as { state?: { installId?: unknown } } | null)
      ?.state?.installId;
  } catch {
    return undefined;
  }
}

export function createSettingsStore(kv: KeyValueStore, deps: { newId?: () => string } = {}) {
  const newId = deps.newId ?? (() => randomId(32));
  const store = create<SettingsState>()(
    persist(
      (set) => ({
        ...DEFAULT_SETTINGS,
        installId: newId(),
        set: (key, value) => {
          if (key === 'digestTime') DigestTimeSchema.parse(value);
          set({ [key]: value } as Pick<Settings, typeof key>);
        },
      }),
      {
        name: KEY,
        version: 1,
        storage: zustandStorage<Settings>(kv),
        partialize: ({ set: _set, ...settings }) => settings,
        // Another version reaches merge, which validates it, instead of being dropped.
        migrate: (persisted) => persisted as Settings,
        merge: (persisted, current) => {
          const parsed = StoredSettings.safeParse(persisted);
          if (!parsed.success) return current;
          const { installId, ...values } = parsed.data;
          return { ...current, ...values, installId: installId ?? current.installId };
        },
      },
    ),
  );
  // persist writes only on a change, so a new, corrupt or invalid blob would
  // leave the generated installId unsaved and a new one would be drawn on the
  // next launch (plan P2, P5). Write the state back now.
  if (storedInstallId(kv) !== store.getState().installId) store.setState({});
  finishHydration(store);
  return store;
}

export const useSettings = createSettingsStore(storage);
