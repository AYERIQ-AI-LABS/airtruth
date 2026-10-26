import { DISCLAIMER_EN, getAdvice, type Band, type Group } from '@airtruth/aqi';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';
import { GroupChips } from './GroupChips';

const ROWS = [
  ['mask', 'mask'],
  ['outdoors', 'outdoors'],
  ['indoors', 'indoors'],
  ['watch_for', 'watchFor'],
] as const;

/**
 * The sourced advice for a band and group (spec §10): Mask, Outdoors, Indoors and
 * Watch for, then "General guidance, not medical advice. Source: …".
 */
export function AdviceCard({
  band,
  group,
  onGroup,
  title,
}: {
  band: Band;
  group: Group;
  onGroup(group: Group): void;
  title: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const advice = getAdvice(band, group);
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.muted }]}>
        {title}
      </Text>
      <GroupChips selected={group} onSelect={onGroup} />
      {ROWS.map(([field, key]) => (
        <View key={field} style={styles.row}>
          <Text style={[styles.label, { color: colors.text }]}>{t(`now.advice.${key}`)}</Text>
          <Text style={[styles.body, { color: colors.text }]}>{advice[field]}</Text>
        </View>
      ))}
      <Text style={[styles.disclaimer, { color: colors.muted }]}>
        {`${DISCLAIMER_EN} ${t('now.advice.source', { source: advice.source })}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginTop: 8 },
  title: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', marginBottom: 8 },
  row: { marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21 },
  disclaimer: { fontSize: 12, marginTop: 4 },
});
