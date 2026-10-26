import '../src/i18n';

import { pointsFromRows } from '@airtruth/aqi';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { StyleSheet } from 'react-native';

import TrendScreen from '../app/(tabs)/trend';
import type { Last24h } from '../src/api/schemas';
import {
  deriveTrend,
  useTrend,
  type TrendState,
  type TrendSubject,
  type TrendSubjectResult,
} from '../src/hooks/useTrend';
import { cityPlace, HOME, pointPlace, station } from '../test/stations';
import { DIP_NOW, dipDay, ist, last24h } from '../test/trendFixtures';

jest.mock('../src/hooks/useTrend', () => ({
  ...jest.requireActual('../src/hooks/useTrend'),
  useTrend: jest.fn(),
}));
const mockedTrend = jest.mocked(useTrend);

const crri = station({ id: '103', name: 'Lajpat Nagar' });
const home: TrendSubject = { place: pointPlace(HOME, 'Home'), station: crri, city: null };

function show(
  subject: TrendSubjectResult,
  data?: Last24h,
  over: Partial<TrendState> = {},
  status: 'pending' | 'error' | 'success' = data ? 'success' : 'pending',
) {
  const state: TrendState = {
    ...deriveTrend(subject, { status, data }, DIP_NOW),
    refreshing: false,
    refresh: jest.fn(),
    ...over,
  };
  mockedTrend.mockReturnValue(state);
  return state;
}
const of = (s: TrendSubject): TrendSubjectResult => ({ kind: 'subject', subject: s });

afterEach(() => {
  jest.clearAllMocks();
});

describe('Trend tab', () => {
  test('segments: 24 h selected; 7 days and Month disabled, "Coming in 1.1"', async () => {
    show(of(home), dipDay());
    await render(<TrendScreen />);
    expect(screen.getByRole('button', { name: '24 h', selected: true })).toBeOnTheScreen();
    for (const name of ['7 days', 'Month']) {
      const segment = screen.getByRole('button', { name, disabled: true });
      expect(segment.props.accessibilityHint).toBe('Coming in 1.1');
    }
    // Visible text; screen readers already hear it as each segment's hint (review item 5).
    const soon = screen.getByText('Coming in 1.1', { includeHiddenElements: true });
    expect(soon).toBeOnTheScreen();
    expect(soon.props.accessibilityElementsHidden).toBe(true);
    expect(screen.queryByText('Coming in 1.1')).toBeNull();
  });

  test('the subtitle names the place and the station', async () => {
    show(of(home), dipDay());
    await render(<TrendScreen />);
    expect(screen.getByRole('header', { name: 'Trend' })).toBeOnTheScreen();
    expect(screen.getByText('Home · Lajpat Nagar · last 24 hours')).toBeOnTheScreen();
  });

  test('the current location is "Your location"', async () => {
    show(of({ ...home, place: null }), dipDay());
    await render(<TrendScreen />);
    expect(screen.getByText('Your location · Lajpat Nagar · last 24 hours')).toBeOnTheScreen();
  });

  test('the 96-point fixture: the chart, the best window card and the tiles', async () => {
    show(of(home), dipDay());
    await render(<TrendScreen />);
    expect(screen.getByTestId('trend-chart')).toBeOnTheScreen();
    const card = screen.getByTestId('trend-window-card');
    expect(within(card).getByRole('header', { name: 'Best window today' })).toBeOnTheScreen();
    expect(
      within(card).getByText(
        '1 pm to 4 pm, when it dipped to Moderate. It climbs sharply after 4:15 pm. Plan outdoor time for early afternoon.',
      ),
    ).toBeOnTheScreen();
    expect(within(card).getByText('1 pm to 4 pm')).toHaveStyle({ fontWeight: '700' });
    const peak = screen.getByTestId('trend-tile-peak');
    expect(within(peak).getByText('Peak')).toBeOnTheScreen();
    // The number and its time on separate lines, so a narrow tile never breaks "6:45 / pm"
    // (device check); the time is the smaller line.
    expect(within(peak).getByText('350', { includeHiddenElements: true })).toBeOnTheScreen();
    const peakTime = within(peak).getByText('12 am', { includeHiddenElements: true });
    expect(StyleSheet.flatten(peakTime.props.style).fontSize).toBeLessThan(
      StyleSheet.flatten(within(peak).getByText('350', { includeHiddenElements: true }).props.style)
        .fontSize,
    );
    const low = screen.getByTestId('trend-tile-low');
    expect(within(low).getByText('149', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(within(low).getByText('1 pm', { includeHiddenElements: true })).toBeOnTheScreen();
    // (13 × 149 + 83 × 350) / 96 = 322.8
    expect(within(screen.getByTestId('trend-tile-average')).getByText('323')).toBeOnTheScreen();
  });

  test('a night window leaves out "Plan outdoor time" (owner, D5)', async () => {
    // Very Poor all day except a Moderate dip from 22:00 to 01:00 IST.
    const start = ist('09:00', '2026-10-23').getTime();
    const rows = Array.from({ length: 96 }, (_, i) => {
      const t = new Date(start + i * 15 * 60_000);
      const minutes = i * 15;
      const dip = minutes >= 13 * 60 && minutes <= 16 * 60;
      return [t, dip ? 75 : 185] as const;
    });
    mockedTrend.mockReturnValue({
      ...deriveTrend(
        of(home),
        { status: 'success', data: last24h(rows) },
        ist('08:50', '2026-10-24'),
      ),
      refreshing: false,
      refresh: jest.fn(),
    });
    await render(<TrendScreen />);
    const card = screen.getByTestId('trend-window-card');
    expect(
      within(card).getByText(
        '10 pm to 1 am, when it dipped to Moderate. It climbs sharply after 1:15 am.',
      ),
    ).toBeOnTheScreen();
    expect(within(card).queryByText(/Plan outdoor time/)).toBeNull();
  });

  test('each tile is one accessible element with a full label (review item 4)', async () => {
    show(of(home), dipDay());
    await render(<TrendScreen />);
    expect(screen.getByLabelText('Peak AQI 350 at 12 am')).toBe(
      screen.getByTestId('trend-tile-peak'),
    );
    expect(screen.getByLabelText('Lowest AQI 149 at 1 pm')).toBe(
      screen.getByTestId('trend-tile-low'),
    );
    expect(screen.getByLabelText('Average AQI 323')).toBe(screen.getByTestId('trend-tile-average'));
    expect(screen.getByTestId('trend-tile-peak').props.accessible).toBe(true);
  });

  test('a new station starts the chart with no selection (review item 2)', async () => {
    show(of(home), dipDay());
    const view = await render(<TrendScreen />);
    const chart = screen.getByTestId('trend-chart');
    await act(async () => {
      fireEvent(chart, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 240, height: 0 } },
      });
    });
    await act(async () => {
      fireEvent(chart, 'responderGrant', { nativeEvent: { locationX: 120 } });
    });
    expect(screen.getByTestId('trend-marker')).toBeTruthy();
    const other = station({ id: '104', name: 'Burari' });
    show(of({ ...home, station: other }), dipDay());
    await view.rerender(<TrendScreen />);
    expect(screen.queryByTestId('trend-marker')).toBeNull();
  });

  test('no window: the card is hidden, the chart and tiles stay', async () => {
    const short = last24h([
      [ist('22:00'), 75],
      [ist('22:15'), 80],
    ]);
    show(of(home), short);
    await render(<TrendScreen />);
    expect(screen.queryByTestId('trend-window-card')).toBeNull();
    expect(screen.getByTestId('trend-chart')).toBeOnTheScreen();
    expect(screen.getByTestId('trend-tile-peak')).toBeOnTheScreen();
  });

  test('an empty feed: "No history for this monitor yet", no chart', async () => {
    show(of(home), last24h([]));
    await render(<TrendScreen />);
    expect(screen.getByText('No history for this monitor yet')).toBeOnTheScreen();
    expect(screen.queryByTestId('trend-chart')).toBeNull();
    expect(screen.queryByTestId('trend-window-card')).toBeNull();
    // The subtitle still says which monitor has no history.
    expect(screen.getByText('Home · Lajpat Nagar · last 24 hours')).toBeOnTheScreen();
  });

  test.each([
    [
      'no_monitor',
      'No monitor is reporting for this place right now, so there is no trend to show.',
    ],
    ['no_location', 'Allow location on the Now tab, or pick a place, to see its trend.'],
  ] as const)('empty with %s has its own copy', async (reason, copy) => {
    show({ kind: 'empty', reason });
    await render(<TrendScreen />);
    expect(screen.getByText(copy)).toBeOnTheScreen();
    expect(screen.queryByTestId('trend-chart')).toBeNull();
  });

  test('loading shows a labelled spinner', async () => {
    show(of(home));
    await render(<TrendScreen />);
    expect(screen.getByLabelText('Loading the last 24 hours')).toBeOnTheScreen();
  });

  test('error says so and offers pull to refresh', async () => {
    show(of(home), undefined, {}, 'error');
    await render(<TrendScreen />);
    expect(
      screen.getByText('Could not load the last 24 hours. Pull down to try again.'),
    ).toBeOnTheScreen();
  });

  test('a failed refresh beside cached data keeps the trend and says so', async () => {
    show(of(home), dipDay(), {}, 'error');
    await render(<TrendScreen />);
    expect(
      screen.getByText('Could not refresh. Showing the history loaded earlier.'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('trend-chart')).toBeOnTheScreen();
  });

  test('empty history after a failed refresh says only that there is no history (review 2, item 3)', async () => {
    show(of(home), dipDay('2026-09-07'), {}, 'error');
    await render(<TrendScreen />);
    expect(screen.getByText('No history for this monitor yet')).toBeOnTheScreen();
    expect(screen.queryByText('Could not refresh. Showing the history loaded earlier.')).toBeNull();
  });

  test('a city place says the station is its highest', async () => {
    show(of({ place: cityPlace('Delhi', HOME), station: crri, city: 'Delhi' }), dipDay());
    await render(<TrendScreen />);
    expect(screen.getByText('Delhi · Lajpat Nagar · last 24 hours')).toBeOnTheScreen();
    expect(
      screen.getByText('Delhi has several monitors. This is the one with the highest AQI now.'),
    ).toBeOnTheScreen();
  });

  test('partial readings are labelled; a full day has no note', async () => {
    show(of(home), dipDay());
    const view = await render(<TrendScreen />);
    const note =
      'Some readings are partial: the monitor did not report enough pollutants for a full AQI.';
    // The fixture has PM2.5 only, so every reading is partial.
    expect(screen.getByText(note)).toBeOnTheScreen();
    const full: Last24h = {
      ...dipDay(),
      meta: { ...dipDay().meta, columns: ['timestamp_ist', 'pm25', 'pm10', 'no2'] },
      data: dipDay().data.map(([ts, pm]) => [ts, pm, 50, 20] as [string, ...number[]]),
    };
    expect(pointsFromRows(full.meta.columns, full.data).every((p) => p.complete)).toBe(true);
    show(of(home), full);
    await view.rerender(<TrendScreen />);
    expect(screen.queryByText(note)).toBeNull();
  });

  test('a capped peak reads "500+"', async () => {
    const rows = dipDay().data.map(
      ([ts, pm], i) => [ts, i === 28 ? 900 : pm] as [string, number | null],
    );
    show(of(home), { ...dipDay(), data: rows });
    await render(<TrendScreen />);
    expect(
      within(screen.getByTestId('trend-tile-peak')).getByText('500+', {
        includeHiddenElements: true,
      }),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('trend-tile-peak')).getByText('7 am', {
        includeHiddenElements: true,
      }),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Peak AQI 500+ at 7 am')).toBeOnTheScreen();
  });

  test('pull to refresh calls refresh and shows its spinner', async () => {
    const state = show(of(home), dipDay(), { refreshing: true });
    await render(<TrendScreen />);
    const scroll = screen.getByTestId('trend-scroll');
    const control = scroll.props.refreshControl as {
      props: { refreshing: boolean; onRefresh: () => void };
    };
    expect(control.props.refreshing).toBe(true);
    control.props.onRefresh();
    expect(state.refresh).toHaveBeenCalledTimes(1);
  });
});
