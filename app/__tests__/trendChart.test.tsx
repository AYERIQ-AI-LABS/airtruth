import '../src/i18n';

import { pointsFromRows, trendDay, type SeriesPoint } from '@airtruth/aqi';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { Dimensions, processColor, StyleSheet } from 'react-native';

import { labelGutter, TREND_PALETTE, TrendChart } from '../src/components/TrendChart';
import { TOKENS } from '../src/theme/tokens';
import { chartFrame, xOf } from '../src/trend/geometry';
import { DIP_NOW, dipDay, ist } from '../test/trendFixtures';

const WIDTH = 240;
/** Jest's React Native mock reports a font scale (2); the chart's gutter follows it. */
const FONT_SCALE = Dimensions.get('window').fontScale;
const HEIGHT = 140;

afterEach(() => {
  jest.restoreAllMocks();
});

const fixture = () => {
  const data = dipDay();
  return trendDay(pointsFromRows(data.meta.columns, data.data), DIP_NOW);
};

async function renderChart(
  points: readonly SeriesPoint[] = fixture().points,
  window = fixture().window,
) {
  await render(<TrendChart points={points} window={window} now={DIP_NOW} />);
  const chart = screen.getByTestId('trend-chart');
  await act(async () => {
    fireEvent(chart, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: 0 } },
    });
  });
  return chart;
}

const colorOf = (el: { props: { stroke?: { payload?: number } } }) => el.props.stroke?.payload;

describe('TrendChart', () => {
  test.each(['dark', 'light'] as const)('the %s palette follows the plan', async (scheme) => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
    expect(TREND_PALETTE.dark.line).toBe('#ff6b6b');
    expect(TREND_PALETTE.light.line).toBe('#d61f1f');
    expect(TREND_PALETTE.dark.windowOpacity).toBeCloseTo(0.1);
    expect(TREND_PALETTE.light.windowOpacity).toBeCloseTo(0.13);
    await renderChart();
    expect(colorOf(screen.getByTestId('trend-line-0'))).toBe(
      processColor(TREND_PALETTE[scheme].line),
    );
    const rect = screen.getByTestId('trend-window');
    expect(rect.props.fillOpacity).toBeCloseTo(TREND_PALETTE[scheme].windowOpacity);
  });

  test('the best window is shaded from its start to its end', async () => {
    await renderChart();
    const frame = chartFrame(fixture().points, DIP_NOW, WIDTH, HEIGHT, labelGutter(FONT_SCALE));
    const rect = screen.getByTestId('trend-window');
    const x0 = xOf(frame, ist('13:00'));
    const x1 = xOf(frame, ist('16:00'));
    expect(rect.props.x).toBeCloseTo(x0, 1);
    expect(rect.props.width).toBeCloseTo(x1 - x0, 1);
  });

  test('no window, no shading', async () => {
    await renderChart(fixture().points, null);
    expect(screen.queryByTestId('trend-window')).toBeNull();
  });

  test('one line per run of readings: an outage splits it', async () => {
    const pts = fixture().points.filter(
      (p) => p.t.getTime() < ist('08:00').getTime() || p.t.getTime() > ist('09:00').getTime(),
    );
    await renderChart(pts, null);
    expect(screen.getByTestId('trend-line-0')).toBeTruthy();
    expect(screen.getByTestId('trend-line-1')).toBeTruthy();
    expect(screen.queryByTestId('trend-line-2')).toBeNull();
  });

  test('x labels at 6-hour steps and "now"', async () => {
    await renderChart();
    // now is 23:50 IST: 18, 12 and 6 hours before 23:00
    // Hidden from screen readers, which get the readings from the chart itself.
    for (const label of ['5 am', '11 am', '5 pm', 'now']) {
      expect(screen.getByText(label, { includeHiddenElements: true })).toBeOnTheScreen();
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  test('touching picks the nearest reading and shows its time and AQI; it stays after release', async () => {
    const chart = await renderChart();
    const frame = chartFrame(fixture().points, DIP_NOW, WIDTH, HEIGHT, labelGutter(FONT_SCALE));
    expect(screen.queryByTestId('trend-marker')).toBeNull();
    await act(async () => {
      fireEvent(chart, 'responderGrant', {
        nativeEvent: { locationX: xOf(frame, ist('14:02')) },
      });
    });
    expect(screen.getByText('2 pm · 149')).toBeOnTheScreen();
    expect(screen.getByTestId('trend-marker')).toBeTruthy();
    await act(async () => {
      fireEvent(chart, 'responderMove', {
        nativeEvent: { locationX: xOf(frame, ist('07:00')) },
      });
    });
    expect(screen.getByText('7 am · 350')).toBeOnTheScreen();
    await act(async () => {
      fireEvent(chart, 'responderRelease', { nativeEvent: {} });
    });
    expect(screen.getByText('7 am · 350')).toBeOnTheScreen();
  });

  test('a capped reading scrubs as "500+"', async () => {
    const pts = pointsFromRows(
      ['timestamp_ist', 'pm25'],
      [
        ['2026-10-23T12:00:00+05:30', 900],
        ['2026-10-23T12:15:00+05:30', 40],
      ],
    );
    const chart = await renderChart(pts, null);
    const frame = chartFrame(pts, DIP_NOW, WIDTH, HEIGHT, labelGutter(FONT_SCALE));
    await act(async () => {
      fireEvent(chart, 'responderGrant', { nativeEvent: { locationX: xOf(frame, ist('12:00')) } });
    });
    expect(screen.getByText('12 pm · 500+')).toBeOnTheScreen();
  });

  test('a screen reader steps through readings; the value names the band', async () => {
    const chart = await renderChart();
    expect(chart.props.accessibilityRole).toBe('adjustable');
    expect(chart.props.accessibilityLabel).toBe('AQI over the last 24 hours');
    expect(chart.props.accessibilityValue.text).toBe(
      '96 readings. Swipe up or down to step through them.',
    );
    await act(async () => {
      fireEvent(chart, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    });
    // The first step goes to the latest reading
    expect(screen.getByTestId('trend-chart').props.accessibilityValue.text).toBe(
      '11:45 pm, AQI 350, Very Poor, partial',
    );
    await act(async () => {
      fireEvent(chart, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    });
    expect(screen.getByTestId('trend-chart').props.accessibilityValue.text).toBe(
      '11:30 pm, AQI 350, Very Poor, partial',
    );
  });

  test('threshold lines are labelled with the band above them', async () => {
    await renderChart();
    // The fixture spans 149 to 350: 100 to 400, lines at 200 and 300
    expect(screen.getByTestId('trend-threshold-200')).toBeTruthy();
    expect(screen.getByTestId('trend-threshold-300')).toBeTruthy();
    expect(screen.queryByTestId('trend-threshold-400')).toBeNull();
  });
});

describe('TrendChart review fixes', () => {
  async function mount(points: readonly SeriesPoint[]) {
    const view = await render(<TrendChart points={points} window={null} now={DIP_NOW} />);
    await act(async () => {
      fireEvent(screen.getByTestId('trend-chart'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: 0 } },
      });
    });
    return view;
  }
  const scrubTo = async (points: readonly SeriesPoint[], at: Date) => {
    const frame = chartFrame(points, DIP_NOW, WIDTH, HEIGHT, labelGutter(FONT_SCALE));
    await act(async () => {
      fireEvent(screen.getByTestId('trend-chart'), 'responderGrant', {
        nativeEvent: { locationX: xOf(frame, at) },
      });
    });
  };

  test('item 2: the selection follows the reading, not its index, when the points are re-cut', async () => {
    const points = fixture().points;
    const view = await mount(points);
    await scrubTo(points, ist('14:00'));
    expect(screen.getByText('2 pm · 149')).toBeOnTheScreen();
    // A minute tick drops the oldest reading: every index shifts by one.
    await view.rerender(<TrendChart points={points.slice(1)} window={null} now={DIP_NOW} />);
    expect(screen.getByText('2 pm · 149')).toBeOnTheScreen();
  });

  test('item 2: the selection clears when its reading is gone', async () => {
    const points = fixture().points;
    const view = await mount(points);
    await scrubTo(points, ist('00:00'));
    expect(screen.getByText('12 am · 350')).toBeOnTheScreen();
    await view.rerender(<TrendChart points={points.slice(1)} window={null} now={DIP_NOW} />);
    expect(screen.queryByText('12 am · 350')).toBeNull();
    expect(screen.queryByTestId('trend-marker')).toBeNull();
  });

  test.each(['dark', 'light'] as const)(
    'item 9: %s marker and thresholds use the theme tokens; the palette keeps only plan colours',
    async (scheme) => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
      expect(Object.keys(TREND_PALETTE[scheme]).sort()).toEqual(
        ['fill', 'fillOpacity', 'line', 'window', 'windowOpacity'].sort(),
      );
      const points = fixture().points;
      await mount(points);
      await scrubTo(points, ist('14:00'));
      const marker = screen.getByTestId('trend-marker');
      expect(marker.props.fill?.payload).toBe(processColor(TOKENS[scheme].text));
      expect(colorOf(screen.getByTestId('trend-threshold-200'))).toBe(
        processColor(TOKENS[scheme].muted),
      );
    },
  );

  test('labels sit in a left gutter, so they never cover the line or the marker (review 2, item 2)', async () => {
    const points = fixture().points;
    await mount(points);
    const gutter = labelGutter(FONT_SCALE);
    for (const label of ['Poor', 'V. Poor']) {
      const style = StyleSheet.flatten(
        screen.getByText(label, { includeHiddenElements: true }).props.style,
      );
      expect(style.left + style.width).toBeLessThanOrEqual(gutter);
    }
    const xs = (screen.getByTestId('trend-line-0').props.d as string)
      .match(/[ML](-?[\d.]+),/g)!
      .map((m) => Number(m.slice(1, -1)));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(gutter);
    await scrubTo(points, ist('00:00'));
    expect(screen.getByTestId('trend-marker').props.cx).toBeGreaterThanOrEqual(gutter);
  });

  test('overlapping low labels are skipped, their dashed lines kept (review 2, item 4)', async () => {
    const pts = pointsFromRows(
      ['timestamp_ist', 'pm25'],
      [
        ['2026-10-23T10:00:00+05:30', 10],
        ['2026-10-23T10:15:00+05:30', 400],
      ],
    );
    await mount(pts);
    // 0..500 on a 140-high plot: the five lines are ~13-26 apart
    for (const aqi of [50, 100, 200, 300, 400]) {
      expect(screen.getByTestId(`trend-threshold-${aqi}`)).toBeTruthy();
    }
    const labels = within(
      screen.getByTestId('trend-threshold-labels', { includeHiddenElements: true }),
    ).queryAllByText(/.+/, { includeHiddenElements: true });
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.length).toBeLessThan(5);
    // the kept labels are at least a label's height apart at Jest's font scale
    const bottoms = labels
      .map((l) => StyleSheet.flatten(l.props.style) as { bottom: number })
      .map((st) => st.bottom)
      .sort((a, b) => a - b);
    for (let k = 1; k < bottoms.length; k += 1) {
      expect(bottoms[k]! - bottoms[k - 1]!).toBeGreaterThanOrEqual(Math.ceil(13 * FONT_SCALE) + 2);
    }
  });

  test('item 8: threshold labels are RN Text, so they scale with the OS font', async () => {
    await mount(fixture().points);
    for (const label of ['Poor', 'V. Poor']) {
      const el = screen.getByText(label, { includeHiddenElements: true });
      expect(el.props.allowFontScaling).not.toBe(false);
      expect(StyleSheet.flatten(el.props.style).position).toBe('absolute');
    }
  });

  test('item 5: axis and threshold labels are hidden from TalkBack and VoiceOver', async () => {
    await mount(fixture().points);
    for (const id of ['trend-axis', 'trend-threshold-labels']) {
      const el = screen.getByTestId(id, { includeHiddenElements: true });
      expect(el.props.importantForAccessibility).toBe('no-hide-descendants');
      expect(el.props.accessibilityElementsHidden).toBe(true);
    }
  });

  test('the SVG never takes the touch, so the plot View always does', async () => {
    await mount(fixture().points);
    expect(screen.getByTestId('trend-svg').props.pointerEvents).toBe('none');
  });
});
