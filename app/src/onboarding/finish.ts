import type { LocationSnapshot } from '../store/location';
import { usePlaces } from '../store/places';
import { useSettings } from '../store/settings';

export interface FinishInput {
  location: Pick<LocationSnapshot, 'status' | 'coords'>;
  /** t('onboarding.home'), so the store stays free of i18n. */
  homeName: string;
  /** The place picked in Search during the first run, else null (D5). */
  pickedKey: string | null;
}

/**
 * The end of the first run (spec §7.7, Task 18 D4–D6). Saves "Home" at the
 * current position only when no place is saved yet, so the digest has
 * something to report and an upgrading install gets no duplicate. With the
 * digest on, the first-run place also gets threshold alerts, as the Alerts
 * step promised. Never throws: finishing must always reach the tabs.
 */
export function finishOnboarding(
  { location, homeName, pickedKey }: FinishInput,
  stores = { places: usePlaces, settings: useSettings },
): void {
  const places = stores.places.getState();
  const alerts = stores.settings.getState().digestEnabled;
  let firstRunKey = pickedKey;
  if (location.status === 'granted' && location.coords !== null && places.places.length === 0) {
    try {
      firstRunKey = places.add({ kind: 'point', name: homeName, ...location.coords, alerts }).key;
    } catch {
      // A position the store rejects: finish without Home, as with no position (D6).
    }
  }
  const place = stores.places.getState().places.find((p) => p.key === firstRunKey);
  if (alerts && place !== undefined && !place.alerts) {
    stores.places.getState().toggleAlerts(place.key);
  }
  stores.settings.getState().set('onboarded', true);
}
