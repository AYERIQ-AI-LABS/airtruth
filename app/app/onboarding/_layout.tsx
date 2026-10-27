import { Stack } from 'expo-router';

// The first run's four steps (spec §7.7, Task 18 D15). The root stack shows them
// only until `onboarded` (D1).
export default function OnboardingLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
