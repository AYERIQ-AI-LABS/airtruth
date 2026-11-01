import * as Notifications from 'expo-notifications';

import type * as platform from '../src/platform/notifications';
import { notificationsPlatform, showForegroundBanners } from '../src/platform/notifications';

// Task 19 (plan R1, D16, R8). expo-notifications is mocked; the wrapper is the
// only importer, so these are the app's whole contact with it.
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  unregisterForNotificationsAsync: jest.fn(async () => undefined),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  clearLastNotificationResponseAsync: jest.fn(async () => undefined),
  setNotificationHandler: jest.fn(),
}));

const mocked = Notifications as jest.Mocked<typeof Notifications>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const response = (identifier: string, data: Record<string, unknown>) =>
  ({
    actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
    notification: { request: { identifier, content: { data } } },
  }) as unknown as Notifications.NotificationResponse;

beforeEach(() => jest.clearAllMocks());

test('getExpoPushToken returns the token with the EAS project id', async () => {
  mocked.getExpoPushTokenAsync.mockResolvedValue({ type: 'expo', data: 'ExponentPushToken[abc]' });
  await expect(notificationsPlatform.getExpoPushToken()).resolves.toEqual({
    token: 'ExponentPushToken[abc]',
  });
  expect(mocked.getExpoPushTokenAsync).toHaveBeenCalledWith({
    projectId: '06c045fd-6e76-4eb6-8d18-c483cb828955',
  });
});

test('a network failure is a network error, not unavailable (R1)', async () => {
  mocked.getExpoPushTokenAsync.mockRejectedValue(
    Object.assign(new Error('offline'), { code: 'ERR_NOTIFICATIONS_NETWORK_ERROR' }),
  );
  await expect(notificationsPlatform.getExpoPushToken()).resolves.toEqual({ error: 'network' });
});

test('any other failure is unavailable (no FCM, iOS without APNs)', async () => {
  mocked.getExpoPushTokenAsync.mockRejectedValue(
    new Error('Default FirebaseApp is not initialized'),
  );
  await expect(notificationsPlatform.getExpoPushToken()).resolves.toEqual({ error: 'unavailable' });
});

test('deleteToken swallows errors', async () => {
  mocked.unregisterForNotificationsAsync.mockRejectedValue(new Error('offline'));
  await expect(notificationsPlatform.deleteToken()).resolves.toBeUndefined();
});

test('onTokenChange calls back on a device token change and unsubscribes', () => {
  const remove = jest.fn();
  mocked.addPushTokenListener.mockReturnValue({ remove });
  const cb = jest.fn();
  const off = notificationsPlatform.onTokenChange(cb);
  const listener = mocked.addPushTokenListener.mock.calls[0]?.[0];
  listener?.({ type: 'android', data: 'fcm-token' });
  expect(cb).toHaveBeenCalledTimes(1);
  off();
  expect(remove).toHaveBeenCalled();
});

test('onTap delivers a cold-start response once and clears it', async () => {
  mocked.getLastNotificationResponseAsync.mockResolvedValue(response('n1', { placeKey: 'home' }));
  const cb = jest.fn();
  notificationsPlatform.onTap(cb);
  await flush();
  expect(cb).toHaveBeenCalledWith({ placeKey: 'home' });
  expect(mocked.clearLastNotificationResponseAsync).toHaveBeenCalled();
  // The same launch response replayed to the listener is not handled twice (R8).
  const listener = mocked.addNotificationResponseReceivedListener.mock.calls[0]?.[0];
  listener?.(response('n1', { placeKey: 'home' }));
  expect(cb).toHaveBeenCalledTimes(1);
});

test('onTap delivers a later response', async () => {
  const cb = jest.fn();
  notificationsPlatform.onTap(cb);
  await flush();
  const listener = mocked.addNotificationResponseReceivedListener.mock.calls[0]?.[0];
  listener?.(response('n2', { placeKey: 'office' }));
  expect(cb).toHaveBeenCalledWith({ placeKey: 'office' });
});

test('the foreground handler shows a banner and a list entry, without sound or badge', async () => {
  showForegroundBanners();
  const handler = mocked.setNotificationHandler.mock.calls[0]?.[0];
  await expect(handler?.handleNotification({} as Notifications.Notification)).resolves.toEqual({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  });
});

test('the foreground handler is installed once, however often the layout mounts', () => {
  jest.isolateModules(() => {
    const fresh = jest.requireActual<typeof platform>('../src/platform/notifications');
    fresh.showForegroundBanners();
    fresh.showForegroundBanners();
  });
  expect(mocked.setNotificationHandler).toHaveBeenCalledTimes(1);
});
