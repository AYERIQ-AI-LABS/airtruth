import i18n from '../i18n';
import { notificationsPlatform } from '../platform/notifications';

/** The Android channel every AirTruth push uses (Task 19 sends on it). */
export const ALERTS_CHANNEL = 'alerts';

/**
 * Asks for notification permission from a user tap (Task 18 D7; Task 19 keeps
 * this signature). Android 13+ shows the system prompt only once a channel
 * exists, so the channel comes first; on iOS that call does nothing. Resolves
 * false, never throws, when the permission is refused or cannot be asked.
 */
export async function requestNotificationPermission(
  platform = notificationsPlatform,
): Promise<boolean> {
  try {
    await platform.ensureChannel(ALERTS_CHANNEL, i18n.t('settings.channelName'));
    const current = await platform.getPermission();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;
    return (await platform.requestPermission()).granted;
  } catch {
    return false;
  }
}
