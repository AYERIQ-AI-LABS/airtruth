import '../src/i18n';

import { DEFAULT_REMOTE_CONFIG } from '@airtruth/aqi';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';

import appConfig from '../app.config';
import {
  PLAY_MARKET_URL,
  PLAY_STORE_URL,
  storeLinks,
  UpdateRequiredScreen,
} from '../src/components/UpdateRequired';
import { RemoteConfigContext } from '../src/config/useRemoteConfig';

// Task 11b, Task 6 (D12, D13): the blocking update screen and its store link.
// First code review, M7: Android opens the Play Store app (market://) first,
// and the https listing only when that fails.

const originalOS = Platform.OS;
afterEach(() => {
  // jest-expo mocks Linking.openURL already, so spyOn returns that same mock
  // and its calls would carry over between tests.
  jest.clearAllMocks();
  jest.restoreAllMocks();
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

test('the store links name the app id from app.config.ts: market:// first, then https', () => {
  const id = appConfig.android?.package;
  expect(id).toBe('in.ayeriq.airtruth');
  expect(PLAY_MARKET_URL).toBe(`market://details?id=${id}`);
  expect(PLAY_STORE_URL).toBe(`https://play.google.com/store/apps/details?id=${id}`);
  expect(storeLinks('android')).toEqual([PLAY_MARKET_URL, PLAY_STORE_URL]);
  expect(storeLinks('ios')).toEqual([]);
  expect(storeLinks('web')).toEqual([]);
});

test('the update screen shows the title as a header, the body, and a button that opens the Play Store app', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await render(<UpdateRequiredScreen />);
  expect(screen.getByRole('header', { name: 'Please update AirTruth' })).toBeTruthy();
  expect(
    screen.getByText(
      'This version of AirTruth is no longer supported. Update it to keep getting air quality readings.',
    ),
  ).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Open Google Play' }));
  await flush();
  expect(open.mock.calls).toEqual([[PLAY_MARKET_URL]]);
  expect(screen.queryByText('Update AirTruth from the store you installed it from.')).toBeNull();
});

test('when market:// fails, the https listing opens', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  const open = jest
    .spyOn(Linking, 'openURL')
    .mockImplementation((url) =>
      url.startsWith('market:') ? Promise.reject(new Error('no store app')) : Promise.resolve(),
    );
  await render(<UpdateRequiredScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Open Google Play' }));
  await flush();
  expect(open.mock.calls).toEqual([[PLAY_MARKET_URL], [PLAY_STORE_URL]]);
});

test('when both links fail, the rejection is caught, not left unhandled', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  const unhandled = jest.fn();
  process.on('unhandledRejection', unhandled);
  try {
    const open = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'));
    await render(<UpdateRequiredScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Open Google Play' }));
    await flush();
    await flush();
    expect(open).toHaveBeenCalledTimes(2);
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off('unhandledRejection', unhandled);
  }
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
