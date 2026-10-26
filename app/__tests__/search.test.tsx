import '../src/i18n';

import { cityGroups, MAX_PLACES, type Station } from '@airtruth/aqi';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { BUNDLED_PROVIDERS } from '../src/api/providers';
import { useProviders } from '../src/api/queries';
import { useLocation } from '../src/hooks/useLocation';
import { useStationsSnapshot } from '../src/hooks/useNearest';
import type { LocationSnapshot } from '../src/store/location';
import { usePlaces, type NewPlace } from '../src/store/places';
import { HOME, northOf, seen, snap, station } from '../test/stations';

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
  expect(screen.getByText('AirView+ · community sensor')).toBeTruthy();
  expect(screen.queryByText('Silk Board')).toBeNull();
  // The Cities section offers Delhi itself.
  expect(screen.getByRole('header', { name: 'Cities' })).toBeTruthy();
  expect(screen.getByText('3 reporting monitors')).toBeTruthy();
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
  const row = screen.getByRole('button', { name: /^Kolar, no reading/ });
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

describe('Use my current location (D8)', () => {
  const useCurrent = () => screen.getByRole('button', { name: 'Use my current location' });
  const current = (): NewPlace | undefined =>
    places().find((p) => p.kind === 'point' && p.name === 'Current location');

  test('with a fix it adds a point "Current location" there and selects it', async () => {
    await open();
    await fireEvent.press(useCurrent());
    expect(selected()).toMatchObject({ kind: 'point', name: 'Current location', ...HOME });
    expect(request).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  test('tapped again elsewhere it moves that point instead of adding one', async () => {
    await open();
    await fireEvent.press(useCurrent());
    const elsewhere = northOf(HOME, 40);
    location({ coords: elsewhere });
    await open();
    await fireEvent.press(useCurrent());
    expect(places()).toHaveLength(1);
    expect(current()).toMatchObject(elsewhere);
    expect(selected()).toMatchObject(elsewhere);
  });

  test('without a fix it asks, and uses the fix the answer brings', async () => {
    location({ status: 'denied', coords: null });
    request.mockResolvedValue({
      status: 'granted',
      coords: BENGALURU,
      canAskAgain: true,
      locating: false,
      servicesEnabled: true,
    });
    await open();
    await fireEvent.press(useCurrent());
    expect(request).toHaveBeenCalledTimes(1);
    expect(selected()).toMatchObject({ kind: 'point', ...BENGALURU });
  });

  test.each([
    [
      'denied for good',
      { status: 'denied', canAskAgain: false },
      'Location permission is off for AirTruth.',
    ],
    [
      'services off',
      { status: 'unavailable', servicesEnabled: false },
      'Location is turned off on this phone.',
    ],
    ['no fix', { status: 'unavailable', servicesEnabled: true }, 'Could not find your location.'],
  ] as const)('%s: it says why and saves nothing', async (_, answer, message) => {
    location({ status: 'denied', coords: null });
    request.mockResolvedValue({
      coords: null,
      canAskAgain: true,
      locating: false,
      servicesEnabled: true,
      ...answer,
    });
    await open();
    await fireEvent.press(useCurrent());
    expect(screen.getByText(message)).toBeTruthy();
    expect(places()).toHaveLength(0);
    expect(mockBack).not.toHaveBeenCalled();
  });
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
