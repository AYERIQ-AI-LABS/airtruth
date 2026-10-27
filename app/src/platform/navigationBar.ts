// The one importer of expo-navigation-bar (Global Constraints). Its iOS build is a
// component that renders nothing, so no platform branch is needed (Task 16, D17).
import type { ThemeName } from '../theme/tokens';

export { NavigationBar } from 'expo-navigation-bar';

/** The bar's button style for the app's theme: light buttons on dark, dark on light. */
export function navigationBarStyle(theme: ThemeName): 'light' | 'dark' {
  return theme === 'dark' ? 'light' : 'dark';
}
