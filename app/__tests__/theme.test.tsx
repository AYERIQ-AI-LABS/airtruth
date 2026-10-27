import { BAND_COLORS as AQI_BAND_COLORS } from '@airtruth/aqi';
import { renderHook } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

import { useSettings } from '../src/store/settings';
import { BAND_COLORS, TOKENS } from '../src/theme/tokens';
import { resolveTheme, useTheme } from '../src/theme/useTheme';

afterEach(() => {
  jest.restoreAllMocks();
});

test('tokens are exactly the mockup values', () => {
  expect(TOKENS.dark).toEqual({
    bg: '#0f1115',
    surface: '#171a22',
    surface2: '#1e2230',
    border: '#2b3040',
    text: '#ffffff',
    muted: '#9aa0ad',
    tabBar: '#0b0d12',
    skeleton: '#232735',
    // The mockup's amber banner (Task 14).
    warnBg: '#ff990022',
    warnBorder: '#ff990055',
    warnText: '#ffb84d',
    // Places' swipe-to-delete button (Task 15, D3).
    dangerBg: '#b42318',
    dangerText: '#ffffff',
    dangerInk: '#ff6b6b',
  });
  expect(TOKENS.light).toEqual({
    bg: '#f4f5f8',
    surface: '#ffffff',
    surface2: '#eef0f4',
    border: '#dfe3ea',
    text: '#111318',
    muted: '#5f6673',
    tabBar: '#ffffff',
    skeleton: '#e3e6ec',
    warnBg: '#ff990022',
    warnBorder: '#ff990055',
    // Darker than the mockup's #c67600, which is about 3:1 on the tint (Task 14, D21).
    warnText: '#8a5200',
    dangerBg: '#b42318',
    dangerText: '#ffffff',
    dangerInk: '#b42318',
  });
});

test('BAND_COLORS is the @airtruth/aqi table', () => {
  expect(BAND_COLORS).toBe(AQI_BAND_COLORS);
});

test.each([
  ['light', 'system', 'light'],
  ['dark', 'system', 'dark'],
  [null, 'system', 'dark'],
  [undefined, 'system', 'dark'],
  ['light', 'dark', 'dark'],
  ['dark', 'light', 'light'],
] as const)('resolveTheme(%s, %s) is %s', (system, setting, expected) => {
  expect(resolveTheme(system, setting)).toBe(expected);
});

test('useTheme returns light tokens when the system scheme is light', async () => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');

  const { result } = await renderHook(() => useTheme());

  expect(result.current).toEqual({ name: 'light', colors: TOKENS.light });
});

test('useTheme renders dark when the OS reports no scheme', async () => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(null);

  const { result } = await renderHook(() => useTheme());

  expect(result.current.name).toBe('dark');
});

describe('the settings override', () => {
  afterEach(() => {
    useSettings.setState({ theme: 'system' });
  });

  test('useTheme is dark when the system is light and the setting is dark', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    useSettings.getState().set('theme', 'dark');

    const { result } = await renderHook(() => useTheme());

    expect(result.current).toEqual({ name: 'dark', colors: TOKENS.dark });
  });

  test('useTheme is light when the system is dark and the setting is light', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    useSettings.getState().set('theme', 'light');

    const { result } = await renderHook(() => useTheme());

    expect(result.current.name).toBe('light');
  });
});
