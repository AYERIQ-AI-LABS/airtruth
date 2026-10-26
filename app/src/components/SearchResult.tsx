import type { AqiResult } from '@airtruth/aqi';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme/useTheme';
import { BandSquare } from './PlaceRow';

export interface SearchResultProps {
  title: string;
  /** "CPCB · reference station", "38 reporting monitors", "No current reading". */
  subtitle: string;
  aqi: AqiResult | null;
  label: string;
  onPress(): void;
}

/**
 * One Search result, a city or a station, with its band square on the right as
 * in the mockup (Task 15, D5, D6). The square carries the glyph; the band name is
 * in the label, which the screen builds.
 */
export function SearchResult({ title, subtitle, aqi, label, onPress }: SearchResultProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.row, { borderBottomColor: colors.border }]}
    >
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text>
      </View>
      <BandSquare aqi={aqi} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  title: { fontSize: 15, fontWeight: '600' },
  subtitle: { fontSize: 13 },
});
