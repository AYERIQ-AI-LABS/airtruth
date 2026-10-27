import '../src/i18n';

import { cityAverage, cityGroups, MAX_PLACES, type Station } from '@airtruth/aqi';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Linking, StyleSheet } from 'react-native';

import { BUNDLED_PROVIDERS } from '../src/api/providers';
import { useProviders } from '../src/api/queries';
import { useLocation } from '../src/hooks/useLocation';
import { useStationsSnapshot } from '../src/hooks/useNearest';
import type { LocationSnapshot } from '../src/store/location';
import en from '../src/i18n/en.json';
import { usePlaces } from '../src/store/places';
import { HOME, northOf, NOW, seen, snap, station } from '../test/stations';
import { useSettings } from '../src/store/settings';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// Task 15, D7, D8, D15, D16: the Search modal over real search results; the
// stations, the location and the router are mocked, the places store is real.
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStationsSnapshot: jest.fn(),
  useStaleAlternative: () => null,
}));
jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/api/queries', () => ({
  ...jest.requireActual('../src/api/queries'),
  useAllStations: () => ({ refetch: jest.fn() }),
  useLast24h: () => ({ data: undefined }),
  useProviders: jest.fn(),
}));
// A phone with a 3-button navigation bar (device check F2).
const INSET_BOTTOM = 48;
jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  return {
    ...actual,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 48, left: 0 }),
  };
});
const mockBack = jest.fn();
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  return { ...actual, useRouter: () => ({ ...actual.useRouter(), back: mockBack }) };
});

type Query = ReturnType<typeof useStationsSnapshot>['query'];
const refetch = jest.fn();
const request = jest.fn<Promise<LocationSnapshot>, []>();

const BENGALURU = { lat: 12.97, lon: 77.59 };
const kunj = station({ name: 'Vasant Kunj', ...northOf(HOME, 9), pm25: 160 });
const vihar = station({
  name: 'Vasant Vihar, Sector A',
  ...northOf(HOME, 8),
  provider: 'airview',
  type: 'Sensor',
});
const crri = station({ name: 'CRRI Mathura Road', ...northOf(HOME, 2) });
const silk = station({ name: 'Silk Board', city: 'Bengaluru', ...BENGALURU });
const kolar = station({
  name: 'Kolar Bus Stand',
  city: 'Kolar',
  lat: 13.1,
  lon: 78.1,
  last_seen: seen(200),
});
const STATIONS = [kunj, vihar, crri, silk, kolar];

function stations(list: Station[] | null, status: Query['status'] = 'success') {
  jest.mocked(useStationsSnapshot).mockReturnValue({
    snapshot: list ? snap(list) : null,
    query: { status, refetch } as unknown as Query,
  });
}
function location(over: Partial<LocationSnapshot> = {}) {
  jest.mocked(useLocation).mockReturnValue({
    status: 'granted',
    coords: HOME,
    canAskAgain: true,
    locating: false,
    servicesEnabled: true,
    ...over,
    request,
    refresh: jest.fn(),
  });
}

beforeEach(() => {
  usePlaces.setState({ places: [], selectedKey: null });
  stations(STATIONS);
  location();
  jest.mocked(useProviders).mockReturnValue({
    providers: [...BUNDLED_PROVIDERS],
    query: {} as ReturnType<typeof useProviders>['query'],
  });
  mockBack.mockClear();
  refetch.mockClear();
  request.mockReset();
});

// Through the real router, since the screen sets its header with Stack.Screen.
const open = () => renderRouter('./app', { initialUrl: '/search' });
const type = async (text: string) =>
  fireEvent.changeText(screen.getByLabelText('Search cities and monitors'), text);
const places = () => usePlaces.getState().places;
const selected = () => places().find((p) => p.key === usePlaces.getState().selectedKey);

test('"vasant" shows the Delhi heading with its stations, and no Bengaluru one', async () => {
  await open();
  await type('vasant');
  expect(screen.getByRole('header', { name: 'Delhi · 2 matches' })).toBeTruthy();
  expect(screen.getByText('Vasant Kunj')).toBeTruthy();
  expect(screen.getByText('Vasant Vihar, Sector A')).toBeTruthy();
  // The band is named in text next to its colour (review pass 1, I1).
  expect(screen.getByText('AirView+ · community sensor · Satisfactory')).toBeTruthy();
  expect(screen.getByText('CPCB · reference station · Very Poor')).toBeTruthy();
  expect(screen.queryByText('Silk Board')).toBeNull();
  // No Cities section: "Delhi" does not match "vasant", and the heading names it (F7).
  expect(screen.queryByRole('header', { name: 'Cities' })).toBeNull();
  // Stations matched, so this is not "no match".
  expect(screen.queryByText(/No city or monitor matches/)).toBeNull();
  await type('delhi');
  expect(screen.getByRole('header', { name: 'Cities' })).toBeTruthy();
  const delhi = cityAverage(cityGroups([kunj, vihar, crri], new Date(NOW))[0]!)!;
  expect(screen.getByText(`${en.bands[delhi.aqi.band].name} · 3 reporting monitors`)).toBeTruthy();
});

test('selecting a station adds a station place, selects it and goes back', async () => {
  await open();
  await type('vasant kunj');
  await fireEvent.press(screen.getByRole('button', { name: /^Vasant Kunj, AQI/ }));
  expect(places()).toHaveLength(1);
  expect(selected()).toMatchObject({
    kind: 'station',
    name: 'Vasant Kunj',
    provider: 'cpcb',
    stationId: kunj.id,
    lat: kunj.lat,
    lon: kunj.lon,
    alerts: false,
  });
  expect(mockBack).toHaveBeenCalledTimes(1);
});

test('selecting a city adds a city place at its centroid and selects it', async () => {
  await open();
  await type('delhi');
  await fireEvent.press(screen.getByRole('button', { name: /^Delhi, AQI/ }));
  const [group] = cityGroups([kunj, vihar, crri], new Date(Date.parse('2026-10-26T12:00:00Z')));
  expect(selected()).toMatchObject({
    kind: 'city',
    name: 'Delhi',
    city: 'Delhi',
    lat: group!.centroid.lat,
    lon: group!.centroid.lon,
  });
  expect(mockBack).toHaveBeenCalledTimes(1);
});

test('a city with only stale monitors reads "No current reading" and can be saved', async () => {
  await open();
  await type('kolar');
  // "No reading" is said once (review pass 1, N1).
  const row = screen.getByRole('button', { name: 'Kolar, no reading' });
  expect(within(row).getByText('No current reading')).toBeTruthy();
  await fireEvent.press(row);
  expect(selected()).toMatchObject({ kind: 'city', city: 'Kolar', lat: 13.1, lon: 78.1 });
});

test('picking a saved station again selects it and adds nothing', async () => {
  const saved = usePlaces.getState().add({
    kind: 'station',
    name: 'Vasant Kunj',
    provider: 'cpcb',
    stationId: kunj.id,
    lat: kunj.lat!,
    lon: kunj.lon!,
    alerts: true,
  });
  await open();
  await type('vasant kunj');
  await fireEvent.press(screen.getByRole('button', { name: /^Vasant Kunj, AQI/ }));
  expect(places()).toEqual([saved]);
  expect(selected()).toEqual(saved);
});

test('at 10 places the limit shows, nothing is selected and the modal stays', async () => {
  for (let i = 0; i < MAX_PLACES; i++) {
    usePlaces.getState().add({ kind: 'point', name: `P${i}`, lat: 20 + i, lon: 77, alerts: false });
  }
  await open();
  await type('vasant kunj');
  await fireEvent.press(screen.getByRole('button', { name: /^Vasant Kunj, AQI/ }));
  expect(
    screen.getByText('You have 10 saved places. Remove one in Places to add another.'),
  ).toBeTruthy();
  expect(usePlaces.getState().selectedKey).toBeNull();
  expect(mockBack).not.toHaveBeenCalled();
});

// D8 as changed by the owner on 26 October (option c): the row saves nothing; it
// shows the live current location on Now, as the pinned Places row does.
describe('Use my current location (D8)', () => {
  const useCurrent = () => screen.getByRole('button', { name: 'Use my current location' });
  const granted = (over: Partial<LocationSnapshot> = {}): LocationSnapshot => ({
    status: 'granted',
    coords: BENGALURU,
    canAskAgain: true,
    locating: false,
    servicesEnabled: true,
    ...over,
  });
  const selectHome = () =>
    usePlaces.getState().addAndSelect({
      kind: 'point',
      name: 'Home',
      lat: HOME.lat,
      lon: HOME.lon,
      alerts: false,
    });

  test('granted: Now follows the live location, nothing is saved, the modal closes', async () => {
    selectHome();
    await open();
    await fireEvent.press(useCurrent());
    expect(usePlaces.getState().selectedKey).toBeNull();
    expect(places()).toHaveLength(1);
    expect(request).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['a grant', granted()],
    // Permission granted but the first fix outlasted the wait: Now finds it (Task 14, D10).
    ['a grant whose fix is late', granted({ status: 'unavailable', coords: null })],
  ])('not granted: it asks, and %s shows the live location', async (_, answer) => {
    selectHome();
    location({ status: 'denied', coords: null });
    request.mockResolvedValue(answer);
    await open();
    await fireEvent.press(useCurrent());
    expect(request).toHaveBeenCalledTimes(1);
    expect(usePlaces.getState().selectedKey).toBeNull();
    expect(places()).toHaveLength(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  test.each([
    [
      'denied for good',
      { status: 'denied', coords: null, canAskAgain: false },
      'Location permission is off for AirTruth.',
    ],
    // Declining the prompt just now is also a denial; Now's "Use my location" copy does
    // not fit here (review pass 1, M2).
    [
      'declined, may ask again',
      { status: 'denied', coords: null, canAskAgain: true },
      'Location permission is off for AirTruth.',
    ],
    [
      'services off',
      { status: 'unavailable', coords: null, servicesEnabled: false },
      'Location is turned off on this phone.',
    ],
  ] as const)('%s: it says why, keeps the selection and stays open', async (_, answer, message) => {
    selectHome();
    const key = usePlaces.getState().selectedKey;
    location({ status: 'denied', coords: null });
    request.mockResolvedValue(granted(answer));
    await open();
    await fireEvent.press(useCurrent());
    expect(screen.getByText(message)).toBeTruthy();
    // Announced by TalkBack when it appears (review pass 1, M3).
    expect(screen.getByText(message).props.accessibilityLiveRegion).toBe('polite');
    expect(usePlaces.getState().selectedKey).toBe(key);
    expect(mockBack).not.toHaveBeenCalled();
  });

  // Review pass 2, N-N2: as on Now, a permission that cannot be asked again offers
  // the phone's settings; one that can be asked again does not.
  test('denied for good offers Open settings', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    location({ status: 'denied', coords: null });
    request.mockResolvedValue(granted({ status: 'denied', coords: null, canAskAgain: false }));
    await open();
    await fireEvent.press(useCurrent());
    await fireEvent.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(openSettings).toHaveBeenCalledTimes(1);
    request.mockResolvedValue(granted({ status: 'denied', coords: null, canAskAgain: true }));
    await open();
    await fireEvent.press(useCurrent());
    expect(screen.getByText('Location permission is off for AirTruth.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open settings' })).toBeNull();
    openSettings.mockRestore();
  });

  // Review pass 1, M7: the modal closed while the prompt was open.
  test('an answer that arrives after the modal closed changes nothing', async () => {
    selectHome();
    const key = usePlaces.getState().selectedKey;
    location({ status: 'denied', coords: null });
    let answer: ((s: LocationSnapshot) => void) | null = null;
    request.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const view = await open();
    await fireEvent.press(useCurrent());
    expect(request).toHaveBeenCalledTimes(1);
    await view.unmount();
    await act(async () => answer?.(granted()));
    expect(usePlaces.getState().selectedKey).toBe(key);
    expect(mockBack).not.toHaveBeenCalled();
  });
});

test('the limit message is announced (review pass 1, M3)', async () => {
  for (let i = 0; i < MAX_PLACES; i++) {
    usePlaces.getState().add({ kind: 'point', name: `Q${i}`, lat: 20 + i, lon: 77, alerts: false });
  }
  await open();
  await type('vasant kunj');
  await fireEvent.press(screen.getByRole('button', { name: /^Vasant Kunj, AQI/ }));
  expect(
    screen.getByText('You have 10 saved places. Remove one in Places to add another.').props
      .accessibilityLiveRegion,
  ).toBe('polite');
});

// Review pass 1, M5: cached results after a failed refresh say how old they are.
test('a failed refresh over cached data shows when it was loaded, with Try again', async () => {
  stations(STATIONS, 'error');
  await open();
  expect(screen.getByText('Could not refresh. Showing data loaded at 5:30 pm.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledTimes(1);
  await type('vasant kunj');
  expect(screen.getByRole('button', { name: /^Vasant Kunj, AQI/ })).toBeTruthy();
});

test('fresh data shows no could-not-refresh banner', async () => {
  await open();
  expect(screen.queryByText(/Could not refresh/)).toBeNull();
});

// Review pass 1, M6: two same-name cities get headings told apart by a station.
test('same-name city sections have distinct headings', async () => {
  const maharashtra = station({
    name: 'Rachnakar Colony',
    city: 'Aurangabad',
    lat: 19.88,
    lon: 75.34,
  });
  const bihar = station({ name: 'Gurdeo Nagar', city: 'Aurangabad', lat: 24.75, lon: 84.37 });
  stations([maharashtra, bihar]);
  await open();
  await type('aurangabad');
  expect(
    screen.getByRole('header', { name: 'Aurangabad near Rachnakar Colony · 1 match' }),
  ).toBeTruthy();
  expect(
    screen.getByRole('header', { name: 'Aurangabad near Gurdeo Nagar · 1 match' }),
  ).toBeTruthy();
});

test('loading, no data with Try again, and no match', async () => {
  stations(null, 'pending');
  await open();
  expect(screen.getByText('Loading monitors…')).toBeTruthy();
  stations(null, 'error');
  await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledTimes(1);
  stations(STATIONS);
  await open();
  await type('zzz');
  expect(screen.getByText('No city or monitor matches “zzz”.')).toBeTruthy();
});

test('an empty query shows the current-location row and the hint, and no results', async () => {
  await open();
  expect(screen.getByRole('button', { name: 'Use my current location' })).toBeTruthy();
  expect(
    screen.getByText('Pick a city to follow its average, or a station for one exact monitor.'),
  ).toBeTruthy();
  expect(screen.queryByRole('header', { name: 'Cities' })).toBeNull();
});

// The native stack draws its header natively, so read the host props it is given.
interface Host {
  type: unknown;
  props: Record<string, unknown>;
  children: (Host | string)[];
}
function hosts(node: Host | string, type: string): Host[] {
  if (typeof node === 'string') return [];
  const own = node.type === type ? [node] : [];
  return [...own, ...node.children.flatMap((child) => hosts(child, type))];
}

test('/search is a modal over the tabs with the "Add a place" header', async () => {
  await renderRouter('./app', { initialUrl: '/search' });
  const root = screen.root as unknown as Host;
  expect(hosts(root, 'RNSScreenStackHeaderConfig').map((h) => h.props.title)).toContain(
    'Add a place',
  );
  // A modal, over the tabs (the stack's anchor), not a card pushed as the first screen.
  const modal = hosts(root, 'RNSModalScreen');
  expect(modal).toHaveLength(1);
  expect(modal[0]!.props.stackPresentation).toBe('modal');
  expect(hosts(root, 'RNSScreen').map((h) => h.props.screenId)).toContain('(tabs):0-0');
  expect(screen.getByLabelText('Search cities and monitors')).toBeTruthy();
});

// Device check F1: someone typing a city name sees the city before its stations.
test('the Cities section comes before the station sections', async () => {
  await open();
  await type('delhi');
  const headers = screen.getAllByRole('header').map((h) => h.props.children as string);
  const cities = headers.indexOf('Cities');
  const stationsHeading = headers.findIndex((h) => /^Delhi · \d+ matches$/.test(h));
  expect(cities).toBeGreaterThanOrEqual(0);
  expect(stationsHeading).toBeGreaterThan(cities);
});

// Device check F2: the end of the list clears the Android navigation bar.
test('the results scroll clear of the bottom inset', async () => {
  await open();
  const style = StyleSheet.flatten(screen.getByTestId('search-scroll').props.contentContainerStyle);
  expect(style.paddingBottom).toBeGreaterThanOrEqual(INSET_BOTTOM);
});
