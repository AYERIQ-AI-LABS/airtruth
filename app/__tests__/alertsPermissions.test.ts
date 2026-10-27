import * as Notifications from 'expo-notifications';

import { ALERTS_CHANNEL, requestNotificationPermission } from '../src/alerts/permissions';

// Task 18, D7. On Android 13+ the system prompt appears only once a channel
// exists, so the channel comes first (P6).
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
}));

const mocked = Notifications as jest.Mocked<typeof Notifications>;
const status = (granted: boolean, canAskAgain = true) =>
  ({ granted, canAskAgain, status: granted ? 'granted' : 'denied', expires: 'never' }) as Awaited<
    ReturnType<typeof Notifications.getPermissionsAsync>
  >;

beforeEach(() => jest.clearAllMocks());

test('the alerts channel is created before any permission call', async () => {
  const order: string[] = [];
  mocked.setNotificationChannelAsync.mockImplementation(async () => {
    order.push('channel');
    return null;
  });
  mocked.getPermissionsAsync.mockImplementation(async () => {
    order.push('get');
    return status(false);
  });
  mocked.requestPermissionsAsync.mockImplementation(async () => {
    order.push('request');
    return status(true);
  });
  await requestNotificationPermission();
  expect(order).toEqual(['channel', 'get', 'request']);
  expect(mocked.setNotificationChannelAsync).toHaveBeenCalledWith(
    ALERTS_CHANNEL,
    expect.objectContaining({ name: expect.any(String) }),
  );
  expect(ALERTS_CHANNEL).toBe('alerts');
});

test('already granted resolves true without prompting', async () => {
  mocked.getPermissionsAsync.mockResolvedValue(status(true));
  await expect(requestNotificationPermission()).resolves.toBe(true);
  expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('asked and granted resolves true', async () => {
  mocked.getPermissionsAsync.mockResolvedValue(status(false));
  mocked.requestPermissionsAsync.mockResolvedValue(status(true));
  await expect(requestNotificationPermission()).resolves.toBe(true);
});

test('asked and declined resolves false', async () => {
  mocked.getPermissionsAsync.mockResolvedValue(status(false));
  mocked.requestPermissionsAsync.mockResolvedValue(status(false));
  await expect(requestNotificationPermission()).resolves.toBe(false);
});

test('a permanent denial resolves false without prompting', async () => {
  mocked.getPermissionsAsync.mockResolvedValue(status(false, false));
  await expect(requestNotificationPermission()).resolves.toBe(false);
  expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('a native failure resolves false rather than throwing into a tap handler', async () => {
  mocked.getPermissionsAsync.mockRejectedValue(new Error('no native module'));
  await expect(requestNotificationPermission()).resolves.toBe(false);
});
