import '../src/i18n';

import { isUpdateRequired } from '@airtruth/aqi';
import { Stack, ThemeProvider } from 'expo-router';

import { ApiProviders } from '../src/api/ApiProviders';
import { UpdateRequiredScreen } from '../src/components/UpdateRequired';
import { RemoteConfigProvider, useRemoteConfig } from '../src/config/useRemoteConfig';
import { APP_VERSION } from '../src/platform/constants';
import { StatusBar } from '../src/platform/statusBar';
import { navigationTheme } from '../src/theme/navigationTheme';
import { useTheme } from '../src/theme/useTheme';

// Below minAppVersion, the update screen replaces the whole navigator, so no
// deep link or later route can get past it (A4, Task 11b D12). The provider
// above keeps checking, so a lowered minimum lets the app back in.
function Root() {
  const { name } = useTheme();
  const { minAppVersion } = useRemoteConfig();
  return (
    <ThemeProvider value={navigationTheme(name)}>
      {isUpdateRequired(APP_VERSION, minAppVersion) ? (
        <UpdateRequiredScreen />
      ) : (
        <Stack screenOptions={{ headerShown: false }} />
      )}
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <ApiProviders>
      <RemoteConfigProvider>
        <Root />
      </RemoteConfigProvider>
    </ApiProviders>
  );
}
