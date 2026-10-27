import { usePlaces } from '../store/places';
import { useSettings } from '../store/settings';

/**
 * "Delete my alert registration" (spec §11). Turns the digest and every place
 * alert off, so a later sync cannot register again straight away (Task 18
 * D13). Task 19 adds the DELETE to the worker and clears the push token here.
 */
export async function unregisterAlerts(
  stores = { places: usePlaces, settings: useSettings },
): Promise<void> {
  stores.settings.getState().set('digestEnabled', false);
  for (const place of stores.places.getState().places) {
    if (place.alerts) stores.places.getState().toggleAlerts(place.key);
  }
  return Promise.resolve();
}
