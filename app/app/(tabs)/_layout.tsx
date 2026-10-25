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
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.now'), tabBarIcon: tabIcon('speedometer-outline') }}
      />
      <Tabs.Screen
        name="places"
        options={{ title: t('tabs.places'), tabBarIcon: tabIcon('location-outline') }}
      />
      <Tabs.Screen
        name="map"
        options={{ title: t('tabs.map'), tabBarIcon: tabIcon('map-outline') }}
      />
      <Tabs.Screen
        name="trend"
        options={{ title: t('tabs.trend'), tabBarIcon: tabIcon('trending-up-outline') }}
      />
      <Tabs.Screen
        name="about"
        options={{ title: t('tabs.about'), tabBarIcon: tabIcon('information-circle-outline') }}
      />
    </Tabs>
  );
}
