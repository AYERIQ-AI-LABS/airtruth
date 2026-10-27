import { act, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { useSettings } from '../src/store/settings';

// renderRouter('./app') loads every route and the Now screen on first use. Under
// pnpm check, with the other workspaces testing in parallel, that cold start can
// pass Jest's 5 s default, so this file allows 20 s (Task 14).
jest.setTimeout(20_000);

// Task 18, D1: the root stack shows the first run until `onboarded`, whatever the URL.
const welcome = () => screen.queryByText('Know the air before you step out.');
const tabButtons = () => screen.queryAllByRole('button', { name: /, tab, \d of 5$/ });

beforeEach(() => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
});
afterEach(() => {
  useSettings.setState({ onboarded: false });
  jest.restoreAllMocks();
});

test('a fresh install opens on Welcome, not the tabs', async () => {
  useSettings.setState({ onboarded: false });
  await renderRouter('./app', { initialUrl: '/' });
  expect(welcome()).toBeTruthy();
  expect(tabButtons()).toHaveLength(0);
});

test.each(['/settings', '/settings/place-alerts', '/explainer', '/places'])(
  'a deep link to %s before the first run lands on Welcome',
  async (url) => {
    useSettings.setState({ onboarded: false });
    await renderRouter('./app', { initialUrl: url });
    expect(welcome()).toBeTruthy();
    expect(tabButtons()).toHaveLength(0);
  },
);

test('an onboarded install opens on the tabs and never shows Welcome', async () => {
  useSettings.setState({ onboarded: true });
  await renderRouter('./app', { initialUrl: '/' });
  expect(tabButtons()).toHaveLength(5);
  expect(welcome()).toBeNull();
});

test('a deep link to the first run after it is done lands on the tabs', async () => {
  useSettings.setState({ onboarded: true });
  await renderRouter('./app', { initialUrl: '/onboarding/welcome' });
  expect(welcome()).toBeNull();
  expect(tabButtons()).toHaveLength(5);
});

test.each([false, true])('Search opens with onboarded %s (the first run uses it)', async (done) => {
  useSettings.setState({ onboarded: done });
  await renderRouter('./app', { initialUrl: '/search' });
  expect(screen.getByLabelText('Search cities and monitors')).toBeTruthy();
});

test('finishing the first run while Welcome is open shows the tabs', async () => {
  useSettings.setState({ onboarded: false });
  await renderRouter('./app', { initialUrl: '/' });
  expect(welcome()).toBeTruthy();
  // Navigation settles asynchronously, so a sync act() would check too early.
  await act(async () => useSettings.getState().set('onboarded', true));
  expect(tabButtons()).toHaveLength(5);
  expect(welcome()).toBeNull();
});
