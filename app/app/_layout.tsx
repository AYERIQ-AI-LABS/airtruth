import '../src/i18n';

import { Stack } from 'expo-router';

import { StatusBar } from '../src/platform/statusBar';
import { useTheme } from '../src/theme/useTheme';

export default function RootLayout() {
  const { name } = useTheme();
  return (
    <>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
    </>
  );
}
