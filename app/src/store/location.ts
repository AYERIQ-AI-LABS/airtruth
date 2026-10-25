import type { LatLon } from '@airtruth/aqi';
import { AppState, type AppStateStatus } from 'react-native';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { locationPlatform, type Fix, type LocationPlatform } from '../platform/location';

/** A fix this young is reused instead of taking a new one (#65). */
export const FIX_REUSE_MS = 10 * 60_000;
/** How long a caller waits for a current fix; the fix may still land later (Task 13, D9). */
export const FIX_TIMEOUT_MS = 10_000;

/** 0 <= now - fix.at <= FIX_REUSE_MS. A fix from the future (clock moved back) is not fresh. */
export function isFixFresh(fix: Fix, now: number): boolean {
  const age = now - fix.at;
  return age >= 0 && age <= FIX_REUSE_MS;
}

export type LocationStatus = 'idle' | 'asking' | 'granted' | 'denied' | 'unavailable';

export interface LocationSnapshot {
  status: LocationStatus;
  coords: LatLon | null;
  /** False after a permanent denial: request() cannot prompt, so offer the system settings. */
  canAskAgain: boolean;
  /** A fix is in flight. */
  locating: boolean;
  /** False once a check found location services off: `services_off`, not `no_fix` (D7). */
  servicesEnabled: boolean;
}

export interface LocationState extends LocationSnapshot {
  /** Idempotent: reads the permission without prompting and locates when granted. */
  start(): Promise<LocationSnapshot>;
  /** User action: prompts if it can, then takes a current fix that may show Android's settings dialog. */
  request(): Promise<LocationSnapshot>;
  /** Pull to refresh: a current fix when granted or unavailable; never prompts, never shows a dialog. */
  refresh(): Promise<LocationSnapshot>;
}

export interface LocationDeps {
  platform: LocationPlatform;
  now: () => number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  appState: Pick<typeof AppState, 'currentState' | 'addEventListener'>;
}

/** auto: app open or foreground; refresh: pull to refresh; request: a user tap. */
type Mode = 'auto' | 'refresh' | 'request';
/** The locate in flight; `checking` until it starts its current fix. */
interface Inflight {
  phase: 'checking' | 'current';
  promise: Promise<LocationSnapshot>;
}

const INITIAL: LocationSnapshot = {
  status: 'idle',
  coords: null,
  canAskAgain: true,
  locating: false,
  servicesEnabled: true,
};

function snapshotOf(s: LocationSnapshot): LocationSnapshot {
  const { status, coords, canAskAgain, locating, servicesEnabled } = s;
  return { status, coords, canAskAgain, locating, servicesEnabled };
}

/** A platform call that never rejects: a native error becomes `fallback`. */
async function safely<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await call();
  } catch {
    return fallback;
  }
}

/**
 * The device location, shared by every screen (Task 13, D8–D10). It never
 * prompts on its own and keeps the coordinates in memory only (spec §14).
 */
export function createLocationStore(deps: Partial<LocationDeps> = {}) {
  const platform = deps.platform ?? locationPlatform;
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimeout ?? setTimeout;
  const clearTimer = deps.clearTimeout ?? clearTimeout;
  const appState = deps.appState ?? AppState;

  // Each locate takes a number; a result from an older one is dropped.
  let generation = 0;
  let fix: Fix | null = null;
  let inflight: Inflight | null = null;
  let started: Promise<LocationSnapshot> | null = null;
  let subscription: { remove(): void } | null = null;

  const store = create<LocationState>()((set, get) => {
    const snapshot = () => snapshotOf(get());

    const apply = (f: Fix) => {
      fix = f;
      set({
        status: 'granted',
        coords: { lat: f.lat, lon: f.lon },
        locating: false,
        servicesEnabled: true,
      });
    };

    /** The waiting is over without a new fix: keep an earlier one, else unavailable. */
    const fail = (servicesEnabled: boolean) =>
      set({ status: fix ? 'granted' : 'unavailable', locating: false, servicesEnabled });

    const revoke = (canAskAgain: boolean) => {
      generation += 1;
      inflight = null;
      fix = null;
      set({ status: 'denied', coords: null, canAskAgain, locating: false });
    };

    /** Races a current fix against FIX_TIMEOUT_MS; a late fix still lands while `gen` is current. */
    const currentFix = async (gen: number, mode: Mode): Promise<void> => {
      const pending = platform.currentFix({ allowSettingsDialog: mode === 'request' });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimer(() => resolve('timeout'), FIX_TIMEOUT_MS);
      });
      const outcome = await Promise.race([
        pending.then(
          (f) => ({ f }),
          () => 'error' as const,
        ),
        timeout,
      ]);
      clearTimer(timer);
      if (gen !== generation) return;
      if (typeof outcome === 'object') {
        apply(outcome.f);
        return;
      }
      if (outcome === 'timeout') {
        // Review R3: a Balanced cold start indoors can take 12–20 s.
        pending.then(
          (f) => {
            if (gen === generation) apply(f);
          },
          () => undefined,
        );
      }
      // A tap skipped the services check (so Android could offer its dialog); read it now for the reason.
      const enabled =
        mode === 'request' ? await safely(() => platform.servicesEnabled(), true) : true;
      if (gen !== generation) return;
      fail(enabled);
    };

    const run = async (gen: number, mode: Mode, entry: Inflight): Promise<void> => {
      if (mode !== 'request') {
        const enabled = await safely(() => platform.servicesEnabled(), true);
        if (gen !== generation) return;
        if (!enabled) {
          fail(false);
          return;
        }
      }
      if (mode === 'auto') {
        const last = await safely(() => platform.lastKnownFix(FIX_REUSE_MS), null);
        if (gen !== generation) return;
        if (last && isFixFresh(last, now())) {
          apply(last);
          return;
        }
      }
      entry.phase = 'current';
      await currentFix(gen, mode);
    };

    const locate = (mode: Mode): Promise<LocationSnapshot> => {
      if (mode === 'auto') {
        if (inflight) return inflight.promise;
        if (fix && isFixFresh(fix, now())) return Promise.resolve(snapshot());
      } else if (inflight?.phase === 'current') {
        // Review R8: join a current fix, but never a last-known lookup.
        return inflight.promise;
      }
      generation += 1;
      const gen = generation;
      set({ locating: true });
      const entry: Inflight = { phase: 'checking', promise: Promise.resolve(INITIAL) };
      inflight = entry;
      entry.promise = run(gen, mode, entry).then(() => {
        if (inflight === entry) inflight = null;
        return snapshot();
      });
      return entry.promise;
    };

    /** Reads the permission without prompting; locates when granted. */
    const check = async (): Promise<LocationSnapshot> => {
      const permission = await safely(() => platform.getPermission(), null);
      // A prompt opened meanwhile owns the status until it is answered.
      if (get().status === 'asking') return snapshot();
      if (permission === null) {
        set({ status: 'unavailable', locating: false });
        return snapshot();
      }
      if (!permission.granted) {
        revoke(permission.canAskAgain);
        return snapshot();
      }
      set({ status: 'granted', canAskAgain: permission.canAskAgain });
      return locate('auto');
    };

    const listen = () => {
      subscription ??= appState.addEventListener('change', (state: AppStateStatus) => {
        if (state === 'active' && get().status !== 'asking') void check();
      });
    };

    return {
      ...INITIAL,
      start: () => {
        listen();
        started ??= check();
        return started;
      },
      request: async () => {
        listen();
        set({ status: 'asking' });
        const permission = await safely(() => platform.requestPermission(), null);
        if (permission === null) {
          set({ status: 'unavailable', locating: false });
          return snapshot();
        }
        if (!permission.granted) {
          revoke(permission.canAskAgain);
          return snapshot();
        }
        set({ status: 'granted', canAskAgain: permission.canAskAgain });
        return locate('request');
      },
      // `unavailable` is a granted permission without a fix, so pull to refresh retries it.
      refresh: async () => {
        const { status } = get();
        return status === 'granted' || status === 'unavailable' ? locate('refresh') : snapshot();
      },
    };
  });

  return Object.assign(store, {
    dispose() {
      generation += 1;
      subscription?.remove();
      subscription = null;
    },
  });
}

/** The app's one location store. */
export const useLocationStore = createLocationStore();

/** The snapshot fields with useShallow, so app/src/hooks never imports zustand (D21). */
export function useLocationSnapshot(store: typeof useLocationStore): LocationSnapshot {
  return store(useShallow(snapshotOf));
}
