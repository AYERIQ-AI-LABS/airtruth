import '../src/i18n';

import { DEFAULT_REMOTE_CONFIG } from '@airtruth/aqi';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';

import { PLAY_STORE_URL, storeUrl, UpdateRequiredScreen } from '../src/components/UpdateRequired';
import { RemoteConfigContext } from '../src/config/useRemoteConfig';

// Task 11b, Task 6 (D12, D13): the blocking update screen and its store link.

const originalOS = Platform.OS;
afterEach(() => {
  jest.restoreAllMocks();
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});

test("storeUrl('android') is the Play listing for in.ayeriq.airtruth; other platforms have none yet", () => {
  expect(PLAY_STORE_URL).toBe('https://play.google.com/store/apps/details?id=in.ayeriq.airtruth');
  expect(storeUrl('android')).toBe(PLAY_STORE_URL);
  expect(storeUrl('ios')).toBeNull();
  expect(storeUrl('web')).toBeNull();
});

test('the update screen shows the title as a header, the body, and a button that opens the Play listing', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await render(<UpdateRequiredScreen />);
  expect(screen.getByRole('header', { name: 'Please update AirTruth' })).toBeTruthy();
  expect(
    screen.getByText(
      'This version of AirTruth is no longer supported. Update it to keep getting air quality readings.',
    ),
  ).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Open Google Play' }));
  expect(open).toHaveBeenCalledWith(PLAY_STORE_URL);
  expect(screen.queryByText('Update AirTruth from the store you installed it from.')).toBeNull();
});

test('a rejected openURL is caught, not left unhandled', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  const rejected = Promise.reject(new Error('no store app'));
  const caught = jest.spyOn(rejected, 'catch');
  const open = jest.spyOn(Linking, 'openURL').mockReturnValue(rejected);
  await render(<UpdateRequiredScreen />);
  fireEvent.press(screen.getByRole('button', { name: 'Open Google Play' }));
  expect(open).toHaveBeenCalledWith(PLAY_STORE_URL);
  expect(caught).toHaveBeenCalledTimes(1);
  await new Promise((r) => setTimeout(r, 0));
});

test('with no store URL (iOS for now) there is no button and the noStore line shows', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
  await render(<UpdateRequiredScreen />);
  expect(screen.getByRole('header', { name: 'Please update AirTruth' })).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText('Update AirTruth from the store you installed it from.')).toBeTruthy();
});

test('the update screen shows no maintenance banner, even when a message is set', async () => {
  await render(
    <RemoteConfigContext.Provider
      value={{
        config: { ...DEFAULT_REMOTE_CONFIG, maintenanceMessage: 'Down' },
        updateRequired: true,
      }}
    >
      <UpdateRequiredScreen />
    </RemoteConfigContext.Provider>,
  );
  expect(screen.queryByText('Down')).toBeNull();
});
