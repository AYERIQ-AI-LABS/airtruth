import { BANDS, getAdvice } from '@airtruth/aqi';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';

import { useNowReading, type NowState } from '../src/hooks/useNowReading';
import en from '../src/i18n/en.json';
import { BAND_COLORS } from '../src/theme/tokens';
import { NOW, seen, station } from '../test/stations';
import { useSettings } from '../src/store/settings';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// renderRouter('./app') loads every route and the Now screen on first use. Under
// pnpm check, with the other workspaces testing in parallel, that cold start can
// pass Jest's 5 s default, so this file allows 20 s (Task 14).
jest.setTimeout(20_000);

// Task 14, D17: the explainer, reached through the real router from Now's AQI block.
jest.mock('../src/hooks/useNowReading', () => ({
  ...jest.requireActual('../src/hooks/useNowReading'),
  useNowReading: jest.fn(() => ({ kind: 'loading' })),
}));
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStaleAlternative: () => null,
}));
jest.mock('../src/hooks/useLocation', () => ({
  useLocation: () => ({ refresh: jest.fn(), request: jest.fn(), status: 'granted' }),
}));
jest.mock('../src/hooks/useNow', () => ({
  useNow: () => new Date(Date.parse('2026-10-26T12:00:00Z')),
}));
jest.mock('../src/api/queries', () => ({
  ...jest.requireActual('../src/api/queries'),
  useAllStations: () => ({ refetch: jest.fn() }),
  useLast24h: () => ({ data: undefined }),
  useProviders: () => ({
    providers: jest.requireActual('../src/api/providers').BUNDLED_PROVIDERS,
    query: {},
  }),
}));

// Round 2, C: with the contrast scrim off (Task 16 F2), a list's last row would sit
// under the three-button navigation bar unless the screen pads the bottom inset.
const mockInsets = { top: 0, right: 0, bottom: 34, left: 0 };
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => mockInsets,
}));

const RANGES = ['0–50', '51–100', '101–200', '201–300', '301–400', '401–500+'];

test('explainer lists six bands with ranges 0–50 … 401–500+', async () => {
  await renderRouter('./app', { initialUrl: '/explainer' });
  const rows = screen.getAllByTestId('band-row');
  expect(rows).toHaveLength(6);
  BANDS.forEach((b, i) => {
    const row = rows[i]!;
    const name = en.bands[b.band].name;
    const meaning = getAdvice(b.band, 'general').effects;
    expect(within(row).getByText(name)).toBeOnTheScreen();
    expect(within(row).getByText(RANGES[i]!)).toBeOnTheScreen();
    expect(within(row).getByText(meaning)).toBeOnTheScreen();
    // The swatch carries the glyph, so the row reads without its colour.
    expect(within(row).getByTestId('band-swatch')).toHaveStyle({
      backgroundColor: BAND_COLORS[b.band],
    });
    expect(within(row).getByText(en.bands[b.band].glyph)).toBeOnTheScreen();
    expect(row.props.accessibilityLabel).toBe(`${name}, AQI ${RANGES[i]}. ${meaning}`);
  });
});

test('the explainer has its title, the PM2.5 card, the pollutants and the 15-minute note', async () => {
  await renderRouter('./app', { initialUrl: '/explainer' });
  expect(screen.getByText('Central Pollution Control Board')).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: 'What is PM2.5?' })).toBeOnTheScreen();
  expect(screen.getByText(en.explainer.pm25Body)).toBeOnTheScreen();
  for (const line of Object.values(en.explainer.pollutants)) {
    expect(screen.getByText(line)).toBeOnTheScreen();
  }
  expect(screen.getByText(/latest 15-minute reading/)).toBeOnTheScreen();
  expect(screen.getByText(/24-hour averages/)).toBeOnTheScreen();
  expect(screen.getByText('Readings above the top of the scale show as 500+.')).toBeOnTheScreen();
});

test("Now's AQI block opens the explainer", async () => {
  const s = station({
    name: 'CRRI Mathura Road',
    pm25: 278.7,
    pm10: 448,
    no2: 41,
    last_seen: seen(14),
  });
  const { computeAqi } = jest.requireActual('@airtruth/aqi');
  const state: NowState = {
    kind: 'reading',
    place: null,
    station: s,
    stationKind: 'reference',
    at: { lat: s.lat!, lon: s.lon! },
    distanceKm: 1.8,
    aqi: computeAqi({ pm25: 278.7, pm10: 448, no2: 41 }),
    ageMinutes: 14,
    stale: false,
    offline: false,
    failedProviders: [],
    fetchedAt: NOW,
  };
  jest.mocked(useNowReading).mockReturnValue(state);
  await renderRouter('./app', { initialUrl: '/' });
  await fireEvent.press(screen.getByRole('button', { name: /^AQI 412, Severe/ }));
  expect(await screen.findAllByTestId('band-row')).toHaveLength(6);
});

test('the explainer keeps its last row clear of the navigation bar', async () => {
  await renderRouter('./app', { initialUrl: '/explainer' });
  const scroll = screen.getByTestId('explainer-scroll');
  expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom).toBe(24 + 34);
});
