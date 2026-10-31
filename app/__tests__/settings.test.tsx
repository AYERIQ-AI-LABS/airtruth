import '../src/i18n';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { AccessibilityInfo, Alert, Linking, StyleSheet } from 'react-native';

import { requestNotificationPermission } from '../src/alerts/permissions';
import { unregisterAlerts } from '../src/alerts/register';
import { clearCachedData } from '../src/api/cache';
import { availableEngines } from '../src/map/MapProvider';
import { copyText } from '../src/platform/share';
import { DEFAULT_ALERTS, useAlerts, type AlertsStatus } from '../src/store/alerts';
import { usePlaces, type NewPlace } from '../src/store/places';
import { createSettingsStore, useSettings } from '../src/store/settings';
import { storage } from '../src/store/storage';
import { TOKENS } from '../src/theme/tokens';

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// Task 18, Task 5: the Settings screen through the real router and stores. The
// permission, the two alert and cache actions and the engine list are mocked.
jest.mock('../src/alerts/permissions', () => ({
  ALERTS_CHANNEL: 'alerts',
  requestNotificationPermission: jest.fn(),
}));
jest.mock('../src/alerts/register', () => ({ unregisterAlerts: jest.fn(async () => 'deleted') }));
jest.mock('../src/api/cache', () => ({ clearCachedData: jest.fn(async () => undefined) }));
jest.mock('../src/platform/share', () => ({
  ...jest.requireActual('../src/platform/share'),
  copyText: jest.fn(async () => undefined),
}));
jest.mock('../src/map/MapProvider', () => ({
  ...jest.requireActual('../src/map/MapProvider'),
  availableEngines: jest.fn(() => ['maplibre']),
}));

const place = (name: string, alerts: boolean): NewPlace => ({
  kind: 'point',
  name,
  lat: 28.6,
  lon: 77.2,
  alerts,
});

beforeEach(() => {
  useSettings.setState({
    onboarded: true,
    group: 'general',
    theme: 'dark',
    digestEnabled: false,
    digestTime: '07:30',
    thresholdBand: 'very_poor',
    mapEngine: undefined,
  });
  usePlaces.setState({ places: [], selectedKey: null });
  useAlerts.setState({ ...DEFAULT_ALERTS });
  jest.mocked(requestNotificationPermission).mockReset();
  jest.mocked(clearCachedData).mockClear();
  jest.mocked(unregisterAlerts).mockClear();
  jest.mocked(availableEngines).mockReturnValue(['maplibre']);
  // Phone check: a system dialog follows the phone's theme, not the app's, and
  // Android draws no red button, so the confirmations are in-app sheets.
  jest.spyOn(Alert, 'alert');
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
});
afterEach(() => jest.restoreAllMocks());

const open = () => renderRouter('./app', { initialUrl: '/settings' });
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const radio = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));

test('the four sections, in the mocked order', async () => {
  await open();
  const headers = screen.getAllByRole('header').map((h) => h.props.children as string);
  // The screen title is the stack header's, not one of these.
  expect(headers).toEqual(
    expect.arrayContaining(['Advice', 'Alerts', 'Appearance', 'Data & privacy']),
  );
  const order = ['Advice', 'Alerts', 'Appearance', 'Data & privacy'].map((h) => headers.indexOf(h));
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

test('the default group sheet writes the group', async () => {
  await open();
  await press('Default group, General, Used on Now and in alerts');
  await radio('Asthma / COPD');
  expect(useSettings.getState().group).toBe('asthma_copd');
  expect(
    screen.getByRole('button', { name: 'Default group, Asthma / COPD, Used on Now and in alerts' }),
  ).toBeTruthy();
});

describe('Morning digest', () => {
  // With the digest on and no place saved, the name also carries the D6 note.
  const digest = () => screen.getByRole('switch', { name: /^Morning digest/ });

  test('on with permission granted turns the digest on', async () => {
    jest.mocked(requestNotificationPermission).mockResolvedValue(true);
    await open();
    await fireEvent.press(digest());
    expect(useSettings.getState().digestEnabled).toBe(true);
    expect(digest().props.accessibilityState).toMatchObject({ checked: true });
  });

  test('denied keeps it off and offers the phone settings', async () => {
    jest.mocked(requestNotificationPermission).mockResolvedValue(false);
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await open();
    await fireEvent.press(digest());
    expect(useSettings.getState().digestEnabled).toBe(false);
    expect(screen.getByText('Notifications are off for AirTruth.')).toBeTruthy();
    await press('Open settings');
    expect(openSettings).toHaveBeenCalled();
  });

  test('off never asks', async () => {
    useSettings.setState({ digestEnabled: true });
    await open();
    await fireEvent.press(digest());
    expect(useSettings.getState().digestEnabled).toBe(false);
    expect(requestNotificationPermission).not.toHaveBeenCalled();
  });

  test('on with no saved place says the digest needs one (D6)', async () => {
    useSettings.setState({ digestEnabled: true });
    await open();
    expect(screen.getByText('Add a place to get it in your digest')).toBeTruthy();
  });

  test('with a place saved, that note is gone', async () => {
    useSettings.setState({ digestEnabled: true });
    usePlaces.getState().add(place('Home', false));
    await open();
    expect(screen.queryByText('Add a place to get it in your digest')).toBeNull();
  });

  test('the digest time row shows and writes the time', async () => {
    await open();
    await press('Digest time, 7:30 am');
    await radio('6 am');
    await radio(':45');
    await press('Done');
    expect(useSettings.getState().digestTime).toBe('06:45');
    expect(screen.getByRole('button', { name: 'Digest time, 6:45 am' })).toBeTruthy();
  });
});

test('the threshold sheet lists Poor, Very Poor and Severe and writes the band', async () => {
  await open();
  await press('Threshold alerts, Very Poor, When a place crosses into');
  const options = screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel as string);
  expect(options).toEqual(['Poor', 'Very Poor', 'Severe']);
  await radio('Severe');
  expect(useSettings.getState().thresholdBand).toBe('severe');
});

test('Alerts per place counts the places with alerts on', async () => {
  usePlaces.getState().add(place('Home', true));
  usePlaces.getState().add(place('School', false));
  await open();
  expect(screen.getByRole('button', { name: 'Alerts per place, 1 of 2 on' })).toBeTruthy();
});

test('the theme sheet switches the screen live and the choice persists', async () => {
  await open();
  const bg = () =>
    StyleSheet.flatten(screen.getByTestId('settings').props.style).backgroundColor as string;
  expect(bg()).toBe(TOKENS.dark.bg);
  await press('Theme, Dark');
  await radio('Light');
  expect(useSettings.getState().theme).toBe('light');
  expect(bg()).toBe(TOKENS.light.bg);
  // A new store over the same MMKV stands in for the next launch.
  expect(createSettingsStore(storage).getState().theme).toBe('light');
});

describe('Map engine (Task 16b)', () => {
  test('is absent when the build has only MapLibre', async () => {
    await open();
    expect(screen.queryByRole('button', { name: /^Map engine/ })).toBeNull();
  });

  test('with both engines, shows the resolved engine and writes the choice', async () => {
    jest.mocked(availableEngines).mockReturnValue(['google', 'maplibre']);
    await open();
    await press('Map engine, Google');
    await radio('OpenStreetMap');
    expect(useSettings.getState().mapEngine).toBe('maplibre');
    expect(screen.getByRole('button', { name: 'Map engine, OpenStreetMap' })).toBeTruthy();
  });
});

test('Language and AQI scale only inform, with their notes (D10, D18)', async () => {
  await open();
  expect(
    screen.getByLabelText('Language, English, More languages in a later version'),
  ).toBeTruthy();
  expect(
    screen.getByLabelText('AQI scale, Indian (CPCB), US EPA scale coming in 1.1'),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Language/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^AQI scale/ })).toBeNull();
});

test('there is no crash-reports row until a reporter ships (D11)', async () => {
  await open();
  expect(screen.queryByText(/Crash reports/)).toBeNull();
});

describe('Data & privacy', () => {
  // Task 21b, D3: the install id, so an access request can name the registration.
  const ID = 'test-install-id-0001';
  const ALERT_ID = new RegExp(`^Your alert id, ${ID}`);

  // Task 19, D12: it shows while a registration exists on the server, which a
  // pending DELETE keeps after alerts are off (Task 21b binding).
  test('the alert id is hidden while nothing is registered, even with alerts on', async () => {
    useSettings.setState({ installId: ID, digestEnabled: true });
    usePlaces.getState().add(place('Home', true));
    await open();
    expect(screen.queryByText('Your alert id')).toBeNull();
  });

  test('the alert id shows while registered', async () => {
    useSettings.setState({ installId: ID, digestEnabled: true });
    useAlerts.setState({ registered: true });
    await open();
    expect(
      screen.getByRole('button', {
        name: `Your alert id, ${ID}
Quote it if you email us about your data. Tap to copy.`,
      }),
    ).toBeTruthy();
  });

  // Device check: the 32-character id as the row's value squeezed the label into a
  // one-letter column, so it goes under the label, in the note.
  test('the alert id is under the label, not in the value column', async () => {
    useSettings.setState({ installId: ID, digestEnabled: true });
    useAlerts.setState({ registered: true });
    await open();
    expect(screen.queryByText(ID)).toBeNull();
    expect(
      screen.getByText(`${ID}
Quote it if you email us about your data. Tap to copy.`),
    ).toBeTruthy();
  });

  test('the alert id shows while a DELETE is pending with alerts off', async () => {
    useSettings.setState({ installId: ID });
    useAlerts.setState({ registered: true, status: 'failed' });
    await open();
    expect(screen.getByRole('button', { name: ALERT_ID })).toBeTruthy();
  });

  test('tapping the alert id copies it', async () => {
    useSettings.setState({ installId: ID, digestEnabled: true });
    useAlerts.setState({ registered: true });
    await open();
    await press(ALERT_ID);
    expect(copyText).toHaveBeenCalledWith(ID);
    expect(
      await screen.findByRole('button', { name: `Your alert id, ${ID}\nCopied.` }),
    ).toBeTruthy();
  });

  // Phone check items 2–4: an in-app sheet in the app's theme with a red
  // confirm button, and the result on the row that was tapped, announced.
  test('Clear cached data asks in an in-app sheet, clears, then says so on its row', async () => {
    await open();
    await press('Clear cached data');
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(screen.getByRole('header', { name: 'Clear cached data?' })).toBeTruthy();
    expect(
      screen.getByText('Your places and settings stay. Readings download again.'),
    ).toBeTruthy();
    // Clearing deletes nothing of the user's, so its button is not red.
    expect(
      StyleSheet.flatten(screen.getByRole('button', { name: 'Clear' }).props.style).backgroundColor,
    ).toBe(TOKENS.dark.text);
    await press('Clear');
    expect(clearCachedData).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole('button', { name: 'Clear cached data, Cached data cleared' }),
    ).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Cached data cleared');
  });

  test('Clear cached data cancelled clears nothing', async () => {
    await open();
    await press('Clear cached data');
    await press('Cancel');
    expect(clearCachedData).not.toHaveBeenCalled();
    expect(screen.queryByRole('header', { name: 'Clear cached data?' })).toBeNull();
  });

  test('Delete my alert registration asks with a red button, deletes, then confirms', async () => {
    await open();
    const row = screen.getByRole('button', { name: 'Delete my alert registration' });
    expect(within(row).getByText('Delete my alert registration')).toBeTruthy();
    await press('Delete my alert registration');
    expect(screen.getByRole('header', { name: 'Delete your alert registration?' })).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Delete' });
    expect(StyleSheet.flatten(confirm.props.style).backgroundColor).toBe(TOKENS.dark.dangerBg);
    await fireEvent.press(confirm);
    expect(unregisterAlerts).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole('button', {
        name: 'Delete my alert registration, Alert registration deleted',
      }),
    ).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'Alert registration deleted',
    );
  });

  test('Delete while offline says the server copy goes later (D11)', async () => {
    // As the real one leaves it: the server may still hold the registration.
    jest.mocked(unregisterAlerts).mockImplementationOnce(async () => {
      useAlerts.setState({ status: 'failed', registered: true });
      return 'pending';
    });
    await open();
    await press('Delete my alert registration');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(
      await screen.findByText(
        'Alerts are off. Your registration will be deleted from the server when the phone is back online.',
      ),
    ).toBeTruthy();
  });

  // Device check: the row's note followed the result at the moment of the tap,
  // so it still promised a later deletion after the DELETE had landed, and it
  // repeated the status line meanwhile.
  test('a pending delete is said once, and the row says deleted once it lands', async () => {
    jest.mocked(unregisterAlerts).mockImplementationOnce(async () => {
      useAlerts.setState({ status: 'failed', registered: true });
      return 'pending';
    });
    await open();
    await press('Delete my alert registration');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    const pending =
      'Alerts are off. Your registration will be deleted from the server when the phone is back online.';
    expect(await screen.findAllByText(pending)).toHaveLength(1);
    await act(async () => useAlerts.setState({ status: 'off', registered: false }));
    expect(screen.queryByText(pending)).toBeNull();
    expect(
      screen.getByRole('button', {
        name: 'Delete my alert registration, Alert registration deleted',
      }),
    ).toBeTruthy();
  });

  test('Delete that meets a reset shows the reset line (R3)', async () => {
    jest.mocked(unregisterAlerts).mockResolvedValueOnce('reset');
    await open();
    await press('Delete my alert registration');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(
      await screen.findByText('Alert registration was reset; turn alerts on again'),
    ).toBeTruthy();
  });

  test('the confirmation sheet follows the app theme, not the phone', async () => {
    useSettings.setState({ theme: 'light' });
    await open();
    await press('Delete my alert registration');
    expect(StyleSheet.flatten(screen.getByTestId('sheet').props.style).backgroundColor).toBe(
      TOKENS.light.surface,
    );
  });

  test('Delete cancelled deletes nothing', async () => {
    await open();
    await press('Delete my alert registration');
    await press('Cancel');
    expect(unregisterAlerts).not.toHaveBeenCalled();
  });
});

test('the digest switch reads the no-places note in its name (final review M3)', async () => {
  useSettings.setState({ digestEnabled: true });
  await open();
  expect(
    screen.getByRole('switch', { name: 'Morning digest, Add a place to get it in your digest' }),
  ).toBeTruthy();
});

// Task 19, D6 and R2: what the last sync found, under the digest switch.
describe('alerts status line', () => {
  test.each<[AlertsStatus, string]>([
    ['failed', 'Alerts paused: could not reach the AirTruth server'],
    ['reset', 'Alert registration was reset; turn alerts on again'],
    ['unavailable', 'Alerts are not available on this build yet'],
    ['noSecureStore', 'Alerts need secure storage, which this phone does not provide'],
  ])('%s shows its line', async (status, line) => {
    useSettings.setState({ digestEnabled: true });
    usePlaces.getState().add(place('Home', false));
    useAlerts.setState({ status });
    await open();
    expect(screen.getByText(line)).toBeTruthy();
  });

  test('registered and off show no line', async () => {
    useAlerts.setState({ status: 'registered' });
    await open();
    expect(screen.queryByText(/Alerts paused|was reset|not available|secure storage/)).toBeNull();
  });

  test('permission revoked while registered shows the notifications-off line (R2)', async () => {
    useSettings.setState({ digestEnabled: true });
    usePlaces.getState().add(place('Home', false));
    useAlerts.setState({ status: 'permissionOff', registered: true });
    await open();
    expect(screen.getByText('Notifications are off for AirTruth.')).toBeTruthy();
  });

  test('a failed DELETE with alerts off reads as pending, not paused', async () => {
    useAlerts.setState({ status: 'failed', registered: true });
    await open();
    expect(
      screen.getByText(
        'Alerts are off. Your registration will be deleted from the server when the phone is back online.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Alerts paused/)).toBeNull();
  });
});
