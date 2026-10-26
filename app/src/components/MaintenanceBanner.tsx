import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useRemoteConfig } from '../config/useRemoteConfig';
import { useTheme } from '../theme/useTheme';

/**
 * The remote config's maintenance message (A3, Task 11b D14), or nothing.
 * Server text shown as plain text, never markup or links. Neutral colours,
 * since band colours mean air quality. No fixed height, so it wraps with
 * large fonts.
 */
export function MaintenanceBanner() {
  const { maintenanceMessage } = useRemoteConfig();
  const { colors } = useTheme();
  const { t } = useTranslation();
  if (maintenanceMessage === null) return null;
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLabel={t('maintenance.a11y', { message: maintenanceMessage })}
      // Android only: iOS ignores accessibilityLiveRegion.
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: colors.surface2, borderColor: colors.border }]}
    >
      <Text style={[styles.label, { color: colors.muted }]}>{t('maintenance.label')}</Text>
      <Text style={[styles.message, { color: colors.text }]}>{maintenanceMessage}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  label: { fontSize: 12, fontWeight: '600' },
  message: { fontSize: 14 },
});
