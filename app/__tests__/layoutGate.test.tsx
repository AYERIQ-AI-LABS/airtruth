import { DEFAULT_REMOTE_CONFIG } from '@airtruth/aqi';
import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { REMOTE_CONFIG_KEY } from '../src/config/remote';
import { storage } from '../src/store/storage';
import { useSettings } from '../src/store/settings';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// renderRouter('./app') loads every route and the Now screen on first use. Under
// pnpm check, with the other workspaces testing in parallel, that cold start can
// pass Jest's 5 s default, so this file allows 20 s (Task 14).
jest.setTimeout(20_000);

// Task 11b, Task 6 (D12): the real root layout renders the update screen in
// place of the whole navigator when the app is older than minAppVersion.
// A null worker URL ignores the cache (D5, R11), so this file gives the layout
// one. Every fetch rejects, and the cached record is fresh, so no check is due.
jest.mock('../src/api/config', () => ({
  ...jest.requireActual('../src/api/config'),
  WORKER_URL: 'https://w.example',
}));

const cache = (minAppVersion: string) =>
  storage.set(
    REMOTE_CONFIG_KEY,
    JSON.stringify({
      body: JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, minAppVersion }),
      checkedAt: Date.now(),
      failure: null,
    }),
  );

const tabButtons = () => screen.queryAllByRole('button', { name: /, tab, \d of 5$/ });

beforeEach(() => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
});
afterEach(() => {
  storage.remove(REMOTE_CONFIG_KEY);
  jest.restoreAllMocks();
});

test('the app version under Jest is 1.0.0 (P10), so a 9.0.0 minimum blocks it', () => {
  expect(jest.requireActual('../src/platform/constants').APP_VERSION).toBe('1.0.0');
});

test('a cached minAppVersion 9.0.0 shows only the update screen', async () => {
  cache('9.0.0');
  await renderRouter('./app', { initialUrl: '/' });
  expect(screen.getByRole('header', { name: 'Please update AirTruth' })).toBeTruthy();
  expect(tabButtons()).toHaveLength(0);
});

test('a deep link to /places still shows the update screen', async () => {
  cache('9.0.0');
  await renderRouter('./app', { initialUrl: '/places' });
  expect(screen.getByRole('header', { name: 'Please update AirTruth' })).toBeTruthy();
  expect(tabButtons()).toHaveLength(0);
});

test('a cached minAppVersion 1.0.0 shows the tabs', async () => {
  cache('1.0.0');
  await renderRouter('./app', { initialUrl: '/' });
  expect(screen.queryByRole('header', { name: 'Please update AirTruth' })).toBeNull();
  expect(tabButtons()).toHaveLength(5);
});

// Task 15: swipe and drag on Places need gesture handler's root view above every
// screen, the update screen included.
test('the root layout wraps everything in GestureHandlerRootView', async () => {
  cache('1.0.0');
  await renderRouter('./app', { initialUrl: '/' });
  expect(screen.queryAllByTestId('gesture-root')).toHaveLength(1);
});
