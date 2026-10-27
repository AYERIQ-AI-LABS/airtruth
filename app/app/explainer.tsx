import { BANDS, getAdvice, POLLUTANTS } from '@airtruth/aqi';
import { Stack } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BAND_COLORS, BAND_TEXT } from '../src/theme/tokens';
import { useTheme } from '../src/theme/useTheme';

const OTHERS = POLLUTANTS.filter((p) => p !== 'pm25');

/**
 * The AQI explainer (spec §7.9, Task 14 D17): the six CPCB bands with their ranges and
 * the sourced general health effect, what PM2.5 is, and why the number can differ
 * from CPCB's 24-hour figure (spec §9).
 */
export default function ExplainerScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const last = BANDS.length - 1;
  return (
    // The stack header handles the top inset, so no SafeAreaView here.
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen
        options={{ headerShown: true, presentation: 'modal', title: t('explainer.title') }}
      />
      <ScrollView
        testID="explainer-scroll"
        // Clear of the navigation bar, which shows the screen under it since Task 16 F2.
        contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
      >
        <Text style={[styles.subtitle, { color: colors.muted }]}>{t('explainer.subtitle')}</Text>
        {BANDS.map((b, i) => {
          const name = t(`bands.${b.band}.name`);
          const range = t(i === last ? 'explainer.rangeTop' : 'explainer.range', {
            min: b.min,
            max: b.max,
          });
          const meaning = getAdvice(b.band, 'general').effects;
          return (
            <View
              key={b.band}
              testID="band-row"
              accessible
              accessibilityLabel={t('explainer.rowLabel', { band: name, range, meaning })}
              style={[styles.row, { borderColor: colors.border }]}
            >
              <View
                testID="band-swatch"
                style={[styles.swatch, { backgroundColor: BAND_COLORS[b.band] }]}
              >
                <Text style={[styles.glyph, { color: BAND_TEXT[b.band] }]}>
                  {t(`bands.${b.band}.glyph`)}
                </Text>
              </View>
              <View style={styles.rowText}>
                <View style={styles.rowHead}>
                  <Text style={[styles.band, { color: colors.text }]}>{name}</Text>
                  <Text style={[styles.range, { color: colors.muted }]}>{range}</Text>
                </View>
                <Text style={[styles.meaning, { color: colors.muted }]}>{meaning}</Text>
              </View>
            </View>
          );
        })}
        <View
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.text }]}>
            {t('explainer.pm25Title')}
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>{t('explainer.pm25Body')}</Text>
        </View>
        <View
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.text }]}>
            {t('explainer.othersTitle')}
          </Text>
          {OTHERS.map((p) => (
            <Text key={p} style={[styles.body, { color: colors.text }]}>
              {t(`explainer.pollutants.${p}`)}
            </Text>
          ))}
        </View>
        <Text style={[styles.note, { color: colors.muted }]}>{t('explainer.note')}</Text>
        <Text style={[styles.note, { color: colors.muted }]}>{t('explainer.capped')}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 16 },
  subtitle: { fontSize: 14, marginTop: 8, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 15, fontWeight: '800' },
  rowText: { flex: 1 },
  rowHead: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  band: { fontSize: 16, fontWeight: '700' },
  range: { fontSize: 14 },
  meaning: { fontSize: 14, marginTop: 2 },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginTop: 12, gap: 6 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21 },
  note: { fontSize: 13, marginTop: 12 },
});
