import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { WORKER_URL } from '../api/config';
import {
  notificationsPlatform,
  showForegroundBanners,
  type NotificationsPlatform,
} from '../platform/notifications';
import { useAlerts } from '../store/alerts';
import { usePlaces, type Place } from '../store/places';
import { useSettings, type Settings } from '../store/settings';
import { syncAlerts } from './sync';

export interface AlertSyncDeps {
  /** False on a build with no worker (local Metro, Jest): nothing to sync with. */
  enabled: boolean;
  settings: typeof useSettings;
  places: typeof usePlaces;
  alerts: typeof useAlerts;
  sync: () => Promise<unknown>;
  showBanners: () => void;
  navigateToNow: () => void;
  debounceMs: number;
  notifications: Pick<NotificationsPlatform, 'onTap' | 'onTokenChange'>;
  appState: {
    addEventListener(type: 'change', cb: (state: string) => void): { remove(): void };
  };
}

const defaults: AlertSyncDeps = {
  enabled: WORKER_URL !== null,
  settings: useSettings,
  places: usePlaces,
  alerts: useAlerts,
  sync: () => syncAlerts(),
  showBanners: showForegroundBanners,
  navigateToNow: () => router.navigate('/'),
  debounceMs: 2000,
  notifications: notificationsPlatform,
  appState: AppState,
};

/**
 * The fields a registration is built from, as one string. A selection, a
 * reorder of the same places or a theme change leaves it the same, so they do
 * not sync (plan R9).
 */
function registrationKey(
  s: Pick<Settings, 'digestEnabled' | 'digestTime' | 'thresholdBand'>,
  places: readonly Place[],
): string {
  return JSON.stringify([
    s.digestEnabled,
    s.digestTime,
    s.thresholdBand,
    places.map((p) => [p.key, p.kind, p.name, p.alerts, p.lat, p.lon]),
  ]);
}

/**
 * Keeps the alert registration in step (Task 19): a sync on launch, on
 * foreground, 2 s after the last change to what a registration holds, and when
 * the device token rotates. A tapped push opens Now for its place (D16).
 * Called once, by the root layout.
 */
export function useAlertSync(overrides: Partial<AlertSyncDeps> = {}): void {
  // Read once: the subscriptions live as long as the app.
  const [deps] = useState(() => ({ ...defaults, ...overrides }));
  useEffect(() => {
    if (!deps.enabled) return;
    const { settings, places, alerts } = deps;
    deps.showBanners();
    void deps.sync();

    let timer: ReturnType<typeof setTimeout> | undefined;
    let key = registrationKey(settings.getState(), places.getState().places);
    const onChange = () => {
      const next = registrationKey(settings.getState(), places.getState().places);
      if (next === key) return;
      key = next;
      clearTimeout(timer);
      timer = setTimeout(() => void deps.sync(), deps.debounceMs);
    };
    const stops = [
      settings.subscribe(onChange),
      places.subscribe(onChange),
      deps.notifications.onTokenChange(() => {
        alerts.getState().patch({ pushToken: null });
        void deps.sync();
      }),
      deps.notifications.onTap((data) => {
        const placeKey = data.placeKey;
        if (
          typeof placeKey === 'string' &&
          places.getState().places.some((p) => p.key === placeKey)
        ) {
          places.getState().select(placeKey);
        }
        deps.navigateToNow();
      }),
    ];
    const foreground = deps.appState.addEventListener('change', (state) => {
      if (state === 'active') void deps.sync();
    });
    return () => {
      clearTimeout(timer);
      for (const stop of stops) stop();
      foreground.remove();
    };
  }, [deps]);
}
