import '../src/i18n';

import { DEFAULT_REMOTE_CONFIG, type RemoteConfig } from '@airtruth/aqi';
import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';

import { Screen } from '../src/components/Screen';
import { RemoteConfigContext } from '../src/config/useRemoteConfig';
import { TOKENS } from '../src/theme/tokens';

afterEach(() => {
  jest.restoreAllMocks();
});

test('Screen shows title and subtitle on the theme background', async () => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');

  const { root } = await render(<Screen title="T" subtitle="S" />);

  expect(screen.getByRole('header', { name: 'T' })).toHaveStyle({ color: TOKENS.light.text });
  expect(screen.getByText('S')).toHaveStyle({ color: TOKENS.light.muted });
  expect(root).toHaveStyle({ backgroundColor: TOKENS.light.bg });
});

// On a phone the title sat flush against the left edge. The mockup pads the
// screen by 12 px at 262 px wide, which is about 16 on a real phone.
test('Screen keeps its content 16 from the side edges', async () => {
  const { root } = await render(<Screen title="T" subtitle="S" />);

  expect(root).toHaveStyle({ paddingHorizontal: 16 });
});

test('Screen text scales with the OS font size', async () => {
  await render(<Screen title="T" subtitle="S" />);

  for (const el of [screen.getByRole('header', { name: 'T' }), screen.getByText('S')]) {
    expect(el.props.allowFontScaling).not.toBe(false);
    expect(StyleSheet.flatten(el.props.style).height).toBeUndefined();
  }
});

// Task 11b, Task 6 (D14): the maintenance message on every Screen.
function withConfig(config: Partial<RemoteConfig>, children: ReactNode) {
  return (
    <RemoteConfigContext.Provider
      value={{ config: { ...DEFAULT_REMOTE_CONFIG, ...config }, updateRequired: false }}
    >
      {children}
    </RemoteConfigContext.Provider>
  );
}

test('Screen shows the maintenance message with its label, an alert role and neutral colours', async () => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
  await render(withConfig({ maintenanceMessage: 'Data may be late today.' }, <Screen title="T" />));
  const banner = screen.getByRole('alert', { name: 'Service notice: Data may be late today.' });
  expect(banner).toHaveStyle({ backgroundColor: TOKENS.light.surface2 });
  expect(screen.getByText('Service notice')).toBeTruthy();
  expect(screen.getByText('Data may be late today.')).toHaveStyle({ color: TOKENS.light.text });
  expect(StyleSheet.flatten(banner.props.style).height).toBeUndefined();
});

test('Screen shows no banner when maintenanceMessage is null', async () => {
  await render(withConfig({ maintenanceMessage: null }, <Screen title="T" />));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('Service notice')).toBeNull();
});

test('Screen with banner={false} shows no banner', async () => {
  await render(withConfig({ maintenanceMessage: 'X' }, <Screen title="T" banner={false} />));
  expect(screen.queryByRole('alert')).toBeNull();
});
