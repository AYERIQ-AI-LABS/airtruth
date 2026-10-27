import { Linking, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';
import { Row } from './Row';

/** Why an alert switch stayed off, with the way to the phone's settings (Task 18, D14). */
export function NotificationsOff() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View>
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[styles.text, { color: colors.text }]}
      >
        {t('settings.notificationsOff')}
      </Text>
      <Row label={t('settings.openSettings')} onPress={() => void Linking.openSettings()} />
    </View>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 14, marginTop: 8 },
});
