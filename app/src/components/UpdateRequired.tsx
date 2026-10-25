import { Linking, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';
import { Screen } from './Screen';

export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=in.ayeriq.airtruth';

/**
 * Where to update the app on `os`; null where there is no listing yet. iOS
 * has no App Store id until the Apple Developer account exists (Task 11b D13).
 */
export function storeUrl(os: string): string | null {
  return os === 'android' ? PLAY_STORE_URL : null;
}

/**
 * The minimum-version block (A4, Task 11b D12). The root layout renders it in
 * place of the whole navigator, so nothing can be reached behind it.
 */
export function UpdateRequiredScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const url = storeUrl(Platform.OS);
  return (
    <Screen title={t('updateRequired.title')} banner={false}>
      <Text style={[styles.body, { color: colors.text }]}>{t('updateRequired.body')}</Text>
      {url === null ? (
        <Text style={[styles.body, { color: colors.muted }]}>{t('updateRequired.noStore')}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('updateRequired.openStore')}
          onPress={() => {
            // No store app (or no handler): nothing more to do; the text says why.
            Linking.openURL(url).catch(() => undefined);
          }}
          style={[styles.button, { backgroundColor: colors.surface2, borderColor: colors.border }]}
        >
          <Text style={[styles.buttonText, { color: colors.text }]}>
            {t('updateRequired.openStore')}
          </Text>
        </Pressable>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 16, marginTop: 12 },
  button: {
    marginTop: 24,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
});
