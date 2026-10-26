import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';

/** The Now layout in grey while the first data loads; no spinner (spec §7.1). */
export function Skeleton() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const block = { backgroundColor: colors.skeleton };
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('now.loading')}>
      <View style={[styles.line, styles.title, block]} />
      <View style={[styles.line, styles.subtitle, block]} />
      <View style={[styles.aqi, block]} />
      <View style={[styles.card, block]} />
      <View style={styles.tiles}>
        <View style={[styles.tile, block]} />
        <View style={[styles.tile, block]} />
        <View style={[styles.tile, block]} />
      </View>
      <Text style={[styles.text, { color: colors.muted }]}>{t('now.loading')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { height: 14, borderRadius: 7, marginTop: 8 },
  title: { width: '55%' },
  subtitle: { width: '80%', height: 10 },
  aqi: { height: 110, borderRadius: 18, marginTop: 12 },
  card: { height: 160, borderRadius: 14, marginTop: 8 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 8 },
  tile: { flex: 1, height: 52, borderRadius: 14 },
  text: { textAlign: 'center', fontSize: 14, marginTop: 16 },
});
