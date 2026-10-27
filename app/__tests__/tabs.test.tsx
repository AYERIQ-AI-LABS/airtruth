import { screen, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';

import { TOKENS } from '../src/theme/tokens';
import { useSettings } from '../src/store/settings';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// renderRouter('./app') loads every route and the Now screen on first use. Under
// pnpm check, with the other workspaces testing in parallel, that cold start can
// pass Jest's 5 s default, so this file allows 20 s (Task 14).
jest.setTimeout(20_000);

// The Now tab reads the stations query and the device location; keep both off the
// network and the platform here (Task 14). now.test.tsx covers the screen itself.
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

afterEach(() => {
  jest.restoreAllMocks();
});

function tabButton(label: string) {
  return screen.getByRole('button', { name: new RegExp(`^${label}, tab, \\d of 5$`) });
}

// The tab bar container is the nearest ancestor of a tab button that paints a background.
function tabBarStyle(button: ReturnType<typeof screen.getByRole>) {
  for (let node = button.parent; node; node = node.parent) {
    const style = StyleSheet.flatten(node.props.style);
    if (style?.backgroundColor !== undefined) return style;
  }
  throw new Error('no tab bar container with a background');
}

test('tab layout renders five tabs in order', async () => {
  await renderRouter('./app', { initialUrl: '/' });

  const labels = screen
    .getAllByRole('button', { name: /, tab, \d of 5$/ })
    .map((el) => el.props.accessibilityLabel);

  expect(labels).toEqual([
    'Now, tab, 1 of 5',
    'Places, tab, 2 of 5',
    'Map, tab, 3 of 5',
    'Trend, tab, 4 of 5',
    'About, tab, 5 of 5',
  ]);
});

// Task 14 replaced the Now placeholder ("Coming soon.") with the Now screen.
test('the Now tab renders the Now screen', async () => {
  await renderRouter('./app', { initialUrl: '/' });

  expect(screen.getByRole('progressbar', { name: 'Finding monitors near you…' })).toBeOnTheScreen();
  expect(screen.queryByText('Coming soon.')).toBeNull();
});

// expo-status-bar renders React Native's StatusBar, which renders nothing and
// hands its props to native through the static pushStackEntry.
test.each([
  ['dark', 'light-content'],
  ['light', 'dark-content'],
] as const)('a %s theme gets %s status bar icons', async (scheme, barStyle) => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
  const push = jest.spyOn(ReactNative.StatusBar, 'pushStackEntry');

  await renderRouter('./app', { initialUrl: '/' });

  expect(push).toHaveBeenCalledWith(expect.objectContaining({ barStyle }));
});

test.each(['dark', 'light'] as const)('the tab bar uses the %s tokens', async (scheme) => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
  const t = TOKENS[scheme];

  await renderRouter('./app', { initialUrl: '/' });

  const now = tabButton('Now');
  expect(tabBarStyle(now)).toMatchObject({ backgroundColor: t.tabBar, borderTopColor: t.border });
  expect(within(now).getByText('Now')).toHaveStyle({ color: t.text });
  expect(within(tabButton('Places')).getByText('Places')).toHaveStyle({ color: t.muted });
});
