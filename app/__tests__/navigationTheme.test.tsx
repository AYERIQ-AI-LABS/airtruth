import { screen } from '@testing-library/react-native';
import { useTheme as useNavigationTheme } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import * as ReactNative from 'react-native';
import { Text } from 'react-native';

import RootLayout from '../app/_layout';
import { TOKENS } from '../src/theme/tokens';

afterEach(() => {
  jest.restoreAllMocks();
});

// Reads the theme that react-navigation gives every screen, header and modal.
function Probe() {
  const { dark, colors } = useNavigationTheme();
  return (
    <Text testID="nav-theme">
      {JSON.stringify({
        dark,
        background: colors.background,
        card: colors.card,
        text: colors.text,
        border: colors.border,
      })}
    </Text>
  );
}

test.each(['dark', 'light'] as const)('the navigator theme uses the %s tokens', async (name) => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(name);

  await renderRouter({ _layout: RootLayout, index: Probe }, { initialUrl: '/' });

  const t = TOKENS[name];
  expect(JSON.parse(String(screen.getByTestId('nav-theme').props.children))).toEqual({
    dark: name === 'dark',
    background: t.bg,
    card: t.surface,
    text: t.text,
    border: t.border,
  });
});
