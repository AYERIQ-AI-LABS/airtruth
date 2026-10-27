import '../src/i18n';

import { fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { requestNotificationPermission } from '../src/alerts/permissions';
import { usePlaces, type NewPlace } from '../src/store/places';
import { useSettings } from '../src/store/settings';

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// Task 18, D14: one threshold-alert switch per saved place.
jest.mock('../src/alerts/permissions', () => ({
  ALERTS_CHANNEL: 'alerts',
  requestNotificationPermission: jest.fn(),
}));

const place = (name: string, alerts: boolean): NewPlace => ({
  kind: 'point',
  name,
  lat: 28.6,
  lon: 77.2,
  alerts,
});

beforeEach(() => {
  useSettings.setState({ onboarded: true, thresholdBand: 'very_poor' });
  usePlaces.setState({ places: [], selectedKey: null });
  jest.mocked(requestNotificationPermission).mockReset();
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
});
afterEach(() => jest.restoreAllMocks());

const open = () => renderRouter('./app', { initialUrl: '/settings/place-alerts' });
const sw = (name: string) => screen.getByRole('switch', { name });
const alertsOf = (name: string) => usePlaces.getState().places.find((p) => p.name === name)?.alerts;

test('one switch per place, in the saved order, with its state', async () => {
  usePlaces.getState().add(place('Home', true));
  usePlaces.getState().add(place('School', false));
  await open();
  expect(screen.getAllByRole('switch').map((s) => s.props.accessibilityLabel)).toEqual([
    'Home',
    'School',
  ]);
  expect(sw('Home').props.accessibilityState).toMatchObject({ checked: true });
  expect(sw('School').props.accessibilityState).toMatchObject({ checked: false });
  expect(screen.getByText(/crosses into Very Poor/)).toBeTruthy();
});

test('turning one on asks first, and a grant turns it on', async () => {
  jest.mocked(requestNotificationPermission).mockResolvedValue(true);
  usePlaces.getState().add(place('School', false));
  await open();
  await fireEvent.press(sw('School'));
  expect(requestNotificationPermission).toHaveBeenCalledTimes(1);
  expect(alertsOf('School')).toBe(true);
});

test('a denial keeps it off and says why', async () => {
  jest.mocked(requestNotificationPermission).mockResolvedValue(false);
  usePlaces.getState().add(place('School', false));
  await open();
  await fireEvent.press(sw('School'));
  expect(alertsOf('School')).toBe(false);
  expect(screen.getByText('Notifications are off for AirTruth.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open settings' })).toBeTruthy();
});

test('turning one off asks nothing', async () => {
  usePlaces.getState().add(place('Home', true));
  await open();
  await fireEvent.press(sw('Home'));
  expect(requestNotificationPermission).not.toHaveBeenCalled();
  expect(alertsOf('Home')).toBe(false);
});

test('with no places it says so', async () => {
  await open();
  expect(screen.getByText('No saved places yet')).toBeTruthy();
  expect(screen.queryAllByRole('switch')).toHaveLength(0);
});
