import { Stack } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAlertSwitch } from '../../src/alerts/useAlertSwitch';
import { NotificationsOff } from '../../src/components/NotificationsOff';
import { Switch } from '../../src/components/Switch';
import { usePlaces } from '../../src/store/places';
import { useSettings } from '../../src/store/settings';
import { useTheme } from '../../src/theme/useTheme';

/**
 * One threshold-alert switch per saved place (spec §7.8, Task 18 D14). The
 * morning digest covers every place; these switches gate the threshold pushes
 * only (Task 8, D7).
 */
export default function PlaceAlertsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const places = usePlaces((s) => s.places);
  const band = useSettings((s) => s.thresholdBand);
  const alert = useAlertSwitch();
  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ headerShown: true, title: t('settings.perPlace.title') }} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
      >
        {places.length === 0 ? (
          <Text style={[styles.text, { color: colors.muted }]}>{t('settings.perPlace.empty')}</Text>
        ) : (
          <Text style={[styles.text, { color: colors.muted }]}>
            {t('settings.perPlace.intro', { band: t(`bands.${band}.name`) })}
          </Text>
        )}
        {alert.blocked ? <NotificationsOff /> : null}
        {places.map((p) => (
          <Switch
            key={p.key}
            label={p.name}
            value={p.alerts}
            onChange={(on) =>
              void alert.change(on, () => {
                const now = usePlaces.getState().places.find((q) => q.key === p.key);
                if (now !== undefined && now.alerts !== on) {
                  usePlaces.getState().toggleAlerts(p.key);
                }
              })
            }
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 12 },
  text: { fontSize: 14, marginBottom: 8 },
});
