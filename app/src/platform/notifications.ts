// The one importer of expo-notifications (Global Constraints). Task 19 adds the
// push token and the handlers here.
import {
  AndroidImportance,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';

import type { Permission } from './location';

export interface NotificationsPlatform {
  /** Creates or updates an Android channel; does nothing on iOS. */
  ensureChannel(id: string, name: string): Promise<void>;
  /** The notification permission, read without prompting. */
  getPermission(): Promise<Permission>;
  /** Shows the permission prompt when the OS still allows it. */
  requestPermission(): Promise<Permission>;
}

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
};
