import { Stack } from 'expo-router';

import { StatusBar } from '../src/platform/statusBar';

export default function RootLayout() {
  return (
    <>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </>
  );
}
