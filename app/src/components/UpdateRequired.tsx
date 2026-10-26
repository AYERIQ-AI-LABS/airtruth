import { Linking, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';
import { Screen } from './Screen';

/** `expo.android.package` in app.json. */
const ANDROID_APP_ID = 'in.ayeriq.airtruth';
/** Opens the Play Store app straight at the listing. */
export const PLAY_MARKET_URL = `market://details?id=${ANDROID_APP_ID}`;
/** The web listing, for a device without the Play Store app. */
export const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${ANDROID_APP_ID}`;

/**
 * Where to update the app on `os`, in the order to try (first code review,
 * M7). Empty where there is no listing yet: iOS has no App Store id until the
 * Apple Developer account exists (Task 11b D13).
 */
export function storeLinks(os: typeof Platform.OS): readonly string[] {
  return os === 'android' ? [PLAY_MARKET_URL, PLAY_STORE_URL] : [];
}

/** Opens the first link that works; when none does, the screen text says what to do. */
async function openFirst(links: readonly string[]): Promise<void> {
  for (const url of links) {
    try {
      await Linking.openURL(url);
      return;
    } catch {
      // Try the next one.
    }
  }
}

/**
 * The minimum-version block (A4, Task 11b D12). The root layout renders it in
 * place of the whole navigator, so nothing can be reached behind it.
 */
export function UpdateRequiredScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const links = storeLinks(Platform.OS);
  return (
    <Screen title={t('updateRequired.title')} banner={false}>
      <Text style={[styles.body, { color: colors.text }]}>{t('updateRequired.body')}</Text>
      {links.length === 0 ? (
        <Text style={[styles.body, { color: colors.muted }]}>{t('updateRequired.noStore')}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('updateRequired.openStore')}
          onPress={() => void openFirst(links)}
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
