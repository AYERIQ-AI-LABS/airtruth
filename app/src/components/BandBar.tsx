import { BANDS, type Band } from '@airtruth/aqi';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { BAND_COLORS, BAND_TEXT } from '../theme/tokens';

const SCALE_MAX = 500;

// Each segment's share of 0–500: Good and Satisfactory 50 each, the rest 100.
const SEGMENTS = BANDS.map((b, i) => ({
  band: b.band,
  style: { flex: b.max - (i === 0 ? 0 : (BANDS[i - 1]?.max ?? 0)), backgroundColor: b.color },
}));

/**
 * The six-band colour bar with a marker at the AQI. The marker carries the band's
 * glyph, so the position reads without colour (Q5, Task 14 D4). Every segment has an
 * `outline` in the block's text colour: on the AQI block the current band's segment
 * is the block's own colour and vanished without one (device check, 26 October).
 */
export function BandBar({ aqi, band, outline }: { aqi: number; band: Band; outline: string }) {
  const { t } = useTranslation();
  const position = { left: `${(Math.min(Math.max(aqi, 0), SCALE_MAX) / SCALE_MAX) * 100}%` };
  const marker = { backgroundColor: BAND_COLORS[band], borderColor: BAND_TEXT[band] };
  const glyph = { color: BAND_TEXT[band] };
  const stroke = { borderColor: outline };
  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        {SEGMENTS.map((s) => (
          <View key={s.band} testID="band-segment" style={[s.style, styles.segment, stroke]} />
        ))}
      </View>
      <View
        accessible
        accessibilityLabel={t('now.aqi.marker', { band: t(`bands.${band}.name`) })}
        style={[styles.marker, marker, position]}
      >
        {/* Decorative: the label names the band, and the marker is a fixed 18 × 18. */}
        <Text maxFontSizeMultiplier={1} style={[styles.glyph, glyph]}>
          {t(`bands.${band}.glyph`)}
        </Text>
      </View>
    </View>
  );
}

const MARKER = 18;

const styles = StyleSheet.create({
  wrap: { marginTop: 12, marginHorizontal: MARKER / 2, height: MARKER, justifyContent: 'center' },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden' },
  segment: { borderWidth: 1 },
  marker: {
    position: 'absolute',
    width: MARKER,
    height: MARKER,
    marginLeft: -MARKER / 2,
    borderRadius: MARKER / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 10, fontWeight: '800' },
});
