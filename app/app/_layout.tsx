import '../src/i18n';

import { Stack, ThemeProvider } from 'expo-router';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ApiProviders } from '../src/api/ApiProviders';
import { UpdateRequiredScreen } from '../src/components/UpdateRequired';
import { RemoteConfigProvider, useUpdateRequired } from '../src/config/useRemoteConfig';
import { NavigationBar, navigationBarStyle } from '../src/platform/navigationBar';
import { StatusBar } from '../src/platform/statusBar';
import { navigationTheme } from '../src/theme/navigationTheme';
import { useTheme } from '../src/theme/useTheme';

// The tabs sit under every pushed route, so a deep link to /search still opens it
// as a modal over them and closes back to a tab (Task 15, D15).
export const unstable_settings = { anchor: '(tabs)' };

// Below minAppVersion, the update screen replaces the whole navigator, so no
// deep link or later route can get past it (A4, Task 11b D12). The provider
// above keeps checking, so a lowered minimum lets the app back in.
function Root() {
  const { name } = useTheme();
  const updateRequired = useUpdateRequired();
  return (
    <ThemeProvider value={navigationTheme(name)}>
      {updateRequired ? (
        <UpdateRequiredScreen />
      ) : (
        <Stack screenOptions={{ headerShown: false }}>
          {/* Search opens over any tab and closes back to it (Task 15, D15). */}
          <Stack.Screen name="search" options={{ presentation: 'modal', headerShown: true }} />
        </Stack>
      )}
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
      {/* Re-rendered on every theme change, so the Android bar follows a live switch (#20). */}
      <NavigationBar style={navigationBarStyle(name)} />
    </ThemeProvider>
  );
}

// Gesture handler's root view sits above every screen: Places swipes and drags
// rows (Task 15), and a gesture outside it is never recognised.
export default function RootLayout() {
  return (
    <GestureHandlerRootView testID="gesture-root" style={styles.root}>
      <ApiProviders>
        <RemoteConfigProvider>
          <Root />
        </RemoteConfigProvider>
      </ApiProviders>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
