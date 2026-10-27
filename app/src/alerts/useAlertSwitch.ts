import { useState } from 'react';

import { requestNotificationPermission } from './permissions';

/**
 * Turning an alert on asks for notification permission first; turning one off
 * never asks (Task 18, D14). `blocked` is true after a refusal, so the screen
 * can say why the switch stayed off and offer the phone's settings.
 */
export function useAlertSwitch() {
  const [blocked, setBlocked] = useState(false);
  const change = async (on: boolean, apply: (on: boolean) => void) => {
    if (!on) {
      apply(false);
      return;
    }
    const granted = await requestNotificationPermission();
    setBlocked(!granted);
    if (granted) apply(true);
  };
  return { blocked, change };
}
