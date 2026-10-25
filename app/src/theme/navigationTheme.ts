import { DarkTheme, DefaultTheme, type Theme } from 'expo-router';

import { TOKENS, type ThemeName } from './tokens';

// The theme react-navigation gives every screen, header, modal and error
// screen. Without it Expo Router falls back to its light default.
export function navigationTheme(name: ThemeName): Theme {
  const base = name === 'dark' ? DarkTheme : DefaultTheme;
  const colors = TOKENS[name];
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.text,
      background: colors.bg,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
    },
  };
}
