import { useColorScheme, type ColorSchemeName } from 'react-native';

import { TOKENS, type ThemeName, type ThemeSetting, type Tokens } from './tokens';

// An explicit setting wins. 'system' follows the OS; when the OS reports no
// scheme the app is dark, because the mockups are dark-first (spec §12).
export function resolveTheme(
  system: ColorSchemeName | null | undefined,
  setting: ThemeSetting = 'system',
): ThemeName {
  if (setting !== 'system') return setting;
  return system === 'light' ? 'light' : 'dark';
}

export function useTheme(): { name: ThemeName; t: Tokens } {
  const name = resolveTheme(useColorScheme());
  return { name, t: TOKENS[name] };
}
