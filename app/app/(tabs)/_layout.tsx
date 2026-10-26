import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../../src/theme/useTheme';

type IconName = ComponentProps<typeof Ionicons>['name'];

// RN 0.88's ColorValue also allows null and numbers, which @expo/vector-icons
// does not accept; the tab bar always passes a string.
function tabIcon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return (
      <Ionicons name={name} size={size} color={typeof color === 'string' ? color : undefined} />
    );
  };
}

// Made once, so a theme or language change re-renders the tabs with the same
// component types instead of new ones (#20, Task 16 D18).
const TAB_ICONS = {
  now: tabIcon('speedometer-outline'),
  places: tabIcon('location-outline'),
  map: tabIcon('map-outline'),
  trend: tabIcon('trending-up-outline'),
  about: tabIcon('information-circle-outline'),
};

export default function TabsLayout() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.tabBar, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.muted,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.now'), tabBarIcon: TAB_ICONS.now }} />
      <Tabs.Screen
        name="places"
        options={{ title: t('tabs.places'), tabBarIcon: TAB_ICONS.places }}
      />
      <Tabs.Screen name="map" options={{ title: t('tabs.map'), tabBarIcon: TAB_ICONS.map }} />
      <Tabs.Screen name="trend" options={{ title: t('tabs.trend'), tabBarIcon: TAB_ICONS.trend }} />
      <Tabs.Screen name="about" options={{ title: t('tabs.about'), tabBarIcon: TAB_ICONS.about }} />
    </Tabs>
  );
}
