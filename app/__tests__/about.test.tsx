import '../src/i18n';

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Linking } from 'react-native';

import AboutScreen from '../app/(tabs)/about';
import { BUNDLED_PROVIDERS, type ProviderInfo } from '../src/api/providers';
import { useProviders } from '../src/api/queries';
import {
  DATA_LICENCE_URL,
  HOST_URL,
  LICENCE_URL,
  PRIVACY_URL,
  REPO_URL,
  reportProblemUrl,
  TERMS_URL,
} from '../src/links';

// Task 21: the About tab over a mocked provider query and app version.
jest.mock('../src/api/queries', () => ({ useProviders: jest.fn() }));
let mockVersion: string | null = '1.0.0';
// APP_VERSION is read at import, so a live getter stands in for it. Babel's object
// spread would read a literal getter once, so it is defined on the copy instead.
jest.mock('../src/platform/constants', () =>
  Object.defineProperty({ ...jest.requireActual('../src/platform/constants') }, 'APP_VERSION', {
    get: () => mockVersion,
  }),
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  useRouter: () => ({ push: mockPush }),
}));

const providers = jest.mocked(useProviders);
const open = jest.spyOn(Linking, 'openURL');

async function show(list: ProviderInfo[], status: 'success' | 'error' = 'success') {
  providers.mockReturnValue({
    providers: list,
    query: { status } as ReturnType<typeof useProviders>['query'],
  });
  return await render(<AboutScreen />);
}

beforeEach(() => {
  mockVersion = '1.0.0';
  open.mockResolvedValue(undefined);
});
afterEach(() => {
  jest.clearAllMocks();
});

test('lists every live attribution', async () => {
  const live = BUNDLED_PROVIDERS.map((p, i) => ({ ...p, attribution: `Live ${'ABCDE'[i]}` }));
  await show(live);
  for (const p of live) {
    expect(screen.getByText(`${p.name}: ${p.attribution}`)).toBeTruthy();
  }
});

// useProviders itself falls back on a failed fetch (api.test.ts); this checks that About
// renders the bundled list it then returns.
test('falls back to the bundled list', async () => {
  await show([...BUNDLED_PROVIDERS], 'error');
  for (const p of BUNDLED_PROVIDERS) {
    const line = p.attribution === p.name ? p.name : `${p.name}: ${p.attribution}`;
    expect(screen.getByText(line)).toBeTruthy();
  }
});

test('cards in order', async () => {
  await show([...BUNDLED_PROVIDERS]);
  const headers = screen.getAllByRole('header').map((h) => h.props.children);
  expect(headers).toEqual([
    'About',
    'Where the data comes from',
    'Sensors vs reference stations',
    'How the number is made',
    'Your privacy',
    'Made by AYERIQ AI LABS',
    'Help the network',
  ]);
});

test("says the number is from 15-minute readings, not CPCB's 24-hour average", async () => {
  await show([...BUNDLED_PROVIDERS]);
  expect(screen.getByText(/latest 15-minute readings, not CPCB's 24-hour average/)).toBeTruthy();
});

test('names the health advice sources', async () => {
  await show([...BUNDLED_PROVIDERS]);
  expect(screen.getByText(/MoHFW air pollution advisory \(2024\)/)).toBeTruthy();
});

test('shows the version', async () => {
  await show([...BUNDLED_PROVIDERS]);
  expect(screen.getByText('AirTruth 1.0.0 · Open source')).toBeTruthy();
});

// The code is AGPL-3.0 and the repository public from 1.0 (owner, 5 November 2026),
// which replaces Task 21b D4's "MIT licensed" until the repository is public.
test('says the code is open source under the AGPL, and never MIT', async () => {
  await show([...BUNDLED_PROVIDERS]);
  expect(
    screen.getByText('Free. No ads, no tracking. Open source under the AGPL-3.0.'),
  ).toBeTruthy();
  expect(screen.queryByText(/\bMIT\b/)).toBeNull();
});

// The privacy promise, shortened from the Play listing (Task 22 step 3, D5).
test('the privacy card states the promise', async () => {
  await show([...BUNDLED_PROVIDERS]);
  expect(
    screen.getByText(
      'AirTruth asks for location and notifications, and works without either. Your exact location stays on this phone unless you turn on alerts; then the only locations sent are your saved places, rounded to about 110 m. No account, no analytics, no ads, no trackers. "Delete my alert registration" in Settings removes everything the server holds about you. The code is open, so anyone can check.',
    ),
  ).toBeTruthy();
});

test('the policy has one link', async () => {
  await show([...BUNDLED_PROVIDERS]);
  expect(screen.getAllByRole('link', { name: /privacy/i })).toHaveLength(1);
});

test('leaves the version out when the build has none', async () => {
  mockVersion = null;
  await show([...BUNDLED_PROVIDERS]);
  expect(screen.getByText('AirTruth · Open source')).toBeTruthy();
});

test.each([
  ['CC BY-NC-SA 4.0', DATA_LICENCE_URL],
  ['AGPL-3.0 licence', LICENCE_URL],
  ['Privacy policy', PRIVACY_URL],
  ['Source code', REPO_URL],
  ['Terms', TERMS_URL],
  ['Report a problem', reportProblemUrl('1.0.0')],
  ['Host a monitor in your area', HOST_URL],
])('the %s link opens its URL', async (label, url) => {
  await show([...BUNDLED_PROVIDERS]);
  const link = screen.getByRole('link', { name: label });
  await fireEvent.press(link);
  expect(open).toHaveBeenCalledWith(url);
});

test('a link that cannot open says so', async () => {
  open.mockRejectedValue(new Error('no handler'));
  await show([...BUNDLED_PROVIDERS]);
  await fireEvent.press(screen.getByRole('link', { name: 'Report a problem' }));
  await waitFor(() => expect(screen.getByText('Could not open the link.')).toBeTruthy());
});

// The lower cards are reached by scrolling, so a message at the top would be off
// screen (final review I6): it shows in the card whose link failed.
test('the message shows in the card whose link failed', async () => {
  open.mockRejectedValue(new Error('no handler'));
  await show([...BUNDLED_PROVIDERS]);
  await fireEvent.press(screen.getByRole('link', { name: 'Report a problem' }));
  const made = screen.getByTestId('about-made');
  await waitFor(() => expect(within(made).getByText('Could not open the link.')).toBeTruthy());
  expect(
    within(screen.getByTestId('about-data')).queryByText('Could not open the link.'),
  ).toBeNull();
});

test('the message clears when a link then opens', async () => {
  open.mockRejectedValueOnce(new Error('no handler'));
  await show([...BUNDLED_PROVIDERS]);
  await fireEvent.press(screen.getByRole('link', { name: 'Report a problem' }));
  await waitFor(() => expect(screen.getByText('Could not open the link.')).toBeTruthy());
  await fireEvent.press(screen.getByRole('link', { name: 'Privacy policy' }));
  expect(screen.queryByText('Could not open the link.')).toBeNull();
});

// OAQ's provisional entry repeats its name as its attribution (#50).
test('a network whose attribution is its name is named once', async () => {
  await show([{ id: 'oaq', name: 'OAQ Bengaluru', attribution: 'OAQ Bengaluru' }]);
  expect(screen.getByText('OAQ Bengaluru')).toBeTruthy();
  expect(screen.queryByText('OAQ Bengaluru: OAQ Bengaluru')).toBeNull();
});

test('See the scale opens the explainer', async () => {
  await show([...BUNDLED_PROVIDERS]);
  await fireEvent.press(screen.getByRole('link', { name: 'See the scale' }));
  expect(mockPush).toHaveBeenCalledWith('/explainer');
});

test('Open-source licences opens the licences screen', async () => {
  await show([...BUNDLED_PROVIDERS]);
  await fireEvent.press(screen.getByRole('link', { name: 'Open-source licences' }));
  expect(mockPush).toHaveBeenCalledWith('/licenses');
});

test('the gear opens Settings', async () => {
  await show([...BUNDLED_PROVIDERS]);
  await fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
  expect(mockPush).toHaveBeenCalledWith('/settings');
});
