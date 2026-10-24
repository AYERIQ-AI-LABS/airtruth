import { BAND_COLORS as AQI_BAND_COLORS } from '@airtruth/aqi';
import { renderHook } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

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
