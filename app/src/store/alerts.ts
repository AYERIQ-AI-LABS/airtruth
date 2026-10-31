import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { finishHydration, storage, zustandStorage, type KeyValueStore } from './storage';

/**
 * What Settings says about alerts (Task 19, D6, R2). `unavailable`: no push on
 * this build or platform; `permissionOff`: alerts are on but the phone blocks
 * notifications.
 */
export const ALERTS_STATUSES = [
  'off',
  'registered',
  'failed',
  'reset',
  'unavailable',
  'noSecureStore',
  'permissionOff',
] as const;
export type AlertsStatus = (typeof ALERTS_STATUSES)[number];

/** The sync's own record (D5); not user settings, so `set` cannot reach it. */
export interface AlertsRecord {
  status: AlertsStatus;
  /** The server may hold a registration for this install. */
  registered: boolean;
  /** When the user turned alerts on, sent as the record of consent (D7). */
  consentAt: string | null;
  /** The last body the worker accepted, as JSON, and when (D4). */
  sentBody: string | null;
  sentAt: number | null;
  /** The last Expo push token fetched; fetching needs the network (R1). */
  pushToken: string | null;
}

export type AlertsState = AlertsRecord & {
  patch(p: Partial<AlertsRecord>): void;
};

export const DEFAULT_ALERTS: AlertsRecord = {
  status: 'off',
  registered: false,
  consentAt: null,
  sentBody: null,
  sentAt: null,
  pushToken: null,
};

const KEY = 'alerts';

// Field by field, as the settings store does: one bad field falls back alone.
const StoredAlerts = z.object({
  status: z.enum(ALERTS_STATUSES).catch(DEFAULT_ALERTS.status),
  registered: z.boolean().catch(DEFAULT_ALERTS.registered),
  consentAt: z.string().nullable().catch(null),
  sentBody: z.string().nullable().catch(null),
  sentAt: z.number().nullable().catch(null),
  pushToken: z.string().nullable().catch(null),
});

export function createAlertsStore(kv: KeyValueStore) {
  const store = create<AlertsState>()(
    persist(
      (set) => ({
        ...DEFAULT_ALERTS,
        patch: (p) => set(p),
      }),
      {
        name: KEY,
        version: 1,
        storage: zustandStorage<AlertsRecord>(kv),
        partialize: ({ patch: _patch, ...record }) => record,
        migrate: (persisted) => persisted as AlertsRecord,
        merge: (persisted, current) => {
          const parsed = StoredAlerts.safeParse(persisted ?? {});
          return parsed.success ? { ...current, ...parsed.data } : current;
        },
      },
    ),
  );
  finishHydration(store);
  return store;
}

export const useAlerts = createAlertsStore(storage);
