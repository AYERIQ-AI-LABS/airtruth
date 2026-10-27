import { act } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { NavigationBar, navigationBarStyle } from '../src/platform/navigationBar';
import { useSettings } from '../src/store/settings';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// #20 (Task 16, D17): the Android navigation bar took the theme at launch but not a
// live change. The root layout now restyles it from the app's theme on every change.
jest.mock('../src/platform/navigationBar', () => ({
  ...jest.requireActual('../src/platform/navigationBar'),
  NavigationBar: jest.fn(() => null),
}));
jest.mock('../src/hooks/useNowReading', () => ({
  ...jest.requireActual('../src/hooks/useNowReading'),
  useNowReading: () => ({ kind: 'loading' }),
}));
jest.mock('../src/hooks/useLocation', () => ({
  useLocation: () => ({ refresh: jest.fn(), request: jest.fn() }),
}));
jest.mock('../src/api/queries', () => ({
  ...jest.requireActual('../src/api/queries'),
  useAllStations: () => ({ refetch: jest.fn() }),
}));

const bar = jest.mocked(NavigationBar);
const lastStyle = () => bar.mock.calls.at(-1)?.[0].style;

test('light buttons on the dark theme, dark buttons on the light one', () => {
  expect(navigationBarStyle('dark')).toBe('light');
  expect(navigationBarStyle('light')).toBe('dark');
});

test('the bar follows a live theme change without a restart', async () => {
  useSettings.getState().set('theme', 'dark');
  await renderRouter('./app', { initialUrl: '/' });
  expect(lastStyle()).toBe('light');
  await act(async () => useSettings.getState().set('theme', 'light'));
  expect(lastStyle()).toBe('dark');
  await act(async () => useSettings.getState().set('theme', 'dark'));
  expect(lastStyle()).toBe('light');
  useSettings.getState().set('theme', 'system');
});
