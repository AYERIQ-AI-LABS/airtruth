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
interface Progress {
  phase: 'checking' | 'current';
  /** The locate that superseded this one; its result is this one's too. */
  next: Inflight | null;
}
type Inflight = Progress & { promise: Promise<LocationSnapshot> };

const INITIAL: LocationSnapshot = {
  status: 'idle',
  coords: null,
  canAskAgain: true,
  locating: false,
  servicesEnabled: true,
};

/**
 * Permission is on, with or without a first fix yet: a late fix still counts,
 * since Now waits for it (Task 14, D10). Search and the first run share it.
 */
export function locationAllowed(s: Pick<LocationSnapshot, 'status' | 'servicesEnabled'>): boolean {
  return s.status === 'granted' || (s.status === 'unavailable' && s.servicesEnabled);
}

function toSnapshot(s: LocationSnapshot): LocationSnapshot {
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
 * The device location, shared by every screen (Task 13, D8–D10; the plan is
 * docs/superpowers/plans/2026-10-26-task-13-location.md). It never prompts on
 * its own and keeps the coordinates in memory only (spec §14).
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
  let subscriptions: { remove(): void }[] | null = null;
  let asking: Promise<LocationSnapshot> | null = null;

  const store = create<LocationState>()((set, get) => {
    const snapshot = () => toSnapshot(get());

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

    /** A permission call threw: nothing is known, so keep a fix we have. */
    const unknown = () => set({ status: fix ? 'granted' : 'unavailable', locating: false });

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
        // A Balanced cold start indoors can take 12–20 s: let it land if nothing newer began.
        pending.then(
          (f) => {
            if (gen === generation) apply(f);
          },
          () => undefined,
        );
      }
      // run() already checked services for auto and refresh. A tap skipped that check, so
      // Android could offer its dialog; read it now for the reason.
      const before = fix;
      const enabled =
        mode === 'request' ? await safely(() => platform.servicesEnabled(), true) : true;
      // A late fix may have landed during the read; it wins over a services verdict.
      if (gen !== generation || fix !== before) return;
      fail(enabled);
    };

    const run = async (gen: number, mode: Mode, progress: Progress): Promise<void> => {
      if (mode !== 'request') {
        const enabled = await safely(() => platform.servicesEnabled(), true);
        if (gen !== generation) return;
        if (!enabled) {
          fail(false);
          return;
        }
        // Services were off and are back on: the fix is coming, so say so at once.
        if (!get().servicesEnabled) set({ status: 'granted', servicesEnabled: true });
      }
      if (mode === 'auto') {
        const last = await safely(() => platform.lastKnownFix(FIX_REUSE_MS), null);
        if (gen !== generation) return;
        if (last && isFixFresh(last, now())) {
          apply(last);
          return;
        }
      }
      progress.phase = 'current';
      await currentFix(gen, mode);
    };

    const locate = (mode: Mode): Promise<LocationSnapshot> => {
      if (mode === 'auto') {
        if (inflight) return inflight.promise;
        if (fix && isFixFresh(fix, now())) return Promise.resolve(snapshot());
      } else if (inflight?.phase === 'current') {
        // Join a current fix, but never a last-known lookup: a tap must not end with an old fix.
        return inflight.promise;
      }
      generation += 1;
      const gen = generation;
      const previous = inflight;
      set({ locating: true });
      const progress: Progress = { phase: 'checking', next: null };
      const promise = run(gen, mode, progress).then(
        (): Promise<LocationSnapshot> | LocationSnapshot => {
          // `progress` becomes the in-flight entry below; compare the same object.
          if (inflight === progress) inflight = null;
          return progress.next ? progress.next.promise : snapshot();
        },
      );
      const entry: Inflight = Object.assign(progress, { promise });
      if (previous) previous.next = entry;
      inflight = entry;
      return promise;
    };

    /** Reads the permission without prompting; locates when granted. */
    const check = async (): Promise<LocationSnapshot> => {
      const permission = await safely(() => platform.getPermission(), null);
      // A prompt opened meanwhile owns the status until it is answered.
      if (get().status === 'asking') return snapshot();
      if (permission === null) {
        unknown();
        return snapshot();
      }
      if (!permission.granted) {
        revoke(permission.canAskAgain);
        return snapshot();
      }
      // A re-grant after a denial shows at once (D10). Otherwise the status turns
      // granted when a fix lands, so a foreground with services still off never
      // flashes Now's loading state; run() promotes it once services are back on.
      const { status } = get();
      set({
        canAskAgain: permission.canAskAgain,
        status: status === 'denied' || fix ? 'granted' : status,
      });
      return locate('auto');
    };

    const ask = async (): Promise<LocationSnapshot> => {
      listen();
      set({ status: 'asking' });
      const permission = await safely(() => platform.requestPermission(), null);
      if (permission === null) {
        unknown();
        return snapshot();
      }
      if (!permission.granted) {
        revoke(permission.canAskAgain);
        return snapshot();
      }
      set({ status: 'granted', canAskAgain: permission.canAskAgain });
      return locate('request');
    };

    // check() itself leaves an open prompt alone.
    const listen = () => {
      subscriptions ??= [
        appState.addEventListener('change', (state: AppStateStatus) => {
          if (state === 'active') void check();
        }),
        // Android only: the window regains focus without the app leaving `active`, as
        // when the quick-settings shade closes after location was turned on there
        // (Task 14, D12). iOS never sends it; Control Centre gives inactive → active.
        appState.addEventListener('focus', () => void check()),
      ];
    };

    return {
      ...INITIAL,
      start: () => {
        listen();
        started ??= check();
        return started;
      },
      // A second tap while the prompt is open shares the first: Android can reject a
      // second concurrent request, which would read as unavailable.
      request: () => {
        asking ??= ask().finally(() => {
          asking = null;
        });
        return asking;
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
      for (const s of subscriptions ?? []) s.remove();
      subscriptions = null;
    },
  });
}

/** The app's one location store. */
export const useLocationStore = createLocationStore();

/** The snapshot fields with useShallow, so app/src/hooks never imports zustand (D21). */
export function useLocationSnapshot(store: typeof useLocationStore): LocationSnapshot {
  return store(useShallow(toSnapshot));
}
