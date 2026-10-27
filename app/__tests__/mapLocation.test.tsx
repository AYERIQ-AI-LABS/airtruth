import '../src/i18n';

import { screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { renderRouter } from 'expo-router/testing-library';

import { useStationsSnapshot } from '../src/hooks/useNearest';
import { LocationManager } from '../test/maplibreMock';
import { HOME, NOW, snap, station } from '../test/stations';
import { useSettings } from '../src/store/settings';

// The tabs show only after the first run (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// #64 through the whole tab (review pass 1, M4): the real location store and
// useLocation over a fake expo-location, so any watch or subscription the Map tab or
// its engine started would show here. Only the stations are mocked.
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  hasServicesEnabledAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
  watchHeadingAsync: jest.fn(),
  startLocationUpdatesAsync: jest.fn(),
  startGeofencingAsync: jest.fn(),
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
}));

const loc = jest.mocked(Location);
const granted = { granted: true, canAskAgain: true } as Location.LocationPermissionResponse;

beforeEach(() => {
  loc.getForegroundPermissionsAsync.mockResolvedValue(granted);
  loc.hasServicesEnabledAsync.mockResolvedValue(true);
  loc.getLastKnownPositionAsync.mockResolvedValue(null);
  loc.getCurrentPositionAsync.mockResolvedValue({
    coords: { latitude: HOME.lat, longitude: HOME.lon },
    timestamp: Date.now(),
  } as Location.LocationObject);
  type Query = ReturnType<typeof useStationsSnapshot>['query'];
  jest.mocked(useStationsSnapshot).mockReturnValue({
    snapshot: snap([station()], NOW),
    query: { status: 'success', refetch: jest.fn() } as unknown as Query,
  });
});

test('#64: the Map tab draws the dot from one fix and starts no location feed', async () => {
  await renderRouter('./app', { initialUrl: '/map' });
  await waitFor(() =>
    expect(screen.getByTestId('maplibre-source-me').props.data.geometry.coordinates).toEqual([
      HOME.lon,
      HOME.lat,
    ]),
  );
  // One Balanced fix, as Now takes (Task 13), and nothing that keeps running.
  expect(loc.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
  expect(loc.getCurrentPositionAsync).toHaveBeenCalledWith(
    expect.objectContaining({ accuracy: Location.Accuracy.Balanced }),
  );
  expect(loc.watchPositionAsync).not.toHaveBeenCalled();
  expect(loc.watchHeadingAsync).not.toHaveBeenCalled();
  expect(loc.startLocationUpdatesAsync).not.toHaveBeenCalled();
  expect(loc.startGeofencingAsync).not.toHaveBeenCalled();
  expect(LocationManager.start).not.toHaveBeenCalled();
  expect(LocationManager.addListener).not.toHaveBeenCalled();
  expect(screen.queryByTestId('maplibre-user-location')).toBeNull();
  expect(screen.queryByTestId('maplibre-native-user-location')).toBeNull();
});
