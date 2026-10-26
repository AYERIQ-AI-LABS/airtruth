import { act, renderHook } from '@testing-library/react-native';
import fc from 'fast-check';
import type { AppStateStatus } from 'react-native';

import { createMinuteClock, useNow, type ClockDeps } from '../src/hooks/useNow';

const MIN = 60_000;
const T0 = Date.parse('2026-10-26T12:00:30Z');

/** An AppState stand-in the test drives; `handler` is the clock's listener. */
function fakeAppState(initial: AppStateStatus = 'active') {
  const state = {
    currentState: initial,
    handler: undefined as ((s: AppStateStatus) => void) | undefined,
    removed: 0,
    addEventListener: jest.fn((_type: string, h: (s: AppStateStatus) => void) => {
      state.handler = h;
      return {
        remove: () => {
          state.removed += 1;
          state.handler = undefined;
        },
      };
    }),
    go(next: AppStateStatus) {
      state.currentState = next;
      state.handler?.(next);
    },
  };
  return state;
}

function setup(appState = fakeAppState()) {
  const deps: Partial<ClockDeps> = {
    now: () => Date.now(),
    setTimeout,
    clearTimeout,
    appState: appState as unknown as ClockDeps['appState'],
  };
  return { clock: createMinuteClock(deps), appState };
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
});
afterEach(() => {
  jest.useRealTimers();
});

test('the snapshot is the time floored to the minute and ticks at the next boundary', () => {
  const { clock } = setup();
  const listener = jest.fn();
  const unsubscribe = clock.subscribe(listener);
  expect(clock.getSnapshot()).toBe(Date.parse('2026-10-26T12:00:00Z'));
  jest.advanceTimersByTime(29_000);
  expect(clock.getSnapshot()).toBe(Date.parse('2026-10-26T12:00:00Z'));
  expect(listener).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1_000);
  expect(clock.getSnapshot()).toBe(Date.parse('2026-10-26T12:01:00Z'));
  expect(listener).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(MIN);
  expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();
});

test('getSnapshot returns the same value on repeated reads between ticks', () => {
  const { clock } = setup();
  const unsubscribe = clock.subscribe(() => undefined);
  const first = clock.getSnapshot();
  jest.advanceTimersByTime(10_000);
  expect(clock.getSnapshot()).toBe(first);
  expect(clock.getSnapshot()).toBe(first);
  unsubscribe();
});

test('no timer runs without subscribers', () => {
  const { clock, appState } = setup();
  expect(jest.getTimerCount()).toBe(0);
  const unsubscribe = clock.subscribe(() => undefined);
  expect(jest.getTimerCount()).toBe(1);
  unsubscribe();
  expect(jest.getTimerCount()).toBe(0);
  expect(appState.removed).toBe(1);
});

test('the clock stops ticking in the background and catches up on return', () => {
  const { clock, appState } = setup();
  const listener = jest.fn();
  const unsubscribe = clock.subscribe(listener);
  appState.go('background');
  expect(jest.getTimerCount()).toBe(0);
  jest.advanceTimersByTime(5 * MIN);
  expect(listener).not.toHaveBeenCalled();
  appState.go('active');
  expect(clock.getSnapshot()).toBe(Date.parse('2026-10-26T12:05:00Z'));
  expect(listener).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(1);
  unsubscribe();
});

test('a clock started in the background does not tick until active', () => {
  const { clock, appState } = setup(fakeAppState('background'));
  const listener = jest.fn();
  const unsubscribe = clock.subscribe(listener);
  expect(jest.getTimerCount()).toBe(0);
  appState.go('active');
  expect(jest.getTimerCount()).toBe(1);
  unsubscribe();
});

test('a clock whose last subscriber left 5 minutes ago gives a new subscriber the current minute on first read', () => {
  const { clock } = setup();
  clock.subscribe(() => undefined)();
  jest.advanceTimersByTime(5 * MIN);
  expect(clock.getSnapshot()).toBe(Date.parse('2026-10-26T12:05:00Z'));
  const listener = jest.fn();
  const unsubscribe = clock.subscribe(listener);
  expect(clock.getSnapshot()).toBe(Date.parse('2026-10-26T12:05:00Z'));
  // The value was already current, so subscribing does not notify.
  expect(listener).not.toHaveBeenCalled();
  unsubscribe();
});

test('useNow returns the same Date object within a minute and a new one after it', async () => {
  const { clock } = setup();
  const { result, rerender } = await renderHook(() => useNow(clock));
  const first = result.current;
  expect(first.getTime()).toBe(Date.parse('2026-10-26T12:00:00Z'));
  await act(async () => {
    jest.advanceTimersByTime(10_000);
  });
  await rerender({});
  expect(result.current).toBe(first);
  await act(async () => {
    jest.advanceTimersByTime(20_000);
  });
  expect(result.current.getTime()).toBe(Date.parse('2026-10-26T12:01:00Z'));
  expect(result.current).not.toBe(first);
});

test('property: for any start time the snapshot is a whole minute within the last 60 s', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 4e12 }), (t) => {
      const s = createMinuteClock({
        now: () => t,
        appState: fakeAppState() as unknown as ClockDeps['appState'],
      }).getSnapshot();
      return s % MIN === 0 && t - s >= 0 && t - s < MIN;
    }),
  );
});

test('M16: useNow unsubscribes on unmount, clearing its timer and its AppState listener', async () => {
  // React schedules its own timers under fake timers, so track the clock's own.
  const appState = fakeAppState();
  const set = jest.fn((fn: () => void, ms?: number) => setTimeout(fn, ms));
  const clear = jest.fn((id?: ReturnType<typeof setTimeout>) => clearTimeout(id));
  const clock = createMinuteClock({
    now: () => Date.now(),
    setTimeout: set as unknown as typeof setTimeout,
    clearTimeout: clear as unknown as typeof clearTimeout,
    appState: appState as unknown as ClockDeps['appState'],
  });
  const view = await renderHook(() => useNow(clock));
  expect(set).toHaveBeenCalledTimes(1);
  const timer = set.mock.results[0]!.value;
  await view.unmount();
  expect(clear).toHaveBeenCalledWith(timer);
  expect(appState.removed).toBe(1);
  jest.advanceTimersByTime(5 * MIN);
  expect(set).toHaveBeenCalledTimes(1);
});
