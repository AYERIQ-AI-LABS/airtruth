import { Trans, useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Screen } from '../../src/components/Screen';
import { TrendChart } from '../../src/components/TrendChart';
import { useTrend, type TrendState } from '../../src/hooks/useTrend';
import type { Tokens } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/useTheme';
import { aqiText, averageText, formatTime, windowCopy } from '../../src/trend/copy';

/**
 * The Trend tab (Task 17): the last 24 hours of the place selected in Now, with the best
 * window and Peak, Low and Average. Pull to refresh refetches the history (#66).
 */
export default function TrendScreen() {
  const trend = useTrend();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const subtitle = trend.subject
    ? t('trend.subtitle', {
        place: trend.subject.place?.name ?? t('trend.yourLocation'),
        station: trend.subject.station.name,
      })
    : undefined;
  return (
    <Screen title={t('tabs.trend')} subtitle={subtitle}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        testID="trend-scroll"
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            testID="trend-refresh"
            refreshing={trend.refreshing}
            onRefresh={trend.refresh}
            tintColor={colors.muted}
            colors={[colors.text]}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        {trend.subject?.city ? (
          <Text style={[styles.note, { color: colors.muted }]}>
            {t('trend.cityNote', { city: trend.subject.city })}
          </Text>
        ) : null}
        <View style={[styles.card, cardColors(colors)]}>
          <TrendSegments colors={colors} />
          <TrendBody trend={trend} colors={colors} />
        </View>
        {trend.status === 'ready' ? <TrendDetails trend={trend} colors={colors} /> : null}
        {trend.status === 'ready' && trend.offline ? (
          <Text style={[styles.note, { color: colors.muted }]}>{t('trend.offline')}</Text>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const cardColors = (colors: Tokens) => ({
  backgroundColor: colors.surface,
  borderColor: colors.border,
});

/** `24 h` selected; `7 days` and `Month` disabled until 1.1 (D16). */
function TrendSegments({ colors }: { colors: Tokens }) {
  const { t } = useTranslation();
  const soon = t('trend.segments.soon');
  return (
    <View style={styles.segments}>
      <View
        accessible
        accessibilityRole="button"
        accessibilityState={{ selected: true }}
        style={[styles.segment, { backgroundColor: colors.text, borderColor: colors.text }]}
      >
        <Text style={[styles.segmentText, { color: colors.bg }]}>{t('trend.segments.day')}</Text>
      </View>
      {[t('trend.segments.week'), t('trend.segments.month')].map((label) => (
        <View
          key={label}
          accessible
          accessibilityRole="button"
          accessibilityState={{ disabled: true }}
          accessibilityHint={soon}
          style={[styles.segment, styles.disabled, { borderColor: colors.border }]}
        >
          <Text style={[styles.segmentText, { color: colors.muted }]}>{label}</Text>
        </View>
      ))}
      {/* Screen readers hear this as the disabled segments' hint (review item 5). */}
      <Text
        style={[styles.soon, { color: colors.muted }]}
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        {soon}
      </Text>
    </View>
  );
}

/** The chart, or why there is none (D10, D17). */
function TrendBody({ trend, colors }: { trend: TrendState; colors: Tokens }) {
  const { t } = useTranslation();
  switch (trend.status) {
    case 'loading':
      return (
        <ActivityIndicator
          accessibilityLabel={t('trend.loading')}
          color={colors.muted}
          style={styles.state}
        />
      );
    case 'error':
      return <Text style={[styles.state, { color: colors.muted }]}>{t('trend.error')}</Text>;
    case 'empty': {
      const reason = trend.reason ?? 'no_history';
      const copy = {
        no_history: t('trend.empty.no_history'),
        no_monitor: t('trend.empty.no_monitor'),
        no_location: t('trend.empty.no_location'),
      }[reason];
      return <Text style={[styles.state, { color: colors.muted }]}>{copy}</Text>;
    }
    case 'ready':
      return (
        <TrendChart
          // A new station is a new chart: no selection carries over (review item 2).
          key={trend.subject ? `${trend.subject.station.provider}:${trend.subject.station.id}` : ''}
          points={trend.points}
          window={trend.window}
          now={trend.now}
        />
      );
  }
}

/** The best-window card (hidden without a window), the tiles and the partial note. */
function TrendDetails({ trend, colors }: { trend: TrendState; colors: Tokens }) {
  const { t } = useTranslation();
  const { window, climb, summary, points, now } = trend;
  const copy = window ? windowCopy(window, climb, now, t) : null;
  const partial = points.some((p) => !p.complete);
  const peak = summary ? aqiText(summary.peak, t) : '';
  const peakTime = summary ? formatTime(summary.peak.t, t) : '';
  const low = summary ? aqiText(summary.low, t) : '';
  const lowTime = summary ? formatTime(summary.low.t, t) : '';
  const average = summary ? averageText(points, summary.mean, t) : '';
  return (
    <>
      {copy ? (
        <View testID="trend-window-card" style={[styles.card, cardColors(colors)]}>
          <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.text }]}>
            {copy.title}
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>
            <Trans
              i18nKey={copy.key}
              values={copy.values}
              components={{ b: <Text style={styles.bold} /> }}
            />
          </Text>
        </View>
      ) : null}
      {summary ? (
        <View style={styles.tiles}>
          <TrendTile
            id="peak"
            label={t('trend.tiles.peak')}
            value={peak}
            time={peakTime}
            a11y={t('trend.tiles.peakA11y', { aqi: peak, time: peakTime })}
            colors={colors}
          />
          <TrendTile
            id="low"
            label={t('trend.tiles.low')}
            value={low}
            time={lowTime}
            a11y={t('trend.tiles.lowA11y', { aqi: low, time: lowTime })}
            colors={colors}
          />
          <TrendTile
            id="average"
            label={t('trend.tiles.average')}
            value={average}
            a11y={t('trend.tiles.averageA11y', { aqi: average })}
            colors={colors}
          />
        </View>
      ) : null}
      {partial ? (
        <Text style={[styles.note, { color: colors.muted }]}>{t('trend.partial')}</Text>
      ) : null}
    </>
  );
}

/** Trend's own tile; Task 14's shared Tiles can replace it once both have merged. */
function TrendTile({
  id,
  label,
  value,
  time,
  a11y,
  colors,
}: {
  id: string;
  label: string;
  value: string;
  /** The reading's time, on its own smaller line under the number (device check). */
  time?: string;
  /** Read as one element: "Peak AQI 412 at 7 am" (review item 4). */
  a11y: string;
  colors: Tokens;
}) {
  return (
    <View
      testID={`trend-tile-${id}`}
      accessible
      accessibilityLabel={a11y}
      style={[styles.card, styles.tile, cardColors(colors)]}
    >
      <Text style={[styles.tileLabel, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.tileValue, { color: colors.text }]}>{value}</Text>
      {time ? <Text style={[styles.tileTime, { color: colors.muted }]}>{time}</Text> : null}
    </View>
  );
}

// No fixed heights on text containers, so everything grows with the OS font size.
const styles = StyleSheet.create({
  content: { paddingTop: 12, paddingBottom: 24, gap: 10 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12 },
  segments: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  segment: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  segmentText: { fontSize: 13 },
  disabled: { opacity: 0.4 },
  soon: { fontSize: 12 },
  state: { paddingVertical: 32, textAlign: 'center', fontSize: 15 },
  cardTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  body: { fontSize: 14, lineHeight: 20 },
  bold: { fontWeight: '700' },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1 },
  tileLabel: { fontSize: 12 },
  tileValue: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  tileTime: { fontSize: 12 },
  note: { fontSize: 13 },
});
