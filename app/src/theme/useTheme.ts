import { useColorScheme, type ColorSchemeName } from 'react-native';

import { useSettings } from '../store/settings';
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

// The colours are `colors`, not `t`, so screens can also take `t` from useTranslation().
export function useTheme(): { name: ThemeName; colors: Tokens } {
  const setting = useSettings((s) => s.theme);
  const name = resolveTheme(useColorScheme(), setting);
  return { name, colors: TOKENS[name] };
}
