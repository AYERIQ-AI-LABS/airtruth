import { Tabs } from 'expo-router';

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="places" />
      <Tabs.Screen name="map" />
      <Tabs.Screen name="trend" />
      <Tabs.Screen name="about" />
    </Tabs>
  );
}
