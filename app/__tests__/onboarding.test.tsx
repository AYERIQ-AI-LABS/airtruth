import '../src/i18n';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter, type RenderRouterResult } from 'expo-router/testing-library';

import { requestNotificationPermission } from '../src/alerts/permissions';
import { BUNDLED_PROVIDERS } from '../src/api/providers';
import { useProviders } from '../src/api/queries';
import { useLocation } from '../src/hooks/useLocation';
import { useStationsSnapshot } from '../src/hooks/useNearest';
import { useLocationStore, type LocationSnapshot } from '../src/store/location';
import { usePlaces, type NewPlace } from '../src/store/places';
import { useSettings } from '../src/store/settings';
import { HOME, snap } from '../test/stations';

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// Task 18, Task 4: the four first-run steps through the real router and stores.
// Location, the notification permission and the station feed are mocked.
jest.mock('../src/hooks/useLocation', () => ({ useLocation: jest.fn() }));
jest.mock('../src/alerts/permissions', () => ({
  ALERTS_CHANNEL: 'alerts',
  requestNotificationPermission: jest.fn(),
}));
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStationsSnapshot: jest.fn(),
  useStaleAlternative: () => null,
}));
jest.mock('../src/api/queries', () => ({
  ...jest.requireActual('../src/api/queries'),
  useAllStations: () => ({ refetch: jest.fn() }),
  useLast24h: () => ({ data: undefined }),
  useProviders: jest.fn(),
}));

type Query = ReturnType<typeof useStationsSnapshot>['query'];
const request = jest.fn<Promise<LocationSnapshot>, []>();
const snapshot = (over: Partial<LocationSnapshot> = {}): LocationSnapshot => ({
  status: 'idle',
  coords: null,
  canAskAgain: true,
  locating: false,
  servicesEnabled: true,
  ...over,
});
function location(over: Partial<LocationSnapshot> = {}) {
  jest.mocked(useLocation).mockReturnValue({ ...snapshot(over), request, refresh: jest.fn() });
}
const granted = snapshot({ status: 'granted', coords: HOME });

const DELHI: NewPlace = {
  kind: 'city',
  name: 'Delhi',
  city: 'Delhi',
  lat: 28.61,
  lon: 77.21,
  alerts: false,
};

beforeEach(() => {
  useSettings.setState({ onboarded: false, digestEnabled: false, digestTime: '07:30' });
  useSettings.setState({ group: 'general' });
  usePlaces.setState({ places: [], selectedKey: null });
  useLocationStore.setState({ status: 'idle', coords: null });
  location();
  request.mockReset();
  jest.mocked(requestNotificationPermission).mockReset();
  jest.mocked(useStationsSnapshot).mockReturnValue({
    snapshot: snap([]),
    query: { status: 'success', refetch: jest.fn() } as unknown as Query,
  });
  jest.mocked(useProviders).mockReturnValue({
    providers: [...BUNDLED_PROVIDERS],
    query: {} as ReturnType<typeof useProviders>['query'],
  });
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
});
afterEach(() => jest.restoreAllMocks());

let routerScreen: RenderRouterResult;
const open = async (url = '/onboarding/welcome') => {
  routerScreen = await renderRouter('./app', { initialUrl: url });
};
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const path = () => routerScreen.getPathname();
const tabButtons = () => screen.queryAllByRole('button', { name: /, tab, \d of 5$/ });

describe('Welcome', () => {
  test('shows the headline, the body and the OAQ line, and Continue goes to Location', async () => {
    await open();
    expect(screen.getByRole('header', { name: 'Know the air before you step out.' })).toBeTruthy();
    expect(screen.getByText(/Real readings from monitors near you/)).toBeTruthy();
    expect(screen.getByText(/Data by OAQ, India's Open Air Quality Platform/)).toBeTruthy();
    expect(screen.getByLabelText('Step 1 of 4')).toBeTruthy();
    // Spec §7.7: skippable only after the first screen (D9).
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
    await press('Continue');
    expect(path()).toBe('/onboarding/location');
  });
});

describe('Location', () => {
  test('shows the privacy sentence and the tip', async () => {
    await open('/onboarding/location');
    expect(screen.getByRole('header', { name: 'Where are you?' })).toBeTruthy();
    expect(screen.getByText(/only on this phone, to find the nearest monitor/)).toBeTruthy();
    expect(screen.getByText(/not your exact street/)).toBeTruthy();
    expect(screen.getByLabelText('Step 2 of 4')).toBeTruthy();
  });

  test('Allow location asks, then goes on to Alerts', async () => {
    request.mockResolvedValue(granted);
    await open('/onboarding/location');
    await press('Allow location');
    expect(request).toHaveBeenCalledTimes(1);
    expect(path()).toBe('/onboarding/alerts');
  });

  test('a denial still goes on to Alerts', async () => {
    request.mockResolvedValue(snapshot({ status: 'denied', canAskAgain: false }));
    await open('/onboarding/location');
    await press('Allow location');
    expect(path()).toBe('/onboarding/alerts');
  });

  test('Pick a city instead opens Search', async () => {
    await open('/onboarding/location');
    await press('Pick a city instead');
    expect(path()).toBe('/search');
  });

  test('closing Search with nothing picked stays on Location (D3)', async () => {
    await open('/onboarding/location');
    await press('Pick a city instead');
    await act(async () => router.back());
    expect(path()).toBe('/onboarding/location');
  });

  test('a city picked in Search goes on to Alerts with picked=1', async () => {
    await open('/onboarding/location');
    await press('Pick a city instead');
    await act(async () => {
      usePlaces.getState().addAndSelect(DELHI);
      router.back();
    });
    expect(path()).toBe('/onboarding/alerts');
    expect(routerScreen.getSearchParams()).toMatchObject({ picked: '1' });
  });

  test('a grant from Search\'s "Use my current location" goes on without picked', async () => {
    await open('/onboarding/location');
    await press('Pick a city instead');
    // Search's row asks through the shared store (Task 15, D8).
    useLocationStore.setState({ status: 'granted', coords: HOME });
    await act(async () => router.back());
    expect(path()).toBe('/onboarding/alerts');
    expect(routerScreen.getSearchParams().picked).toBeUndefined();
  });

  // Final review I3: Search counts a grant whose first fix is late as granted.
  test('a grant from Search whose fix is late still goes on', async () => {
    await open('/onboarding/location');
    await press('Pick a city instead');
    useLocationStore.setState({ status: 'unavailable', coords: null, servicesEnabled: true });
    await act(async () => router.back());
    expect(path()).toBe('/onboarding/alerts');
  });

  // Final review I1: an upgrading install (P2) already has a selection or a grant.
  describe('an install that already had a selection or a grant', () => {
    test('closing Search with nothing picked stays, with a place already selected', async () => {
      const office = usePlaces.getState().addAndSelect({ ...DELHI, name: 'Office' });
      await open('/onboarding/location');
      await press('Pick a city instead');
      await act(async () => router.back());
      expect(path()).toBe('/onboarding/location');
      expect(usePlaces.getState().selectedKey).toBe(office.key);
    });

    test('closing Search with nothing picked stays, with location already granted', async () => {
      useLocationStore.setState({ status: 'granted', coords: HOME });
      await open('/onboarding/location');
      await press('Pick a city instead');
      await act(async () => router.back());
      expect(path()).toBe('/onboarding/location');
    });

    test('picking another city goes on with picked=1', async () => {
      usePlaces.getState().addAndSelect({ ...DELHI, name: 'Office', city: 'Office' });
      await open('/onboarding/location');
      await press('Pick a city instead');
      await act(async () => {
        usePlaces.getState().addAndSelect(DELHI);
        router.back();
      });
      expect(path()).toBe('/onboarding/alerts');
      expect(routerScreen.getSearchParams()).toMatchObject({ picked: '1' });
    });

    test('a leftover selection never gets alerts turned on (D5)', async () => {
      const office = usePlaces.getState().addAndSelect({ ...DELHI, name: 'Office' });
      jest.mocked(requestNotificationPermission).mockResolvedValue(true);
      await open('/onboarding/location');
      await press('Pick a city instead');
      await act(async () => router.back());
      await press('Allow location');
      await press('Turn on');
      await press('Start');
      expect(usePlaces.getState().places.find((p) => p.key === office.key)?.alerts).toBe(false);
    });
  });

  // Final review M1: a second tap while the prompt is open pushes nothing more.
  test('a double tap on Allow location opens Alerts once', async () => {
    let answer: (s: LocationSnapshot) => void = () => undefined;
    request.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await open('/onboarding/location');
    await press('Allow location');
    await press('Allow location');
    await act(async () => answer(granted));
    expect(request).toHaveBeenCalledTimes(1);
    expect(path()).toBe('/onboarding/alerts');
    await act(async () => router.back());
    expect(path()).toBe('/onboarding/location');
  });
});

describe('Alerts', () => {
  test('shows the digest sentence and the default time', async () => {
    await open('/onboarding/alerts');
    expect(screen.getByRole('header', { name: 'A morning air report' })).toBeTruthy();
    expect(screen.getByText(/a push if any of them turns Very Poor or worse/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send it at, 7:30 am' })).toBeTruthy();
    expect(screen.getByLabelText('Step 3 of 4')).toBeTruthy();
  });

  test('the time picker writes digestTime', async () => {
    await open('/onboarding/alerts');
    await press('Send it at, 7:30 am');
    await fireEvent.press(screen.getByRole('radio', { name: '8 am' }));
    await fireEvent.press(screen.getByRole('radio', { name: ':15' }));
    await press('Done');
    expect(useSettings.getState().digestTime).toBe('08:15');
    expect(screen.getByRole('button', { name: 'Send it at, 8:15 am' })).toBeTruthy();
  });

  test('Turn on with permission granted turns the digest on and goes to Group', async () => {
    jest.mocked(requestNotificationPermission).mockResolvedValue(true);
    await open('/onboarding/alerts');
    await press('Turn on');
    expect(useSettings.getState().digestEnabled).toBe(true);
    expect(path()).toBe('/onboarding/group');
  });

  test('Turn on with permission denied leaves the digest off and still goes to Group', async () => {
    jest.mocked(requestNotificationPermission).mockResolvedValue(false);
    await open('/onboarding/alerts');
    await press('Turn on');
    expect(useSettings.getState().digestEnabled).toBe(false);
    expect(path()).toBe('/onboarding/group');
  });

  // Final review M1.
  test('a double tap on Turn on asks once and opens Group once', async () => {
    let answer: (granted: boolean) => void = () => undefined;
    jest
      .mocked(requestNotificationPermission)
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await open('/onboarding/alerts');
    await press('Turn on');
    await press('Turn on');
    await act(async () => answer(true));
    expect(requestNotificationPermission).toHaveBeenCalledTimes(1);
    expect(path()).toBe('/onboarding/group');
    await act(async () => router.back());
    expect(path()).toBe('/onboarding/alerts');
  });

  test('Skip while the prompt is open finishes, and the answer navigates nowhere', async () => {
    let answer: (granted: boolean) => void = () => undefined;
    jest
      .mocked(requestNotificationPermission)
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await open('/onboarding/alerts');
    await press('Turn on');
    await press('Skip');
    await act(async () => answer(true));
    expect(useSettings.getState().onboarded).toBe(true);
    expect(path()).toBe('/');
    expect(tabButtons()).toHaveLength(5);
  });

  test('Not now asks for nothing and leaves the digest off', async () => {
    useSettings.setState({ digestEnabled: true });
    await open('/onboarding/alerts');
    await press('Not now');
    expect(requestNotificationPermission).not.toHaveBeenCalled();
    expect(useSettings.getState().digestEnabled).toBe(false);
    expect(path()).toBe('/onboarding/group');
  });

  test('the picked param is passed on to Group', async () => {
    await open('/onboarding/alerts?picked=1');
    await press('Not now');
    expect(routerScreen.getSearchParams()).toMatchObject({ picked: '1' });
  });
});

describe('Group', () => {
  test('General is selected, a tap writes the default group', async () => {
    await open('/onboarding/group');
    expect(screen.getByRole('header', { name: 'Who is this advice for?' })).toBeTruthy();
    expect(screen.getByLabelText('Step 4 of 4')).toBeTruthy();
    const radio = (name: string) => screen.getByRole('radio', { name });
    expect(radio('General').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getAllByRole('radio')).toHaveLength(6);
    await fireEvent.press(radio('Asthma / COPD'));
    expect(useSettings.getState().group).toBe('asthma_copd');
    expect(radio('Asthma / COPD').props.accessibilityState).toMatchObject({ selected: true });
  });

  test('Start finishes the first run and shows the tabs', async () => {
    await open('/onboarding/group');
    await press('Start');
    expect(useSettings.getState().onboarded).toBe(true);
    expect(tabButtons()).toHaveLength(5);
  });
});

describe('the whole flow', () => {
  test('location allowed and the digest on: Home is saved with alerts', async () => {
    request.mockImplementation(async () => {
      location({ status: 'granted', coords: HOME });
      return granted;
    });
    jest.mocked(requestNotificationPermission).mockResolvedValue(true);
    await open();
    await press('Continue');
    await press('Allow location');
    await press('Turn on');
    await press('Start');
    const { places, selectedKey } = usePlaces.getState();
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ kind: 'point', name: 'Home', ...HOME, alerts: true });
    expect(selectedKey).toBeNull();
    expect(tabButtons()).toHaveLength(5);
  });

  test('a city picked in Search: no Home, and the city gets the alerts', async () => {
    jest.mocked(requestNotificationPermission).mockResolvedValue(true);
    await open();
    await press('Continue');
    await press('Pick a city instead');
    await act(async () => {
      usePlaces.getState().addAndSelect(DELHI);
      router.back();
    });
    await press('Turn on');
    await press('Start');
    const { places } = usePlaces.getState();
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ kind: 'city', name: 'Delhi', alerts: true });
  });

  test.each(['/onboarding/location', '/onboarding/alerts', '/onboarding/group'])(
    'Skip on %s finishes without asking for anything',
    async (url) => {
      await open(url);
      await press('Skip');
      expect(request).not.toHaveBeenCalled();
      expect(requestNotificationPermission).not.toHaveBeenCalled();
      expect(useSettings.getState().onboarded).toBe(true);
      expect(usePlaces.getState().places).toEqual([]);
      expect(tabButtons()).toHaveLength(5);
    },
  );
});
