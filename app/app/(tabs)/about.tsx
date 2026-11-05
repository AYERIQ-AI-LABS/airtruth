import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useProviders } from '../../src/api/queries';
import { Card } from '../../src/components/Card';
import { LinkChip, openLink } from '../../src/components/LinkChip';
import { Screen } from '../../src/components/Screen';
import {
  DATA_LICENCE_URL,
  HOST_URL,
  LICENCE_URL,
  PRIVACY_URL,
  REPO_URL,
  reportProblemUrl,
  TERMS_URL,
} from '../../src/links';
import { APP_VERSION } from '../../src/platform/constants';
import { useTheme } from '../../src/theme/useTheme';

/** The cards with external links. */
type CardKey = 'data' | 'privacy' | 'made' | 'help';

/**
 * About (spec §7.6, Task 21): attribution first, then how the number is made, then
 * who made the app. The networks come live from OAQ, with the bundled list as the
 * fallback (Task 11).
 */
export default function AboutScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { providers } = useProviders();
  // Which card's link failed: its message shows in that card, where the user tapped,
  // since the lower cards are reached by scrolling (final review I6).
  const [failedIn, setFailedIn] = useState<CardKey | null>(null);
  const open = (card: CardKey, url: string) => () => {
    setFailedIn(null);
    openLink(url, () => setFailedIn(card));
  };
  const body = [styles.body, { color: colors.text }];
  const failure = (card: CardKey): ReactNode =>
    failedIn === card ? (
      <Text accessibilityLiveRegion="polite" style={[styles.error, { color: colors.text }]}>
        {t('about.linkFailed')}
      </Text>
    ) : null;
  return (
    <Screen
      title={t('tabs.about')}
      subtitle={
        APP_VERSION ? t('about.subtitle', { version: APP_VERSION }) : t('about.subtitleNoVersion')
      }
      // Settings is reached from About too (spec §7.8; Task 21, D7).
      action={{
        icon: 'settings-outline',
        label: t('settings.open'),
        onPress: () => router.push('/settings'),
      }}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Card title={t('about.dataTitle')} testID="about-data">
          <Text style={body}>{t('about.dataBody')}</Text>
          {providers.map((p) => (
            <Text key={p.id} style={body}>
              {/* OAQ's provisional entry repeats its name as its attribution (#50). */}
              {p.attribution === p.name
                ? p.name
                : t('about.provider', { name: p.name, attribution: p.attribution })}
            </Text>
          ))}
          <View style={styles.chips}>
            <LinkChip label={t('about.dataLicence')} onPress={open('data', DATA_LICENCE_URL)} />
          </View>
          {failure('data')}
        </Card>
        <Card title={t('about.sensorsTitle')}>
          <Text style={body}>{t('about.sensorsBody')}</Text>
        </Card>
        <Card title={t('about.numberTitle')}>
          <Text style={body}>{t('about.numberBody')}</Text>
          <Text style={body}>{t('about.adviceSources')}</Text>
          <View style={styles.chips}>
            <LinkChip label={t('about.scale')} onPress={() => router.push('/explainer')} />
          </View>
        </Card>
        {/* The Play listing's privacy promise, shortened (Task 22 step 3, D5). */}
        <Card title={t('about.privacyTitle')} testID="about-privacy">
          <Text style={body}>{t('about.privacyBody')}</Text>
          <View style={styles.chips}>
            <LinkChip label={t('about.privacyPolicy')} onPress={open('privacy', PRIVACY_URL)} />
          </View>
          {failure('privacy')}
        </Card>
        <Card title={t('about.madeTitle')} testID="about-made">
          <Text style={body}>{t('about.madeBody')}</Text>
          <View style={styles.chips}>
            <LinkChip label={t('about.codeLicence')} onPress={open('made', LICENCE_URL)} />
            <LinkChip label={t('about.source')} onPress={open('made', REPO_URL)} />
            <LinkChip label={t('about.terms')} onPress={open('made', TERMS_URL)} />
            <LinkChip label={t('about.licences')} onPress={() => router.push('/licenses')} />
            <LinkChip
              label={t('about.report')}
              onPress={open('made', reportProblemUrl(APP_VERSION))}
            />
          </View>
          {failure('made')}
        </Card>
        <Card title={t('about.helpTitle')}>
          <Text style={body}>{t('about.helpBody')}</Text>
          <View style={styles.chips}>
            <LinkChip label={t('about.host')} onPress={open('help', HOST_URL)} />
          </View>
          {failure('help')}
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  body: { fontSize: 15, lineHeight: 21 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  error: { fontSize: 14, marginTop: 4 },
});
