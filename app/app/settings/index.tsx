import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../../src/theme/useTheme';

// A placeholder until Task 18's Task 5 builds the screen.
export default function SettingsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ headerShown: true, title: t('settings.title') }} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
