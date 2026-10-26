import type { BestWindow, SeriesPoint } from '@airtruth/aqi';
import { bandFor } from '@airtruth/aqi';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import type { ThemeName } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { aqiText, bandName, formatTime, shortBandName } from '../trend/copy';
import {
  chartFrame,
  linePaths,
  nearestIndex,
  thresholds,
  ticks,
  xOf,
  yOf,
} from '../trend/geometry';

/**
 * The chart's colours (master plan § Task 17, approved mockup). One line colour: colour
 * carries no meaning here, since thresholds are labelled and the scrub names the band (D11).
 */
export const TREND_PALETTE: Readonly<
  Record<
    ThemeName,
    {
      line: string;
      fill: string;
      fillOpacity: number;
      window: string;
      windowOpacity: number;
      marker: string;
      threshold: string;
    }
  >
> = {
  dark: {
    line: '#ff6b6b',
    fill: '#e02424',
    fillOpacity: 0.45,
    window: '#7cc24a',
    windowOpacity: 0.1,
    marker: '#ffffff',
    threshold: '#9aa0ad',
  },
  light: {
    line: '#d61f1f',
    fill: '#e02424',
    fillOpacity: 0.35,
    window: '#7cc24a',
    windowOpacity: 0.13,
    marker: '#111318',
    threshold: '#5f6673',
  },
};

/** The plot's height. Text sits outside the SVG, so it still scales with the OS font. */
const CHART_HEIGHT = 140;
const GRADIENT_ID = 'trendFill';

export interface TrendChartProps {
  /** `trendDay` points: sorted, the last 24 hours. */
  points: readonly SeriesPoint[];
  window: BestWindow | null;
  /** The x axis ends here; the screen's minute clock. */
  now: Date;
}

/**
 * The 24-hour AQI line with the best window shaded, band thresholds and touch-to-scrub
 * (Task 17, D12, D13). It draws what `trendDay` computed and derives no AQI or window.
 */
export function TrendChart({ points, window, now }: TrendChartProps) {
  const { name, colors } = useTheme();
  const { t } = useTranslation();
  const palette = TREND_PALETTE[name];
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);

  const frame = useMemo(() => chartFrame(points, now, width, CHART_HEIGHT), [points, now, width]);
  const paths = useMemo(() => linePaths(frame, points), [frame, points]);
  const lines = useMemo(() => thresholds(frame), [frame]);
  const tickTimes = useMemo(() => ticks(now), [now]);

  // A new data set can be shorter than the old selection.
  const index = selected !== null && selected < points.length ? selected : null;
  const point = index !== null ? points[index] : undefined;

  const pick = (e: GestureResponderEvent) => {
    const i = nearestIndex(frame, points, e.nativeEvent.locationX);
    if (i >= 0) setSelected(i);
  };

  const onAccessibilityAction = (e: AccessibilityActionEvent) => {
    if (points.length === 0) return;
    const last = points.length - 1;
    const step = e.nativeEvent.actionName === 'increment' ? 1 : -1;
    // From no selection, either action starts at the latest reading.
    setSelected(index === null ? last : Math.min(Math.max(index + step, 0), last));
  };

  const reading = (p: SeriesPoint) =>
    t('trend.chart.reading', { time: formatTime(p.t, t), aqi: aqiText(p, t) });
  const readingA11y = (p: SeriesPoint) => {
    const text = t('trend.chart.readingA11y', {
      time: formatTime(p.t, t),
      aqi: aqiText(p, t),
      band: bandName(bandFor(p.aqi), t),
    });
    return p.complete ? text : t('trend.chart.partialA11y', { reading: text });
  };

  const markerX = point ? xOf(frame, point.t) : 0;
  const markerY = point ? yOf(frame, point.aqi) : 0;
  // The readout sits on the side of the marker away from the nearer edge.
  const readoutSide = markerX > width / 2 ? { right: width - markerX + 6 } : { left: markerX + 6 };

  return (
    <View>
      <View
        testID="trend-chart"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('trend.chart.label')}
        accessibilityHint={t('trend.chart.hint')}
        accessibilityValue={{
          text: point ? readingA11y(point) : t('trend.chart.idleA11y', { count: points.length }),
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAccessibilityAction}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        // A vertical scroll of the screen may take the touch over.
        onResponderTerminationRequest={() => true}
        onResponderGrant={pick}
        onResponderMove={pick}
        style={styles.plot}
      >
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            <Defs>
              <LinearGradient id={GRADIENT_ID} x1="0" x2="0" y1="0" y2="1">
                <Stop offset="0" stopColor={palette.fill} stopOpacity={palette.fillOpacity} />
                <Stop offset="1" stopColor={palette.fill} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {lines.map((line) => (
              <Line
                key={line.aqi}
                testID={`trend-threshold-${line.aqi}`}
                x1={0}
                x2={width}
                y1={line.y}
                y2={line.y}
                stroke={palette.threshold}
                strokeOpacity={0.35}
                strokeDasharray="3 3"
              />
            ))}
            {lines.map((line) => (
              <SvgText
                key={`label-${line.aqi}`}
                x={2}
                y={line.y - 3}
                fontSize={10}
                fill={palette.threshold}
              >
                {shortBandName(line.band, t)}
              </SvgText>
            ))}
            {window ? (
              <Rect
                testID="trend-window"
                x={xOf(frame, window.start)}
                y={0}
                width={Math.max(xOf(frame, window.end) - xOf(frame, window.start), 1)}
                height={CHART_HEIGHT}
                fill={palette.window}
                fillOpacity={palette.windowOpacity}
              />
            ) : null}
            {paths.map((p, i) =>
              p.dot ? (
                <Circle
                  key={`dot-${i}`}
                  testID={`trend-dot-${i}`}
                  cx={p.dot.x}
                  cy={p.dot.y}
                  r={2.5}
                  fill={palette.line}
                />
              ) : (
                <Path key={`area-${i}`} d={p.area} fill={`url(#${GRADIENT_ID})`} />
              ),
            )}
            {paths.map((p, i) =>
              p.dot ? null : (
                <Path
                  key={`line-${i}`}
                  testID={`trend-line-${i}`}
                  d={p.line}
                  fill="none"
                  stroke={palette.line}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ),
            )}
            {point ? (
              <Circle testID="trend-marker" cx={markerX} cy={markerY} r={4} fill={palette.marker} />
            ) : null}
          </Svg>
        ) : null}
        {point ? (
          <View pointerEvents="none" style={[styles.readout, readoutSide]}>
            <Text style={[styles.readoutText, { color: colors.text }]}>{reading(point)}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.axis} importantForAccessibility="no-hide-descendants">
        {width > 0
          ? tickTimes.map((tick) => (
              <Text
                key={tick.getTime()}
                style={[styles.tick, { left: xOf(frame, tick) - 30, color: colors.muted }]}
              >
                {formatTime(tick, t)}
              </Text>
            ))
          : null}
        <Text style={[styles.now, { color: colors.muted }]}>{t('trend.chart.now')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { height: CHART_HEIGHT },
  readout: { position: 'absolute', top: 0 },
  readoutText: { fontSize: 12, fontWeight: '600' },
  // The axis grows with the font; labels are centred under their tick.
  axis: { minHeight: 18, marginTop: 2 },
  tick: { position: 'absolute', width: 60, textAlign: 'center', fontSize: 11 },
  now: { alignSelf: 'flex-end', fontSize: 11 },
});
