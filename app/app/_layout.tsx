import '../src/i18n';

import { Stack, ThemeProvider } from 'expo-router';

import { ApiProviders } from '../src/api/ApiProviders';
import { StatusBar } from '../src/platform/statusBar';
import { navigationTheme } from '../src/theme/navigationTheme';
import { useTheme } from '../src/theme/useTheme';

export default function RootLayout() {
  const { name } = useTheme();
  return (
    <ApiProviders>
      <ThemeProvider value={navigationTheme(name)}>
        <Stack screenOptions={{ headerShown: false }} />
        <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
      </ThemeProvider>
    </ApiProviders>
  );
}
