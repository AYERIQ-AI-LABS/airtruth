// The one importer of expo-notifications (Global Constraints): the permission,
// the push token and the handlers (Tasks 18 and 19).
import {
  AndroidImportance,
  addNotificationResponseReceivedListener,
  addPushTokenListener,
  clearLastNotificationResponseAsync,
  getExpoPushTokenAsync,
  getLastNotificationResponseAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  unregisterForNotificationsAsync,
  type NotificationResponse,
} from 'expo-notifications';

import { extra } from './constants';
import type { Permission } from './location';

/**
 * An Expo push token, or why there is none. `network` is worth retrying;
 * `unavailable` is a build or platform without push (no FCM, iOS without APNs
 * in 1.0), which retrying will not fix (Task 19, R1).
 */
export type PushToken = { token: string } | { error: 'network' | 'unavailable' };

export interface NotificationsPlatform {
  /** Creates or updates an Android channel; does nothing on iOS. */
  ensureChannel(id: string, name: string): Promise<void>;
  /** The notification permission, read without prompting. */
  getPermission(): Promise<Permission>;
  /** Shows the permission prompt when the OS still allows it. */
  requestPermission(): Promise<Permission>;
  /** Asks Expo for this phone's push token; a network call every time. */
  getExpoPushToken(): Promise<PushToken>;
  /** Drops the FCM token, so pushes to the old one are refused (spec §11). Never throws. */
  deleteToken(): Promise<void>;
  /** Calls back when the device token rotates; returns the unsubscribe. */
  onTokenChange(cb: () => void): () => void;
  /** Calls back with a tapped push's data, a cold-start tap included, once each. */
  onTap(cb: (data: Record<string, unknown>) => void): () => void;
}

const projectId = (extra.eas as { projectId?: unknown } | undefined)?.projectId;

export const notificationsPlatform: NotificationsPlatform = {
  ensureChannel: async (id, name) => {
    await setNotificationChannelAsync(id, { name, importance: AndroidImportance.HIGH });
  },
  getPermission: async () => {
    const { granted, canAskAgain } = await getPermissionsAsync();
    return { granted, canAskAgain };
  },
  requestPermission: async () => {
    const { granted, canAskAgain } = await requestPermissionsAsync();
    return { granted, canAskAgain };
  },
  getExpoPushToken: async () => {
    if (typeof projectId !== 'string') return { error: 'unavailable' };
    try {
      return { token: (await getExpoPushTokenAsync({ projectId })).data };
    } catch (e) {
      const network = (e as { code?: unknown }).code === 'ERR_NOTIFICATIONS_NETWORK_ERROR';
      return { error: network ? 'network' : 'unavailable' };
    }
  },
  deleteToken: async () => {
    await unregisterForNotificationsAsync().catch(() => undefined);
  },
  onTokenChange: (cb) => {
    const sub = addPushTokenListener(() => cb());
    return () => sub.remove();
  },
  onTap: (cb) => {
    // A cold-start tap can also reach the listener, so each push is handled once (R8).
    const seen = new Set<string>();
    const handle = (response: NotificationResponse | null) => {
      if (!response) return;
      const { identifier, content } = response.notification.request;
      if (seen.has(identifier)) return;
      seen.add(identifier);
      cb((content.data as Record<string, unknown> | null) ?? {});
    };
    const sub = addNotificationResponseReceivedListener(handle);
    void getLastNotificationResponseAsync()
      .then((response) => {
        handle(response);
        if (response) return clearLastNotificationResponseAsync();
      })
      .catch(() => undefined);
    return () => sub.remove();
  },
};

let bannersShown = false;

/**
 * A push that arrives while the app is open shows as a banner, silently (D16).
 * Installed once per process, however often the root layout mounts.
 */
export function showForegroundBanners(): void {
  if (bannersShown) return;
  bannersShown = true;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}
