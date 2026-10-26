import * as Location from 'expo-location';

import { locationPlatform } from '../src/platform/location';

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  hasServicesEnabledAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

const mocked = jest.mocked(Location);
const position = (latitude: number, longitude: number, timestamp: number) =>
  ({ coords: { latitude, longitude }, timestamp }) as Location.LocationObject;
const permission = (granted: boolean, canAskAgain: boolean) =>
  ({ granted, canAskAgain, status: granted ? 'granted' : 'denied', expires: 'never' }) as never;

afterEach(() => jest.clearAllMocks());

test.each([false, true])(
  'currentFix asks for Balanced accuracy, settings dialog %s, and maps the fix',
  async (allow) => {
    mocked.getCurrentPositionAsync.mockResolvedValue(position(28.6, 77.2, 123));
    await expect(locationPlatform.currentFix({ allowSettingsDialog: allow })).resolves.toEqual({
      lat: 28.6,
      lon: 77.2,
      at: 123,
    });
    expect(mocked.getCurrentPositionAsync).toHaveBeenCalledWith({
      accuracy: 3,
      mayShowUserSettingsDialog: allow,
    });
  },
);

test('lastKnownFix passes maxAge and maps null to null', async () => {
  mocked.getLastKnownPositionAsync.mockResolvedValueOnce(position(12.97, 77.59, 456));
  await expect(locationPlatform.lastKnownFix(600_000)).resolves.toEqual({
    lat: 12.97,
    lon: 77.59,
    at: 456,
  });
  expect(mocked.getLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: 600_000 });
  mocked.getLastKnownPositionAsync.mockResolvedValueOnce(null);
  await expect(locationPlatform.lastKnownFix(600_000)).resolves.toBeNull();
});

test('getPermission reads without prompting and maps granted and canAskAgain', async () => {
  mocked.getForegroundPermissionsAsync.mockResolvedValue(permission(true, true));
  await expect(locationPlatform.getPermission()).resolves.toEqual({
    granted: true,
    canAskAgain: true,
  });
  expect(mocked.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
});

test('requestPermission maps a permanent denial to canAskAgain false', async () => {
  mocked.requestForegroundPermissionsAsync.mockResolvedValue(permission(false, false));
  await expect(locationPlatform.requestPermission()).resolves.toEqual({
    granted: false,
    canAskAgain: false,
  });
});

test('servicesEnabled forwards hasServicesEnabledAsync', async () => {
  mocked.hasServicesEnabledAsync.mockResolvedValue(false);
  await expect(locationPlatform.servicesEnabled()).resolves.toBe(false);
});
