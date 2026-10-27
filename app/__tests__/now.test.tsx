import '../src/i18n';

import { computeAqi, DISCLAIMER_EN, getAdvice, type Nearest, type Station } from '@airtruth/aqi';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { Linking, StyleSheet } from 'react-native';

import NowScreen from '../app/(tabs)/index';
import { BUNDLED_PROVIDERS } from '../src/api/providers';
import { useAllStations, useLast24h, useProviders } from '../src/api/queries';
import { useLocation } from '../src/hooks/useLocation';
import { snapshotOf, useStaleAlternative, useStationsSnapshot } from '../src/hooks/useNearest';
import { useNow } from '../src/hooks/useNow';
import {
  resolvePlaceReading,
  selectReading,
  useNowReading,
  type NowCommon,
  type NowState,
} from '../src/hooks/useNowReading';
import type { LocationSnapshot } from '../src/store/location';
import { usePlaces, type Place } from '../src/store/places';
import { useSettings } from '../src/store/settings';
import { BAND_COLORS, dimmedFill, TOKENS } from '../src/theme/tokens';
import {
  cityPlace,
  HOME,
  MIN,
  northOf,
  NOW,
  pointPlace,
  result,
  seen,
  silent,
  station,
  stationPlace,
} from '../test/stations';

// Task 14 (D22): the screen over real NowState values from Task 13's resolver;
// the hooks that read the network, the clock and the device are mocked.
jest.mock('../src/hooks/useNowReading', () => {
  const actual = jest.requireActual('../src/hooks/useNowReading');
  // Spied, so the place picker's memoisation can be counted (review pass 1, #14).
  return { ...actual, useNowReading: jest.fn(), selectReading: jest.fn(actual.selectReading) };
});
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStaleAlternative: jest.fn(),
  useStationsSnapshot: jest.fn(),
}));
jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));
jest.mock('../src/api/queries', () => ({
  useAllStations: jest.fn(),
  useLast24h: jest.fn(),
  useProviders: jest.fn(),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  useRouter: () => ({ push: mockPush }),
}));

const mocked = {
  reading: jest.mocked(useNowReading),
  alternative: jest.mocked(useStaleAlternative),
  snapshot: jest.mocked(useStationsSnapshot),
  location: jest.mocked(useLocation),
  now: jest.mocked(useNow),
  stations: jest.mocked(useAllStations),
  last24h: jest.mocked(useLast24h),
  providers: jest.mocked(useProviders),
};

const now = new Date(NOW);
const refetch = jest.fn(async () => ({}));
const request = jest.fn(async (): Promise<LocationSnapshot> => location());
const refresh = jest.fn(async (): Promise<LocationSnapshot> => location());

function location(over: Partial<LocationSnapshot> = {}): LocationSnapshot {
  return {
    status: 'granted',
    coords: HOME,
    canAskAgain: true,
    locating: false,
    servicesEnabled: true,
    ...over,
  };
}
function setLocation(over: Partial<LocationSnapshot> = {}) {
  mocked.location.mockReturnValue({ ...location(over), request, refresh });
}

/** CRRI Mathura Road, 1.8 km north of HOME, 14 minutes old, AQI 412 Severe from PM2.5, complete. */
const crri = (over: Partial<Station> = {}) =>
  station({
    name: 'CRRI Mathura Road',
    ...northOf(HOME, 1.8),
    pm25: 278.7,
    pm10: 448,
    no2: 41,
    last_seen: seen(14),
    ...over,
  });

const COMMON: NowCommon = { offline: false, failedProviders: [], fetchedAt: NOW };

/** A real state: Task 13's resolver over these stations, for a place or the current location. */
function stateFor(
  stations: Station[],
  place: Place | null = null,
  over: Partial<NowCommon> = {},
  coords = HOME,
): NowState {
  const snapshot = snapshotOf(result(stations));
  const reading = place
    ? resolvePlaceReading(place, snapshot, coords, now)
    : resolvePlaceReading(null, snapshot, coords, now);
  return { ...reading, ...COMMON, ...over };
}

function show(state: NowState, stations: Station[] = []) {
  mocked.reading.mockReturnValue(state);
  mocked.snapshot.mockReturnValue({
    snapshot: snapshotOf(result(stations)),
    query: {} as ReturnType<typeof useStationsSnapshot>['query'],
  });
  return render(<NowScreen />);
}

beforeEach(() => {
  mocked.now.mockReturnValue(now);
  setLocation();
  mocked.alternative.mockReturnValue(null);
  mocked.stations.mockReturnValue({ refetch } as unknown as ReturnType<typeof useAllStations>);
  mocked.last24h.mockReturnValue({ data: undefined } as ReturnType<typeof useLast24h>);
  mocked.providers.mockReturnValue({
    providers: [...BUNDLED_PROVIDERS],
    query: {} as ReturnType<typeof useProviders>['query'],
  });
  usePlaces.setState({ places: [], selectedKey: null });
  useSettings.getState().set('group', 'general');
});
afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

// --- reading ---------------------------------------------------------------------

test('the fixture is AQI 412, Severe', () => {
  expect(computeAqi({ pm25: 278.7, pm10: 448, no2: 41 })).toMatchObject({
    aqi: 412,
    band: 'severe',
    complete: true,
  });
});

test('renders AQI 412 Severe with Asthma/COPD advice and the disclaimer', async () => {
  useSettings.getState().set('group', 'asthma_copd');
  await show(stateFor([crri()]));
  expect(screen.getByText('412')).toBeOnTheScreen();
  expect(screen.getByText('Severe')).toBeOnTheScreen();
  expect(screen.getByText('PM2.5 leads · tap for scale')).toBeOnTheScreen();
  const advice = getAdvice('severe', 'asthma_copd');
  expect(screen.getByText(advice.mask)).toBeOnTheScreen();
  expect(screen.getByText(`${DISCLAIMER_EN} Source: ${advice.source}.`)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Asthma / COPD' }).props.accessibilityState).toEqual({
    selected: true,
  });
});

test('the header names the place, monitor, kind, distance and age', async () => {
  await show(stateFor([crri()]));
  expect(screen.getByRole('header', { name: 'Current location' })).toBeOnTheScreen();
  expect(
    screen.getByText('CRRI Mathura Road · reference station · 1.8 km · 14 min ago'),
  ).toBeOnTheScreen();
  // 12:00Z is 5:30 pm IST.
  expect(screen.getByText('Checked at 5:30 pm')).toBeOnTheScreen();
});

test('a saved place shows its own name in the header', async () => {
  const s = crri();
  const place = { ...stationPlace(s), name: 'Home' };
  await show(stateFor([s], place));
  expect(screen.getByRole('header', { name: 'Home' })).toBeOnTheScreen();
});

test('the AQI block label reads "AQI 412, Severe, from CRRI Mathura Road, 14 minutes ago"', async () => {
  await show(stateFor([crri()]));
  expect(
    screen.getByRole('button', {
      name: 'AQI 412, Severe, from CRRI Mathura Road, 14 minutes ago',
    }),
  ).toBeOnTheScreen();
});

test('a capped reading shows 500+ and says so to a screen reader', async () => {
  await show(stateFor([crri({ pm25: 900 })]));
  expect(screen.getByText('500+')).toBeOnTheScreen();
  expect(
    screen.getByRole('button', {
      name: 'AQI 500+, Severe, from CRRI Mathura Road, 14 minutes ago',
    }),
  ).toBeOnTheScreen();
});

test('a partial reading is labelled partial, on screen and for a screen reader', async () => {
  await show(stateFor([crri({ pm10: null, pm25: null, no2: 90 })]));
  expect(screen.getByText('partial')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: /, partial reading$/ })).toBeOnTheScreen();
});

test('tapping the AQI block opens /explainer', async () => {
  await show(stateFor([crri()]));
  await fireEvent.press(screen.getByRole('button', { name: /^AQI 412/ }));
  expect(mockPush).toHaveBeenCalledWith('/explainer');
});

test('a chip tap changes the advice but not the saved group', async () => {
  await show(stateFor([crri()]));
  await fireEvent.press(screen.getByRole('button', { name: 'Children' }));
  expect(screen.getByText(getAdvice('severe', 'children').watch_for)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Children' }).props.accessibilityState).toEqual({
    selected: true,
  });
  expect(useSettings.getState().group).toBe('general');
});

test('the tiles show PM2.5 and PM10, and the trend from the last24h points', async () => {
  mocked.last24h.mockReturnValue({
    data: {
      meta: {
        id: 'x',
        name: 'x',
        city: 'Delhi',
        columns: ['timestamp_ist', 'pm25'],
        parameters: {},
      },
      data: [
        [seen(14 + 180), 40],
        [seen(14), 278.7],
      ],
    },
  } as unknown as ReturnType<typeof useLast24h>);
  const s = crri();
  await show(stateFor([s]));
  expect(mocked.last24h).toHaveBeenCalledWith(s.provider, s.id);
  expect(screen.getByLabelText('PM2.5: 279 µg/m³')).toBeOnTheScreen();
  expect(screen.getByLabelText('PM10: 448 µg/m³')).toBeOnTheScreen();
  expect(screen.getByLabelText('vs 3 h ago: ↑ worse')).toBeOnTheScreen();
});

test('without trend data the trend tile says there is no comparison', async () => {
  await show(stateFor([crri()]));
  expect(screen.getByLabelText('vs 3 h ago: no comparison')).toBeOnTheScreen();
});

test('the share button opens /share', async () => {
  await show(stateFor([crri()]));
  await fireEvent.press(screen.getByRole('button', { name: 'Share this reading' }));
  expect(mockPush).toHaveBeenCalledWith('/share');
});

// Share and Now use one rule, so the button never opens "Nothing to share" (Task 20, D13).
test('no share button for a reading with no readable time', async () => {
  await show({ ...stateFor([crri()]), ageMinutes: Infinity } as NowState);
  expect(screen.queryByRole('button', { name: 'Share this reading' })).toBeNull();
});

// --- no reading (Review Focus 2) ---------------------------------------------------

test('renders "No reading" when aqi is null, never 0 or Good', async () => {
  const quiet = silent({ name: 'Quiet Monitor', ...northOf(HOME, 2) });
  const state = stateFor([quiet]);
  expect(state.kind).toBe('no_reading');
  await show(state);
  expect(screen.getByText('No reading')).toBeOnTheScreen();
  expect(screen.getByText('Quiet Monitor is not reporting a value right now.')).toBeOnTheScreen();
  expect(screen.queryByText('0')).toBeNull();
  expect(screen.queryByText('Good')).toBeNull();
  expect(screen.queryByText(DISCLAIMER_EN, { exact: false })).toBeNull();
  expect(screen.queryAllByTestId('tile')).toHaveLength(0);
});

test('a saved station that left the feed shows "No reading" and says so', async () => {
  const gone = crri();
  await show(stateFor([crri({ id: 'other' })], stationPlace(gone)));
  expect(screen.getByText('No reading')).toBeOnTheScreen();
  expect(screen.getByText('This monitor is no longer in the OAQ feeds.')).toBeOnTheScreen();
});

// --- city ------------------------------------------------------------------------

test('a city reading shows the average label and range', async () => {
  const a = crri({ city: 'Delhi' });
  const b = station({
    city: 'Delhi',
    ...northOf(HOME, 3),
    pm25: 120,
    pm10: 100,
    no2: 40,
    last_seen: seen(30),
  });
  const state = stateFor([a, b], cityPlace('Delhi', HOME));
  expect(state.kind).toBe('city');
  await show(state);
  const avg = Math.round((412 + computeAqi({ pm25: 120, pm10: 100, no2: 40 })!.aqi) / 2);
  expect(screen.getByRole('header', { name: 'Delhi' })).toBeOnTheScreen();
  expect(screen.getByText('City average of 2 reporting monitors · 30 min ago')).toBeOnTheScreen();
  expect(
    screen.getByRole('button', {
      name: `AQI ${avg}, Very Poor, average of 2 monitors in Delhi, 30 minutes ago`,
    }),
  ).toBeOnTheScreen();
  expect(
    screen.getByText(
      `PM2.5 leads · range ${computeAqi({ pm25: 120, pm10: 100, no2: 40 })!.aqi} to 412`,
    ),
  ).toBeOnTheScreen();
  expect(screen.queryAllByTestId('tile')).toHaveLength(0);
});

test('a city with no current reading shows "No current reading"', async () => {
  const state = stateFor([crri()], cityPlace('Shimla', { lat: 31.1, lon: 77.17 }));
  await show(state);
  expect(screen.getByText('No current reading')).toBeOnTheScreen();
  expect(screen.queryByText('Severe')).toBeNull();
});

// --- stale -----------------------------------------------------------------------

const vikas = station({
  name: 'Vikas Sadan',
  ...northOf(HOME, 3.4),
  pm25: 150,
  last_seen: seen(12),
});
const ALT: Nearest = { station: vikas as Nearest['station'], distanceKm: 3.4 };

test('stale state shows amber banner and alternative monitor', async () => {
  mocked.alternative.mockReturnValue(ALT);
  const s = crri({ last_seen: seen(160) });
  const state = stateFor([s], stationPlace(s));
  await show(state);
  expect(mocked.alternative).toHaveBeenCalledWith(s, { lat: s.lat, lon: s.lon });
  expect(
    screen.getByText(
      'Last reading 2 h 40 min ago. The monitor may be down. Showing the nearest reporting monitor below.',
    ),
  ).toBeOnTheScreen();
  // The alert's label leaves out the age, so TalkBack does not re-announce it each minute.
  expect(
    screen.getByRole('alert', {
      name: 'The last reading is more than 90 minutes old. The monitor may be down. Showing the nearest reporting monitor below.',
    }),
  ).toBeOnTheScreen();
  // The number stays, with the reading time instead of "tap for scale".
  expect(screen.getByText('412')).toBeOnTheScreen();
  expect(screen.getByText('as of 2:50 pm')).toBeOnTheScreen();
  expect(screen.getByText('Advice at 2:50 pm')).toBeOnTheScreen();
  const card = screen.getByTestId('alternative');
  expect(within(card).getByText('Nearest reporting monitor')).toBeOnTheScreen();
  expect(within(card).getByText('Vikas Sadan')).toBeOnTheScreen();
  expect(
    within(card).getByText(
      'Very Poor · reference station · 3.4 km from CRRI Mathura Road · 12 min ago',
    ),
  ).toBeOnTheScreen();
  expect(within(card).getByText('V')).toBeOnTheScreen();
});

test('stale without an alternative: the banner alone, no card', async () => {
  const s = crri({ last_seen: seen(100) });
  await show(stateFor([s], stationPlace(s)));
  expect(
    screen.getByText('Last reading 1 h 40 min ago. The monitor may be down.'),
  ).toBeOnTheScreen();
  expect(
    screen.getByRole('alert', {
      name: 'The last reading is more than 90 minutes old. The monitor may be down.',
    }),
  ).toBeOnTheScreen();
  expect(screen.queryByTestId('alternative')).toBeNull();
});

// Review pass 1, #3: the banner is a polite live region, so a label that changed every
// minute would be announced every minute.
test('the stale banner label stays the same across a minute tick', async () => {
  const s = crri({ last_seen: seen(160) });
  const place = stationPlace(s);
  await show(stateFor([s], place));
  const before = screen.getByRole('alert').props.accessibilityLabel;
  const later = new Date(NOW + MIN);
  mocked.now.mockReturnValue(later);
  mocked.reading.mockReturnValue({
    ...resolvePlaceReading(place, snapshotOf(result([s])), HOME, later),
    ...COMMON,
  });
  await screen.rerender(<NowScreen />);
  expect(
    screen.getByText('Last reading 2 h 41 min ago. The monitor may be down.'),
  ).toBeOnTheScreen();
  expect(screen.getByRole('alert').props.accessibilityLabel).toBe(before);
});

test('"Use this monitor" saves and selects the alternative', async () => {
  mocked.alternative.mockReturnValue(ALT);
  const s = crri({ last_seen: seen(160) });
  await show(stateFor([s], stationPlace(s)));
  await fireEvent.press(screen.getByRole('button', { name: 'Use this monitor' }));
  const { places, selectedKey } = usePlaces.getState();
  expect(places).toEqual([
    expect.objectContaining({ kind: 'station', name: 'Vikas Sadan', stationId: vikas.id }),
  ]);
  expect(selectedKey).toBe(places[0]!.key);
});

test('"Use this monitor" at 10 places shows the limit and saves nothing', async () => {
  for (let i = 0; i < 10; i += 1) {
    usePlaces.getState().add({ kind: 'point', name: `P${i}`, lat: 20 + i, lon: 77, alerts: false });
  }
  mocked.alternative.mockReturnValue(ALT);
  const s = crri({ last_seen: seen(160) });
  await show(stateFor([s], stationPlace(s)));
  await fireEvent.press(screen.getByRole('button', { name: 'Use this monitor' }));
  expect(
    screen.getByText('You have 10 saved places. Remove one in Places to use this monitor.'),
  ).toBeOnTheScreen();
  expect(usePlaces.getState().places).toHaveLength(10);
});

test('a future-dated station shows the future copy and never a number of minutes', async () => {
  const s = crri({ last_seen: seen(-180) });
  const state = stateFor([s], stationPlace(s));
  expect(state).toMatchObject({ kind: 'reading', stale: true, ageMinutes: Infinity });
  await show(state);
  expect(
    screen.getByRole('alert', {
      name: 'This monitor reports a time in the future, so its reading may be wrong.',
    }),
  ).toBeOnTheScreen();
  expect(
    screen.getByText('CRRI Mathura Road · reference station · 1.8 km · time unclear'),
  ).toBeOnTheScreen();
  expect(screen.queryByText(/min ago|Infinity/)).toBeNull();
  expect(
    screen.getByRole('button', { name: /^AQI 412, Severe, from CRRI Mathura Road, time unclear$/ }),
  ).toBeOnTheScreen();
});

// --- could not refresh (D8) --------------------------------------------------------

// Review pass 1, #1: group opacity fades text under 4.5:1, so the could-not-refresh
// state dims only the band fill (a tint with a band-coloured border) and keeps every
// text token at full strength.
test.each(['dark', 'light'] as const)(
  'could not refresh (%s): grey banner with the fetchedAt time, a dimmed fill, full-strength text',
  async (scheme) => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
    await show(stateFor([crri()], null, { offline: true, fetchedAt: NOW - 30 * MIN }));
    expect(
      screen.getByRole('alert', {
        name: 'Could not refresh. Showing data loaded at 5:00 pm. Pull down to retry.',
      }),
    ).toBeOnTheScreen();
    const block = screen.getByRole('button', { name: /^AQI 412/ });
    expect(block).toHaveStyle({
      backgroundColor: dimmedFill('severe', TOKENS[scheme].surface),
      borderColor: BAND_COLORS.severe,
    });
    expect(within(block).getByText('Severe')).toHaveStyle({ color: TOKENS[scheme].text });
    expect(
      StyleSheet.flatten(screen.getByTestId('now-content').props.style)?.opacity,
    ).toBeUndefined();
    expect(screen.queryByText(/offline/i)).toBeNull();
  },
);

test('a fresh reading keeps the band fill', async () => {
  await show(stateFor([crri()]));
  expect(screen.getByRole('button', { name: /^AQI 412/ })).toHaveStyle({
    backgroundColor: BAND_COLORS.severe,
  });
});

test('failedProviders names the networks with no new data', async () => {
  await show(stateFor([crri()], null, { failedProviders: ['airview', 'cpcb'] }));
  expect(
    screen.getByText('No new data from CPCB and AirView+; their monitors show earlier readings.'),
  ).toBeOnTheScreen();
});

// --- no monitor ------------------------------------------------------------------

const SHIMLA = { lat: 31.1, lon: 77.17 };

test('no_monitor state shows nearest city and search button', async () => {
  const state = stateFor([crri()], null, {}, SHIMLA);
  expect(state.kind).toBe('no_monitor');
  await show(state);
  expect(screen.getByRole('header', { name: 'No monitor within 25 km of you' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Delhi, AQI 412, Severe' }));
  const { places, selectedKey } = usePlaces.getState();
  expect(places).toEqual([expect.objectContaining({ kind: 'city', name: 'Delhi', city: 'Delhi' })]);
  expect(selectedKey).toBe(places[0]!.key);
  await fireEvent.press(screen.getByRole('button', { name: 'Search another city' }));
  expect(mockPush).toHaveBeenCalledWith('/search');
});

test('no_monitor: "Host a monitor" opens the OAQ page', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await show(stateFor([crri()], null, {}, SHIMLA));
  await fireEvent.press(screen.getByRole('link', { name: 'Host a monitor' }));
  expect(open).toHaveBeenCalledWith('https://oaq.notf.in/own');
});

test('no_monitor for a point place names the place', async () => {
  await show(stateFor([crri()], pointPlace(SHIMLA, 'Cottage')));
  expect(
    screen.getByRole('header', { name: 'No monitor within 25 km of Cottage' }),
  ).toBeOnTheScreen();
});

// --- denied (Task 13, D7; Task 14, D10, D11) ----------------------------------------

test('denied state shows the location banner', async () => {
  setLocation({ status: 'denied', coords: null });
  await show({ kind: 'denied', reason: 'denied', canAskAgain: true });
  expect(
    screen.getByRole('alert', {
      name: 'Location is off. Use my location for the nearest monitor.',
    }),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Use my location' }));
  expect(request).toHaveBeenCalledTimes(1);
});

test('denied for good: "Open settings" opens the system settings', async () => {
  const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  setLocation({ status: 'denied', coords: null, canAskAgain: false });
  await show({ kind: 'denied', reason: 'denied', canAskAgain: false });
  expect(
    screen.getByRole('alert', { name: 'Location permission is off for AirTruth.' }),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Open settings' }));
  expect(settings).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
});

test('services off: "Turn on location" asks, which can show the system dialog', async () => {
  setLocation({ status: 'unavailable', coords: null, servicesEnabled: false });
  await show({ kind: 'denied', reason: 'services_off', canAskAgain: true });
  expect(
    screen.getByRole('alert', { name: 'Location is turned off on this phone.' }),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Turn on location' }));
  expect(request).toHaveBeenCalledTimes(1);
});

test('no fix: "Try again" refreshes the location without prompting', async () => {
  setLocation({ status: 'unavailable', coords: null });
  await show({ kind: 'denied', reason: 'no_fix', canAskAgain: true });
  expect(screen.getByRole('alert', { name: 'Could not find your location.' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
});

test('denied lists saved places to pick from, with their readings', async () => {
  const s = crri();
  const home = usePlaces.getState().add({ ...stationPlace(s), name: 'Home' });
  usePlaces.getState().add(pointPlace(SHIMLA, 'Cottage'));
  setLocation({ status: 'denied', coords: null });
  await show({ kind: 'denied', reason: 'denied', canAskAgain: true }, [s]);
  expect(screen.getByText('Or choose a saved place')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Cottage, no reading' })).toBeOnTheScreen();
  // Review pass 1, #8: a picked reading shows its age, so a stale one reads as stale.
  expect(screen.getByText('Severe · 14 min ago')).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole('button', { name: 'Home, AQI 412, Severe, 14 minutes ago' }),
  );
  expect(usePlaces.getState().selectedKey).toBe(home.key);
});

test('the place picker re-ages on a minute tick without re-selecting the monitors', async () => {
  const s = crri();
  usePlaces.getState().add({ ...stationPlace(s), name: 'Home' });
  usePlaces.getState().add(pointPlace(SHIMLA, 'Cottage'));
  setLocation({ status: 'denied', coords: null });
  await show({ kind: 'denied', reason: 'denied', canAskAgain: true }, [s]);
  const selections = jest.mocked(selectReading).mock.calls.length;
  expect(selections).toBe(2);
  mocked.now.mockReturnValue(new Date(NOW + MIN));
  await screen.rerender(<NowScreen />);
  expect(screen.getByText('Severe · 15 min ago')).toBeOnTheScreen();
  expect(jest.mocked(selectReading).mock.calls.length).toBe(selections);
});

test('denied with no saved places offers a city search', async () => {
  setLocation({ status: 'denied', coords: null });
  await show({ kind: 'denied', reason: 'denied', canAskAgain: true });
  expect(screen.getByText('Pick a city to see its air quality.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Search a city' }));
  expect(mockPush).toHaveBeenCalledWith('/search');
});

test('a selected place with location denied keeps a compact banner; granting selects the current location', async () => {
  const s = crri();
  const place = usePlaces.getState().add({ ...stationPlace(s), name: 'Home' });
  usePlaces.getState().select(place.key);
  setLocation({ status: 'denied', coords: null });
  await show(stateFor([s], place, {}, HOME));
  expect(screen.getByText('412')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Use my location' }));
  expect(request).toHaveBeenCalledTimes(1);
  expect(usePlaces.getState().selectedKey).toBeNull();
});

test('a selected place with location granted shows no location banner', async () => {
  const s = crri();
  await show(stateFor([s], stationPlace(s)));
  expect(screen.queryByRole('button', { name: 'Use my location' })).toBeNull();
});

test('a refused request keeps the selected place', async () => {
  const s = crri();
  const place = usePlaces.getState().add({ ...stationPlace(s), name: 'Home' });
  usePlaces.getState().select(place.key);
  setLocation({ status: 'denied', coords: null });
  request.mockResolvedValueOnce(location({ status: 'denied', coords: null }));
  await show(stateFor([s], place));
  await fireEvent.press(screen.getByRole('button', { name: 'Use my location' }));
  expect(usePlaces.getState().selectedKey).toBe(place.key);
});

// --- loading, error, refresh -----------------------------------------------------

test('loading shows the skeleton, no spinner', async () => {
  await show({ kind: 'loading' });
  expect(screen.getByRole('progressbar', { name: 'Finding monitors near you…' })).toBeOnTheScreen();
});

test('error shows the message and Try again refetches', async () => {
  await show({ kind: 'error', message: 'errors.noData' });
  expect(screen.getByRole('alert', { name: 'Could not load air quality data.' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledTimes(1);
});

test('pull to refresh calls refetch and location.refresh', async () => {
  await show(stateFor([crri()]));
  const control = screen.getByTestId('now-scroll').props.refreshControl;
  await act(async () => {
    await control.props.onRefresh();
  });
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('now-scroll').props.refreshControl.props.refreshing).toBe(false);
});

// Review pass 1, #2: nothing under the could-not-refresh banner may call the data live.
const NOT_LIVE = /offline|live|just fetched/i;
/** Every text node and accessibility label on screen that matches `re`. */
const shown = (re: RegExp) => [...screen.queryAllByText(re), ...screen.queryAllByLabelText(re)];

test('could not refresh over a city: no offline, live or just-fetched copy', async () => {
  const a = crri({ city: 'Delhi' });
  const b = station({ city: 'Delhi', ...northOf(HOME, 3), pm25: 120, pm10: 100, no2: 40 });
  await show(stateFor([a, b], cityPlace('Delhi', HOME), { offline: true }));
  expect(screen.getByText(/^City average of 2 reporting monitors/)).toBeOnTheScreen();
  expect(shown(NOT_LIVE)).toEqual([]);
});

test('could not refresh over a stale reading with an alternative: no live copy', async () => {
  mocked.alternative.mockReturnValue(ALT);
  const s = crri({ last_seen: seen(160) });
  await show(stateFor([s], stationPlace(s), { offline: true }));
  expect(screen.getByText('Nearest reporting monitor')).toBeOnTheScreen();
  expect(shown(NOT_LIVE)).toEqual([]);
});

// Review pass 1, #17: the card shows for a future-dated reading too, so the banner says so.
test('a future-dated reading with an alternative names it in the banner', async () => {
  mocked.alternative.mockReturnValue(ALT);
  const s = crri({ last_seen: seen(-180) });
  await show(stateFor([s], stationPlace(s)));
  expect(
    screen.getByRole('alert', {
      name: 'This monitor reports a time in the future, so its reading may be wrong. Showing the nearest reporting monitor below.',
    }),
  ).toBeOnTheScreen();
  expect(screen.getByTestId('alternative')).toBeOnTheScreen();
});

// Review pass 1, #4: a grant whose first fix outlasts the 10 s wait resolves
// `unavailable`; the permission is still granted, so Now follows the current location.
test.each([
  [
    'a grant still waiting for its first fix',
    { status: 'unavailable', servicesEnabled: true },
    null,
  ],
  [
    'services still off after the dialog',
    { status: 'unavailable', servicesEnabled: false },
    'kept',
  ],
] as const)('"Use my location" after %s', async (_, outcome, expected) => {
  const s = crri();
  const place = usePlaces.getState().add({ ...stationPlace(s), name: 'Home' });
  usePlaces.getState().select(place.key);
  setLocation({ status: 'denied', coords: null });
  request.mockResolvedValueOnce(location({ ...outcome, coords: null }));
  await show(stateFor([s], place));
  await fireEvent.press(screen.getByRole('button', { name: 'Use my location' }));
  expect(usePlaces.getState().selectedKey).toBe(expected === null ? null : place.key);
});

// Review pass 1, #6, #18: a full list says so for a city, with MAX_PLACES in the copy.
test('opening the nearest city at 10 places shows the city limit and saves nothing', async () => {
  for (let i = 0; i < 10; i += 1) {
    usePlaces.getState().add({ kind: 'point', name: `P${i}`, lat: 20 + i, lon: 77, alerts: false });
  }
  await show(stateFor([crri()], null, {}, SHIMLA));
  await fireEvent.press(screen.getByRole('button', { name: 'Delhi, AQI 412, Severe' }));
  expect(
    screen.getByText('You have 10 saved places. Remove one in Places to add this city.'),
  ).toBeOnTheScreen();
  expect(usePlaces.getState().places).toHaveLength(10);
});

// Review pass 1, #7: counts pick singular or plural in code, not through i18next's
// `count` (Intl.PluralRules, D15), so one monitor is "1 monitor".
test('a city average of one monitor reads in the singular', async () => {
  const state = stateFor([crri({ city: 'Delhi' })], cityPlace('Delhi', HOME));
  await show(state);
  expect(screen.getByText('City average of 1 reporting monitor · 14 min ago')).toBeOnTheScreen();
  expect(
    screen.getByRole('button', {
      name: 'AQI 412, Severe, average of 1 monitor in Delhi, 14 minutes ago',
    }),
  ).toBeOnTheScreen();
});

// Review pass 1, #9: the could-not-refresh banner already gives the time.
test('could not refresh hides the "Checked at" line', async () => {
  await show(stateFor([crri()], null, { offline: true, fetchedAt: NOW - 30 * MIN }));
  expect(screen.queryByText(/^Checked at/)).toBeNull();
  expect(screen.getByText(/Showing data loaded at 5:00 pm/)).toBeOnTheScreen();
});

// Review pass 1, #23: typed keys check key names, not interpolation variables, so a
// misnamed variable would leave "{{…}}" on screen. Render every data state and look.
test.each([
  ['reading', () => stateFor([crri()])],
  ['stale reading', () => stateFor([crri({ last_seen: seen(160) })], stationPlace(crri()))],
  [
    'offline city',
    () => stateFor([crri({ city: 'Delhi' })], cityPlace('Delhi', HOME), { offline: true }),
  ],
  ['no reading', () => stateFor([silent({ ...northOf(HOME, 2) })])],
  ['no monitor', () => stateFor([crri()], null, { failedProviders: ['cpcb'] }, SHIMLA)],
  ['denied', (): NowState => ({ kind: 'denied', reason: 'denied', canAskAgain: true })],
  ['error', (): NowState => ({ kind: 'error', message: 'errors.noData' })],
] as const)('no interpolation placeholder reaches the screen: %s', async (_, make) => {
  mocked.alternative.mockReturnValue(ALT);
  await show(make());
  expect(shown(/\{\{|\}\}/)).toEqual([]);
});

// Review pass 2, #1: with no stations yet, the picker must not claim "no reading".
function showDeniedWithoutData(status: 'pending' | 'error') {
  const s = crri();
  usePlaces.getState().add({ ...stationPlace(s), name: 'Home' });
  setLocation({ status: 'denied', coords: null });
  mocked.reading.mockReturnValue({ kind: 'denied', reason: 'denied', canAskAgain: true });
  mocked.snapshot.mockReturnValue({
    snapshot: null,
    query: { status, refetch } as unknown as ReturnType<typeof useStationsSnapshot>['query'],
  });
  return render(<NowScreen />);
}

test('the picker before any data: loading rows, never "no reading"', async () => {
  await showDeniedWithoutData('pending');
  expect(screen.getByRole('button', { name: 'Home, loading' })).toBeOnTheScreen();
  expect(screen.queryByText('No reading')).toBeNull();
  expect(screen.queryByLabelText(/no reading/)).toBeNull();
});

test('the picker when the data failed to load: the no-data banner with Try again', async () => {
  await showDeniedWithoutData('error');
  expect(screen.getByRole('alert', { name: 'Could not load air quality data.' })).toBeOnTheScreen();
  expect(screen.queryByText('No reading')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Home, loading' })).toBeOnTheScreen();
});

// Review pass 2, #5: a save error belongs to the view that raised it.
test('a full-list error from "Use this monitor" does not follow Now to the nearest-city view', async () => {
  for (let i = 0; i < 10; i += 1) {
    usePlaces.getState().add({ kind: 'point', name: `P${i}`, lat: 20 + i, lon: 77, alerts: false });
  }
  mocked.alternative.mockReturnValue(ALT);
  const s = crri({ last_seen: seen(160) });
  await show(stateFor([s], stationPlace(s)));
  await fireEvent.press(screen.getByRole('button', { name: 'Use this monitor' }));
  expect(screen.getByText(/to use this monitor\.$/)).toBeOnTheScreen();
  mocked.alternative.mockReturnValue(null);
  mocked.reading.mockReturnValue(stateFor([crri()], null, {}, SHIMLA));
  await screen.rerender(<NowScreen />);
  expect(screen.getByRole('header', { name: 'No monitor within 25 km of you' })).toBeOnTheScreen();
  expect(screen.queryByText(/saved places/)).toBeNull();
});
