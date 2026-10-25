import { useMemo, useSyncExternalStore } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

const MINUTE_MS = 60_000;

export interface ClockDeps {
  now: () => number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  appState: Pick<typeof AppState, 'currentState' | 'addEventListener'>;
}

export interface MinuteClock {
  subscribe(listener: () => void): () => void;
  /** Epoch ms floored to the minute; unchanged until the next tick. */
  getSnapshot(): number;
}

/**
 * One clock for every screen (Task 13, D12; #67). It ticks at each minute
 * boundary while someone listens and the app is in the foreground, and stops
 * in the background. Staleness (90 min) and validity (2 h) need nothing finer,
 * and a value that holds for a whole minute keeps memo keys stable.
 */
export function createMinuteClock(deps: Partial<ClockDeps> = {}): MinuteClock {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimeout ?? setTimeout;
  const clearTimer = deps.clearTimeout ?? clearTimeout;
  const appState = deps.appState ?? AppState;
  const floor = () => Math.floor(now() / MINUTE_MS) * MINUTE_MS;

  // useSyncExternalStore needs the same value until listeners are told (review R7).
  let value = floor();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let subscription: { remove(): void } | null = null;

  const update = () => {
    const next = floor();
    if (next === value) return;
    value = next;
    for (const listener of [...listeners]) listener();
  };
  const stop = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  const schedule = () => {
    stop();
    if (listeners.size === 0 || appState.currentState === 'background') return;
    timer = setTimer(
      () => {
        timer = null;
        update();
        schedule();
      },
      Math.max(0, floor() + MINUTE_MS - now()),
    );
  };
  const onAppState = (state: AppStateStatus) => {
    if (state === 'background') {
      stop();
      return;
    }
    update();
    schedule();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        subscription = appState.addEventListener('change', onAppState);
        update();
        schedule();
      }
      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) return;
        stop();
        subscription?.remove();
        subscription = null;
      };
    },
    getSnapshot() {
      // Nobody is listening, so nobody can see the value change: keep it current.
      if (listeners.size === 0) value = floor();
      return value;
    },
  };
}

export const minuteClock: MinuteClock = createMinuteClock();

/** The current minute; the same Date object for the whole minute. */
export function useNow(clock: MinuteClock = minuteClock): Date {
  const ms = useSyncExternalStore(clock.subscribe, clock.getSnapshot);
  return useMemo(() => new Date(ms), [ms]);
}
