import type { AqiResult } from '@airtruth/aqi';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { BAND_COLORS, BAND_TEXT, dimmedFill } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { BandBar } from './BandBar';

export interface AqiBlockProps {
  aqi: AqiResult;
  /** "PM2.5 leads · tap for scale", "as of 5:10 am" or a city's range. */
  meta: string;
  /** The whole block's screen-reader label (Task 14, D20). */
  label: string;
  onPress(): void;
  /** A refresh failed: a band tint with a band border and the theme's text (D8). */
  dimmed?: boolean;
}

/**
 * The AQI on its CPCB band colour, with the band named in text, "500+" when capped
 * and "partial" when incomplete (.claude/rules/app.md). One button: it opens the
 * explainer.
 */
export function AqiBlock({ aqi, meta, label, onPress, dimmed = false }: AqiBlockProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const fill = dimmed
    ? {
        backgroundColor: dimmedFill(aqi.band, colors.surface),
        borderColor: BAND_COLORS[aqi.band],
        borderWidth: 2,
      }
    : { backgroundColor: BAND_COLORS[aqi.band] };
  const ink = { color: dimmed ? colors.text : BAND_TEXT[aqi.band] };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('now.aqi.hint')}
      onPress={onPress}
      style={[styles.block, fill]}
    >
      <View style={styles.row}>
        <Text style={[styles.number, ink]}>
          {aqi.capped ? t('now.aqi.capped') : String(aqi.aqi)}
        </Text>
        <View style={styles.text}>
          <Text style={[styles.band, ink]}>{t(`bands.${aqi.band}.name`)}</Text>
          <Text style={[styles.meta, ink]}>{meta}</Text>
          {aqi.complete ? null : (
            <Text style={[styles.meta, styles.partial, ink]}>{t('now.aqi.partial')}</Text>
          )}
        </View>
      </View>
      <BandBar aqi={aqi.aqi} band={aqi.band} outline={ink.color} />
    </Pressable>
  );
}

/** The block's place when there is no value: "No reading", never 0 or Good (D23). */
export function AqiBlockEmpty({ title, detail }: { title: string; detail: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.block,
        styles.empty,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text }]}>
        {title}
      </Text>
      <Text style={[styles.detail, { color: colors.muted }]}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  number: { fontSize: 52, fontWeight: '800', letterSpacing: -1.5 },
  text: { flex: 1 },
  band: { fontSize: 20, fontWeight: '700' },
  meta: { fontSize: 13, marginTop: 2 },
  partial: { fontWeight: '700' },
  empty: { borderWidth: 1 },
  emptyTitle: { fontSize: 22, fontWeight: '700' },
  detail: { fontSize: 14, marginTop: 4 },
});
