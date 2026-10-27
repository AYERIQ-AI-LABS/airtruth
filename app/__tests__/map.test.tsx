import '../src/i18n';

import type { Station } from '@airtruth/aqi';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { useRemoteConfig } from '../src/config/useRemoteConfig';
import { useLocation } from '../src/hooks/useLocation';
import { useStationsSnapshot } from '../src/hooks/useNearest';
import { useNow } from '../src/hooks/useNow';
import * as features from '../src/map/features';
import { resolveEngine } from '../src/map/MapProvider';
import type { LocationSnapshot } from '../src/store/location';
import { usePlaces } from '../src/store/places';
import { useSettings } from '../src/store/settings';
import { HOME, MIN, northOf, NOW, seen, snap, station } from '../test/stations';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// Task 16: the Map tab over real features; the stations, the location, the clock,
// the remote config and the router's navigate are mocked, MapLibre is the Jest
// stand-in (test/maplibreMock.tsx).
jest.mock('../src/map/features', () => {
  const actual = jest.requireActual('../src/map/features');
  return { ...actual, toFeatureCollection: jest.fn(actual.toFeatureCollection) };
});
// Review pass 1, M4: a stand-in Google engine and a spy on resolveEngine, so the tests
// see the tab choose its engine through resolveEngine, not a fallback.
const mockGoogle = jest.fn((_props: unknown) => null);
jest.mock('../src/map/engines', () => ({
  ENGINES: {
    ...jest.requireActual('../src/map/engines').ENGINES,
    google: (props: unknown) => mockGoogle(props),
  },
}));
jest.mock('../src/map/MapProvider', () => {
  const actual = jest.requireActual('../src/map/MapProvider');
  return { ...actual, resolveEngine: jest.fn(actual.resolveEngine) };
});
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStationsSnapshot: jest.fn(),
  useStaleAlternative: () => null,
}));
jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));
jest.mock('../src/config/useRemoteConfig', () => ({
  ...jest.requireActual('../src/config/useRemoteConfig'),
  useRemoteConfig: jest.fn(),
}));
jest.mock('../src/api/queries', () => ({
  ...jest.requireActual('../src/api/queries'),
  useAllStations: () => ({ refetch: jest.fn() }),
  useLast24h: () => ({ data: undefined }),
}));
const mockNavigate = jest.fn();
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  return {
    ...actual,
    useRouter: () => ({ ...actual.useRouter(), navigate: mockNavigate }),
  };
});

type Query = ReturnType<typeof useStationsSnapshot>['query'];
const build = jest.mocked(features.toFeatureCollection);
const refetch = jest.fn();

const crri = station({ name: 'CRRI Mathura Road', ...northOf(HOME, 1.8), pm25: 148, pm10: 262 });
const sensor = station({
  name: 'Okhla Sensor',
  type: 'Sensor',
  provider: 'airnet',
  pm25: null,
  pm10: 90,
});
const far = station({ name: 'Old Monitor', ...northOf(HOME, 30), last_seen: seen(200) });
const nowhere = station({ name: 'Nowhere', lat: null, lon: null });

function stations(list: Station[] | null, status: Query['status'] = 'success', fetchedAt = NOW) {
  jest.mocked(useStationsSnapshot).mockReturnValue({
    snapshot: list ? snap(list, fetchedAt) : null,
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
    request: jest.fn(),
    refresh: jest.fn(),
  });
}
function remote(defaultMapEngine: 'google' | 'maplibre' = 'google') {
  jest.mocked(useRemoteConfig).mockReturnValue({
    ...jest.requireActual('@airtruth/aqi').DEFAULT_REMOTE_CONFIG,
    defaultMapEngine,
  });
}

beforeEach(() => {
  build.mockClear();
  mockGoogle.mockClear();
  mockNavigate.mockClear();
  refetch.mockClear();
  usePlaces.setState({ places: [], selectedKey: null });
  useSettings.getState().set('mapEngine', undefined);
  stations([crri, sensor, far, nowhere]);
  location();
  remote();
  jest.mocked(useNow).mockReturnValue(new Date(NOW));
});

const open = () => renderRouter('./app', { initialUrl: '/map' });
const source = () => screen.getByTestId('maplibre-source-stations');
// The engine hands MapLibre the collection as a JSON string (review pass 1, M1).
const sourceData = () => JSON.parse(source().props.data as string) as features.StationFeatures;
const pressFeature = (index: number) =>
  act(async () => {
    const data = sourceData();
    (source().props.onPress as (e: unknown) => void)({
      nativeEvent: {
        features: [data.features[index]],
        lngLat: data.features[index]!.geometry.coordinates,
      },
      stopPropagation: jest.fn(),
    });
  });

describe('Map tab (Task 16)', () => {
  test('counts the monitors on the map and those with a reading, and labels the map', async () => {
    await open();
    expect(screen.getByText('3 monitors · 2 with a PM2.5 reading')).toBeTruthy();
    expect(screen.getByTestId('map-area').props.accessibilityLabel).toBe(
      'Map of 3 air quality monitors',
    );
  });

  test('the tab picks its engine through resolveEngine: the setting, else the remote default (D10)', async () => {
    const resolve = jest.mocked(resolveEngine);
    resolve.mockClear();
    await open();
    expect(resolve).toHaveBeenLastCalledWith('google');
    // Without the build flag, 'google' resolves to MapLibre.
    expect(screen.getByTestId('maplibre-map')).toBeTruthy();
    expect(mockGoogle).not.toHaveBeenCalled();
    useSettings.getState().set('mapEngine', 'maplibre');
    await open();
    expect(resolve).toHaveBeenLastCalledWith('maplibre');
  });

  test('the engine resolveEngine names is the one drawn, with the map props', async () => {
    jest.mocked(resolveEngine).mockReturnValue('google');
    await open();
    expect(screen.queryByTestId('maplibre-map')).toBeNull();
    expect(mockGoogle).toHaveBeenLastCalledWith(
      expect.objectContaining({
        theme: expect.any(String),
        userLocation: HOME,
        initialZoom: 10,
        features: expect.objectContaining({ type: 'FeatureCollection' }),
        onPressStation: expect.any(Function),
      }),
    );
    jest
      .mocked(resolveEngine)
      .mockImplementation(jest.requireActual('../src/map/MapProvider').resolveEngine);
  });

  test('a parameter chip recolours: the engine gets the PM10 collection', async () => {
    await open();
    const before = sourceData();
    await fireEvent.press(screen.getByRole('radio', { name: 'PM10' }));
    const after = sourceData();
    expect(after).not.toEqual(before);
    expect(after.features.map((f) => f.properties.value)).toEqual(
      features
        .toFeatureCollection([crri, sensor, far], 'pm10', new Date(NOW))
        .features.map((f) => f.properties.value),
    );
    expect(screen.getByText('3 monitors · 2 with a PM10 reading')).toBeTruthy();
  });

  test('#67: opening and closing the sheet builds no features and keeps the same collection', async () => {
    await open();
    const data = source().props.data;
    const calls = build.mock.calls.length;
    await pressFeature(0);
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'CRRI Mathura Road' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('station-sheet')).toBeNull();
    expect(build.mock.calls.length).toBe(calls);
    expect(source().props.data).toBe(data);
  });

  // Review pass 1, M1: the tab stays mounted, so a quiet minute, a new fix or a theme
  // change must not serialise and send the ~1,600 features to native again.
  test('a quiet minute, a new fix and a theme change send no new collection', async () => {
    const stringify = jest.spyOn(JSON, 'stringify');
    const sent = () =>
      stringify.mock.calls.filter(([v]) => (v as { type?: string })?.type === 'FeatureCollection')
        .length;
    await open();
    const first = sent();
    expect(first).toBeGreaterThan(0);
    jest.mocked(useNow).mockReturnValue(new Date(NOW + MIN));
    location({ coords: northOf(HOME, 2) });
    await act(async () => useSettings.getState().set('theme', 'light'));
    await act(async () => useSettings.getState().set('theme', 'dark'));
    expect(screen.getByTestId('maplibre-source-me').props.data.geometry.coordinates).toEqual([
      northOf(HOME, 2).lon,
      northOf(HOME, 2).lat,
    ]);
    expect(sent()).toBe(first);
    stringify.mockRestore();
    useSettings.getState().set('theme', 'system');
  });

  // Review pass 1, N4: a station that leaves the feed closes its sheet for good;
  // it must not reopen by itself when the station comes back.
  test('a sheet whose station leaves the feed closes and stays closed', async () => {
    await open();
    await pressFeature(0);
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
    stations([sensor, far]);
    await act(async () => useSettings.getState().set('theme', 'light'));
    expect(screen.queryByTestId('station-sheet')).toBeNull();
    stations([crri, sensor, far]);
    await act(async () => useSettings.getState().set('theme', 'dark'));
    expect(screen.queryByTestId('station-sheet')).toBeNull();
    useSettings.getState().set('theme', 'system');
  });

  test('the sheet names the network; "Save as place" selects it and switches to Now', async () => {
    await open();
    await pressFeature(1);
    expect(screen.getByText('Airnet · community sensor')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save as place' }));
    const { places, selectedKey } = usePlaces.getState();
    expect(places).toEqual([expect.objectContaining({ kind: 'station', stationId: sensor.id })]);
    expect(selectedKey).toBe(places[0]!.key);
    expect(mockNavigate).toHaveBeenCalledWith('/');
    expect(screen.queryByTestId('station-sheet')).toBeNull();
  });

  test('#64: the dot is the current fix, and the camera starts there at zoom 10', async () => {
    await open();
    expect(screen.getByTestId('maplibre-source-me').props.data.geometry.coordinates).toEqual([
      HOME.lon,
      HOME.lat,
    ]);
    expect(screen.getByTestId('maplibre-camera').props.initialViewState).toMatchObject({
      center: [HOME.lon, HOME.lat],
      zoom: 10,
    });
  });

  test('without a fix: no dot, and the camera starts at the selected place, else India (D9)', async () => {
    location({ status: 'denied', coords: null });
    const place = usePlaces
      .getState()
      .addAndSelect({ kind: 'point', name: 'Office', lat: 19.07, lon: 72.88, alerts: false });
    await open();
    expect(screen.queryByTestId('maplibre-source-me')).toBeNull();
    expect(screen.getByTestId('maplibre-camera').props.initialViewState).toMatchObject({
      center: [place.lon, place.lat],
      zoom: 10,
    });
    usePlaces.setState({ places: [], selectedKey: null });
    await open();
    expect(screen.getByTestId('maplibre-camera').props.initialViewState).toMatchObject({
      center: [79.0, 22.6],
      zoom: 3.8,
    });
  });

  test('before data: "Loading monitors…"; with no data and an error: Try again (D22)', async () => {
    stations(null, 'pending');
    await open();
    expect(screen.getByText('Loading monitors…')).toBeTruthy();
    stations(null, 'error');
    await open();
    expect(screen.getByText('Could not load air quality data.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });

  test('a failed refresh over cached data says so with the time it was loaded (Task 14 D8)', async () => {
    stations([crri], 'error', Date.parse('2026-10-26T01:44:00Z'));
    await open();
    expect(screen.getByText('Could not refresh. Showing data loaded at 7:14 am.')).toBeTruthy();
    expect(screen.queryByText(/offline|live/i)).toBeNull();
  });
});
