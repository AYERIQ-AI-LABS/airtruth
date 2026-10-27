import { BANDS } from '@airtruth/aqi';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { MAP_PARAMS, NO_READING_COLOR, type MapParam } from '../map/features';
import { BAND_COLORS, BAND_TEXT } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

/** From this font scale up the map's minimum height drops (Android's largest is 1.3 to 2). */
const LARGE_FONT = 1.3;

export interface MapOverlayProps {
  param: MapParam;
  onParam(p: MapParam): void;
  /** The map's text alternative (D14). */
  mapLabel: string;
  banner?: ReactNode;
  children: ReactNode;
}

/**
 * Everything around the map, the same for both engines (Task 16, D11): the parameter
 * chips, a notice, the map itself as one labelled element (its markers are not
 * reachable by a screen reader; Search and Places list them by name, D14), and the
 * legend below it, which names every band next to its colour and glyph (Q5).
 */
export function MapOverlay({ param, onParam, mapLabel, banner, children }: MapOverlayProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  // The screen does not scroll: at the largest fonts the map gives up height so the
  // chips and legend are never clipped (review pass 1, M3; #20).
  const { fontScale } = useWindowDimensions();
  const mapHeight = { minHeight: fontScale >= LARGE_FONT ? 140 : 240 };
  return (
    <View style={styles.root}>
      <View
        testID="map-params"
        accessibilityRole="radiogroup"
        accessibilityLabel={t('map.params')}
        style={styles.chips}
      >
        {MAP_PARAMS.map((p) => {
          const selected = p === param;
          const name = t(`pollutants.${p}.name`);
          return (
            <Pressable
              key={p}
              // One choice of four in the radiogroup above (round 2, N-b).
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ checked: selected }}
              onPress={() => onParam(p)}
              style={[
                styles.chip,
                selected
                  ? { backgroundColor: colors.text, borderColor: colors.text }
                  : { borderColor: colors.border },
              ]}
            >
              <Text style={[styles.chipText, { color: selected ? colors.bg : colors.muted }]}>
                {name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {banner}
      <View
        testID="map-area"
        accessible
        accessibilityLabel={mapLabel}
        accessibilityHint={t('map.hint')}
        style={[styles.map, mapHeight, { borderColor: colors.border }]}
      >
        {children}
      </View>
      <View testID="map-legend" style={styles.legend}>
        {/* One element per entry, named by its band: the swatch letter is for sight (N6). */}
        {BANDS.map(({ band }) => (
          <View
            key={band}
            testID={`legend-${band}`}
            accessible
            accessibilityLabel={t(`bands.${band}.name`)}
            style={styles.item}
          >
            <View
              testID="legend-swatch"
              style={[styles.swatch, { backgroundColor: BAND_COLORS[band] }]}
            >
              <Text
                testID="legend-glyph"
                maxFontSizeMultiplier={1}
                style={[styles.glyph, { color: BAND_TEXT[band] }]}
              >
                {t(`bands.${band}.glyph`)}
              </Text>
            </View>
            <Text style={[styles.label, { color: colors.text }]}>{t(`bands.${band}.name`)}</Text>
          </View>
        ))}
        <View accessible accessibilityLabel={t('map.legend.noReading')} style={styles.item}>
          <View style={[styles.swatch, { backgroundColor: NO_READING_COLOR }]} />
          <Text style={[styles.label, { color: colors.text }]}>{t('map.legend.noReading')}</Text>
        </View>
        <Text style={[styles.label, { color: colors.muted }]}>{t('map.legend.reference')}</Text>
        <Text style={[styles.label, { color: colors.muted }]}>{t('map.legend.sensor')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: 8, paddingTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: 14, fontWeight: '600' },
  map: { flex: 1, borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 12,
    rowGap: 4,
    paddingBottom: 8,
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 10, fontWeight: '800' },
  label: { fontSize: 13 },
});
