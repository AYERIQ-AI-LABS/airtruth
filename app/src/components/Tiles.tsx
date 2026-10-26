import { POLLUTANTS, type Concentrations } from '@airtruth/aqi';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { concentrationText } from '../format';
import { useTheme } from '../theme/useTheme';

/** One small labelled value; also used for the trend tile. */
export function Tile({ name, value, label }: { name: string; value: string; label?: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View
      accessible
      testID="tile"
      accessibilityLabel={label ?? t('now.tiles.label', { name, value })}
      style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text style={[styles.name, { color: colors.muted }]}>{name}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

/**
 * The first two usable pollutants in POLLUTANTS order, so PM2.5 leads whenever
 * present (spec §7.1, Task 14 D13), then `extra` (the trend tile).
 */
export function Tiles({
  concentrations,
  extra,
}: {
  concentrations: Concentrations;
  extra: ReactNode;
}) {
  const { t } = useTranslation();
  const shown = POLLUTANTS.flatMap((p) => {
    const v = concentrations[p];
    return v == null ? [] : [{ p, v }];
  }).slice(0, 2);
  return (
    <View style={styles.row}>
      {shown.map(({ p, v }) => (
        <Tile key={p} name={t(`pollutants.${p}.name`)} value={concentrationText(t, p, v)} />
      ))}
      {extra}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  tile: { flex: 1, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  name: { fontSize: 12 },
  value: { fontSize: 16, fontWeight: '700' },
});
