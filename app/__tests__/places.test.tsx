import '../src/i18n';

import { computeAqi, type Station } from '@airtruth/aqi';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { useLocation } from '../src/hooks/useLocation';
import { useStationsSnapshot } from '../src/hooks/useNearest';
import { useNow } from '../src/hooks/useNow';
import type { LocationSnapshot } from '../src/store/location';
import { usePlaces, type NewPlace, type Place } from '../src/store/places';
import { BAND_COLORS } from '../src/theme/tokens';
import { HOME, northOf, NOW, seen, snap, station } from '../test/stations';
import { useSettings } from '../src/store/settings';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// Task 15, D3, D10–D13, D16: the Places tab over real readings; the stations, the
// location, the clock and the router are mocked, and the drag list is a stand-in
// whose last props the tests read, since a drag is a native gesture.
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStationsSnapshot: jest.fn(),
  useStaleAlternative: () => null,
}));
jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/hooks/useNow', () => ({ useNow: jest.fn() }));
jest.mock('../src/api/queries', () => ({
  ...jest.requireActual('../src/api/queries'),
  useAllStations: () => ({ refetch: jest.fn() }),
  useLast24h: () => ({ data: undefined }),
}));
const mockNavigate = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  return {
    ...actual,
    useRouter: () => ({ ...actual.useRouter(), navigate: mockNavigate, push: mockPush }),
  };
});
interface GridProps {
  data: Place[];
  keyExtractor(p: Place): string;
  renderItem(info: { item: Place; index: number }): ReactNode;
  onDragEnd(params: { data: Place[] }): void;
}
const mockGrid: { props: GridProps | null } = { props: null };
jest.mock('react-native-sortables', () => {
  const { View } = jest.requireActual('react-native');
  function Grid(props: GridProps) {
    mockGrid.props = props;
    return (
      <View testID="sortable">
        {props.data.map((item, index) => (
          <View key={props.keyExtractor(item)}>{props.renderItem({ item, index })}</View>
        ))}
      </View>
    );
  }
  return { __esModule: true, default: { Grid } };
});

type Query = ReturnType<typeof useStationsSnapshot>['query'];
const refetch = jest.fn();

// AQI from PM2.5 278.7 (Severe), 14 minutes old, 1.8 km north of HOME.
const crri = station({
  name: 'CRRI Mathura Road',
  ...northOf(HOME, 1.8),
  pm25: 278.7,
  last_seen: seen(14),
});
const severe = computeAqi({ pm25: 278.7 })!;
const vihar = station({ name: 'Vasant Vihar', ...northOf(HOME, 9), pm25: 100 });
const poor = computeAqi({ pm25: 100 })!;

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
    request: jest.fn(),
    refresh: jest.fn(),
  });
}

const home: NewPlace = { kind: 'point', name: 'Home', lat: HOME.lat, lon: HOME.lon, alerts: true };
const school: NewPlace = {
  kind: 'station',
  name: 'Vasant Vihar',
  provider: 'cpcb',
  stationId: vihar.id,
  lat: vihar.lat!,
  lon: vihar.lon!,
  alerts: false,
};
const office: NewPlace = { kind: 'point', name: 'Office', lat: 30, lon: 70, alerts: false };

beforeEach(() => {
  usePlaces.setState({ places: [], selectedKey: null });
  stations([crri, vihar]);
  location();
  jest.mocked(useNow).mockReturnValue(new Date(NOW));
  mockNavigate.mockClear();
  mockPush.mockClear();
  mockGrid.props = null;
});

const open = () => renderRouter('./app', { initialUrl: '/places' });
const add = (...ps: NewPlace[]) => ps.map((p) => usePlaces.getState().add(p));
const names = () => usePlaces.getState().places.map((p) => p.name);
const rowNamed = (name: RegExp) => screen.getByRole('button', { name });

test('rows show the band square and glyph, the name, band, distance, age and bell', async () => {
  add(home, school);
  await open();
  const homeRow = rowNamed(/^Home, AQI/);
  expect(within(homeRow).getByText('Home · CRRI Mathura Road')).toBeTruthy();
  expect(within(homeRow).getByText('Severe · 1.8 km · 14 min ago')).toBeTruthy();
  expect(within(homeRow).getByText(String(severe.aqi))).toBeTruthy();
  expect(within(homeRow).getByText('X')).toBeTruthy();
  expect(
    StyleSheet.flatten(within(homeRow).getByTestId('place-square').props.style).backgroundColor,
  ).toBe(BAND_COLORS.severe);
  expect(within(homeRow).getByTestId('bell-on')).toBeTruthy();
  expect(homeRow.props.accessibilityLabel).toBe(
    `Home, AQI ${severe.aqi}, Severe, 14 minutes ago, alerts on`,
  );
  const schoolRow = rowNamed(/^Vasant Vihar, AQI/);
  expect(within(schoolRow).getByText('Vasant Vihar')).toBeTruthy();
  expect(within(schoolRow).getByText(/^Poor · /)).toBeTruthy();
  expect(within(schoolRow).getByText(String(poor.aqi))).toBeTruthy();
  expect(within(schoolRow).getByTestId('bell-off')).toBeTruthy();
});

test('the current location is pinned on top when granted, and opens Now on itself', async () => {
  add(home);
  usePlaces.getState().select(usePlaces.getState().places[0]!.key);
  await open();
  const pinned = rowNamed(/^Current location, AQI/);
  expect(within(pinned).getByText('Current location · CRRI Mathura Road')).toBeTruthy();
  expect(within(pinned).queryByTestId(/^bell/)).toBeNull();
  expect(screen.queryByRole('button', { name: /^Delete Current/ })).toBeNull();
  await fireEvent.press(pinned);
  expect(usePlaces.getState().selectedKey).toBeNull();
  expect(mockNavigate).toHaveBeenCalledWith('/');
});

test('the pinned row waits for a fix, and is absent when the location is denied', async () => {
  location({ coords: null, locating: true });
  await open();
  expect(screen.getByText('Finding your location…')).toBeTruthy();
  location({ status: 'denied', coords: null });
  await open();
  expect(screen.queryByText(/^Current location/)).toBeNull();
  expect(screen.queryByText('Finding your location…')).toBeNull();
});

test('tapping a row selects it and switches to Now; that row is then selected', async () => {
  const [, saved] = add(home, school);
  await open();
  await fireEvent.press(rowNamed(/^Vasant Vihar, AQI/));
  expect(usePlaces.getState().selectedKey).toBe(saved!.key);
  expect(mockNavigate).toHaveBeenCalledWith('/');
  expect(rowNamed(/^Vasant Vihar, AQI/).props.accessibilityState).toMatchObject({
    selected: true,
  });
  expect(rowNamed(/^Home, AQI/).props.accessibilityState).toMatchObject({ selected: false });
});

test('the Delete accessibility action removes the place', async () => {
  add(home, school);
  await open();
  await fireEvent(rowNamed(/^Home, AQI/), 'accessibilityAction', {
    nativeEvent: { actionName: 'delete' },
  });
  expect(names()).toEqual(['Vasant Vihar']);
});

test('the swipe action is a Delete button per saved row', async () => {
  add(home, school);
  await open();
  // Hidden from assistive tech, which has the row's Delete action (review M4).
  const hidden = { includeHiddenElements: true };
  expect(screen.getByRole('button', { name: 'Delete Home', ...hidden })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Delete Vasant Vihar', ...hidden })).toBeTruthy();
});

test('Move up and Move down reorder, and the ends offer only one of them', async () => {
  add(home, school, office);
  await open();
  const actionsOf = (name: RegExp) =>
    rowNamed(name).props.accessibilityActions.map((a: { name: string }) => a.name);
  expect(actionsOf(/^Home, AQI/)).toEqual(['moveDown', 'delete']);
  expect(actionsOf(/^Office, /)).toEqual(['moveUp', 'delete']);
  await fireEvent(rowNamed(/^Office, /), 'accessibilityAction', {
    nativeEvent: { actionName: 'moveUp' },
  });
  expect(names()).toEqual(['Home', 'Office', 'Vasant Vihar']);
  await fireEvent(rowNamed(/^Home, AQI/), 'accessibilityAction', {
    nativeEvent: { actionName: 'moveDown' },
  });
  expect(names()).toEqual(['Office', 'Home', 'Vasant Vihar']);
});

test('a drag end saves the new order', async () => {
  const saved = add(home, school, office);
  await open();
  expect(mockGrid.props?.data.map((p) => p.name)).toEqual(['Home', 'Vasant Vihar', 'Office']);
  mockGrid.props!.onDragEnd({ data: [saved[2]!, saved[0]!, saved[1]!] });
  expect(names()).toEqual(['Office', 'Home', 'Vasant Vihar']);
});

test('"+ Add a place" opens Search', async () => {
  await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Add a place' }));
  expect(mockPush).toHaveBeenCalledWith('/search');
});

test('with no places it says so, and still offers Add a place', async () => {
  await open();
  expect(
    screen.getByText('No saved places yet. Add a city or a monitor to check it at a glance.'),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Add a place' })).toBeTruthy();
});

test('before data the rows say Loading; a failed first load offers Try again', async () => {
  add(home);
  stations(null, 'pending');
  await open();
  expect(within(rowNamed(/^Home, loading/)).getByText('Loading…')).toBeTruthy();
  stations(null, 'error');
  await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledTimes(1);
});

// Review M1: with a fix but no stations yet, the pinned row is loading, not locating.
test('the pinned row with a fix but no data yet says Loading', async () => {
  stations(null, 'pending');
  await open();
  const pinned = screen.getByRole('button', { name: 'Current location, loading' });
  expect(within(pinned).getByText('Loading…')).toBeTruthy();
  expect(screen.queryByText('Finding your location…')).toBeNull();
});

// Task 18, D16: Settings is reached from a gear next to the Places title.
test('the gear opens Settings', async () => {
  await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
  expect(mockPush).toHaveBeenCalledWith('/settings');
});
