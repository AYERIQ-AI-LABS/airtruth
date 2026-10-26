import type { AqiResult } from '@airtruth/aqi';
import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { BAND_COLORS, BAND_TEXT } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

export interface PlaceRowProps {
  name: string;
  /** "Poor · 96 km away · 11 min ago": the band in text next to its colour. */
  detail: string;
  aqi: AqiResult | null;
  label: string;
  onPress(): void;
  /** Shown at the row's end, such as the Places bell (Task 15, D11). */
  trailing?: ReactNode;
  /** Screen-reader actions, such as Places' Move up, Move down and Delete (Task 15, D10). */
  accessibilityActions?: readonly AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  /** The row Now shows. */
  selected?: boolean;
}

/** The band square alone: the AQI and the glyph on the band colour, neutral without an AQI. */
export function BandSquare({ aqi }: { aqi: AqiResult | null }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const square = aqi
    ? { backgroundColor: BAND_COLORS[aqi.band] }
    : { backgroundColor: colors.surface2 };
  const ink = { color: aqi ? BAND_TEXT[aqi.band] : colors.muted };
  return (
    <View testID="place-square" style={[styles.square, square]}>
      <Text style={[styles.number, ink]}>
        {aqi ? (aqi.capped ? t('now.aqi.capped') : String(aqi.aqi)) : t('now.tiles.none')}
      </Text>
      {aqi ? <Text style={[styles.glyph, ink]}>{t(`bands.${aqi.band}.glyph`)}</Text> : null}
    </View>
  );
}

/**
 * A place with its band square: the AQI and the band glyph on the band colour, so
 * the square reads without colour (Q5, Task 14 D4). Places (Task 15) reuses it.
 */
export function PlaceRow({
  name,
  detail,
  aqi,
  label,
  onPress,
  trailing,
  accessibilityActions,
  onAccessibilityAction,
  selected,
}: PlaceRowProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      onPress={onPress}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <BandSquare aqi={aqi} />
      <View style={styles.text}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
          {name}
        </Text>
        <Text style={[styles.detail, { color: colors.muted }]}>{detail}</Text>
      </View>
      {trailing}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    marginTop: 8,
    minHeight: 44,
  },
  square: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  number: { fontSize: 15, fontWeight: '800' },
  glyph: { fontSize: 10, fontWeight: '800' },
  text: { flex: 1 },
  name: { fontSize: 15, fontWeight: '700' },
  detail: { fontSize: 13 },
});
