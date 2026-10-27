import type { AqiResult } from '@airtruth/aqi';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';

import { useNowReading, type NowState } from '../src/hooks/useNowReading';
import { captureView, copyText, shareImage } from '../src/platform/share';
import { useSettings } from '../src/store/settings';
import { HOME, station } from '../test/stations';

// Task 20: the share screen through the real router, with Now's reading and the
// native modules mocked. The route sits in the onboarded group (Task 18, D1).
beforeEach(() => useSettings.setState({ onboarded: true }));
jest.setTimeout(20_000);

jest.mock('../src/hooks/useNowReading', () => ({
  ...jest.requireActual('../src/hooks/useNowReading'),
  useNowReading: jest.fn(() => ({ kind: 'loading' })),
}));
jest.mock('../src/hooks/useNearest', () => ({
  ...jest.requireActual('../src/hooks/useNearest'),
  useStaleAlternative: () => null,
}));
jest.mock('../src/hooks/useLocation', () => ({
  useLocation: () => ({ refresh: jest.fn(), request: jest.fn(), status: 'granted' }),
}));
jest.mock('../src/hooks/useNow', () => ({
  useNow: () => new Date(Date.parse('2026-12-16T03:00:00Z')),
}));
jest.mock('../src/api/queries', () => ({
  ...jest.requireActual('../src/api/queries'),
  useAllStations: () => ({ refetch: jest.fn() }),
  useLast24h: () => ({ data: undefined }),
  useProviders: () => ({
    providers: jest.requireActual('../src/api/providers').BUNDLED_PROVIDERS,
    query: {},
  }),
}));
jest.mock('../src/platform/share', () => ({
  ...jest.requireActual('../src/platform/share'),
  captureView: jest.fn(),
  shareImage: jest.fn(),
  copyText: jest.fn(),
}));

const TEXT =
  'CRRI Mathura Road, Delhi: AQI 412 (Severe) at Wed 16 Dec, 7:40 am. Avoid outdoor physical activities. Shared via AirTruth, data by OAQ.';

function reading(over: Partial<AqiResult> = {}): NowState {
  return {
    kind: 'reading',
    place: null,
    station: station({
      name: 'CRRI Mathura Road',
      city: 'Delhi',
      provider: 'cpcb',
      last_seen: '2026-12-16T07:40:00+05:30',
    }),
    stationKind: 'reference',
    at: HOME,
    distanceKm: 1.8,
    aqi: {
      aqi: 412,
      band: 'severe',
      dominant: 'pm25',
      capped: false,
      complete: true,
      subIndices: {},
      ...over,
    },
    ageMinutes: 20,
    stale: false,
    offline: false,
    failedProviders: [],
    fetchedAt: 0,
  };
}

async function open(state: NowState = reading()) {
  jest.mocked(useNowReading).mockReturnValue(state);
  await renderRouter('./app', { initialUrl: '/share' });
}

/** The card reports its size, as onLayout does on a device. */
async function layOut() {
  await act(async () => {
    fireEvent(screen.getByTestId('share-card'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 240 } },
    });
  });
}

afterEach(() => {
  jest.clearAllMocks();
});

test('the card names the reading and carries the attribution', async () => {
  await open();
  expect(screen.getByText('CRRI Mathura Road, Delhi · Wed 16 Dec, 7:40 am')).toBeOnTheScreen();
  expect(screen.getByText('412')).toBeOnTheScreen();
  expect(screen.getByText('Severe')).toBeOnTheScreen();
  expect(screen.getByText('Avoid outdoor physical activities.')).toBeOnTheScreen();
  expect(screen.getByText('AirTruth · free on Google Play')).toBeOnTheScreen();
  expect(screen.getByText('Data: OAQ, CPCB')).toBeOnTheScreen();
  expect(screen.getByTestId('share-card').props.accessibilityLabel).toBe(TEXT);
});

test('a partial reading is labelled on the card', async () => {
  await open(reading({ complete: false }));
  expect(screen.getByText('Partial reading')).toBeOnTheScreen();
});

test('Share image captures the card at 2x and opens the share sheet', async () => {
  jest.mocked(captureView).mockResolvedValue('file:///card.png');
  jest.mocked(shareImage).mockResolvedValue(undefined);
  await open();
  await layOut();
  await fireEvent.press(screen.getByRole('button', { name: 'Share image' }));
  await waitFor(() =>
    expect(shareImage).toHaveBeenCalledWith('file:///card.png', 'Share this reading'),
  );
  expect(jest.mocked(captureView).mock.calls[0]?.[1]).toEqual({ width: 640, height: 480 });
});

test('a second tap while sharing does nothing', async () => {
  let finish: ((uri: string) => void) | undefined;
  jest.mocked(captureView).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  jest.mocked(shareImage).mockResolvedValue(undefined);
  await open();
  await layOut();
  const button = screen.getByRole('button', { name: 'Share image' });
  await fireEvent.press(button);
  await fireEvent.press(button);
  await act(async () => finish?.('file:///card.png'));
  await waitFor(() => expect(shareImage).toHaveBeenCalledTimes(1));
  expect(captureView).toHaveBeenCalledTimes(1);
});

test('a failed share says so', async () => {
  jest.mocked(captureView).mockResolvedValue('file:///card.png');
  jest.mocked(shareImage).mockRejectedValue(new Error('no sheet'));
  await open();
  await layOut();
  await fireEvent.press(screen.getByRole('button', { name: 'Share image' }));
  await waitFor(() =>
    expect(screen.getByText('Could not share the image. Try Copy text instead.')).toBeOnTheScreen(),
  );
});

test('Copy text copies the summary and says so', async () => {
  jest.mocked(copyText).mockResolvedValue(undefined);
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Copy text' }));
  await waitFor(() => expect(screen.getByText('Copied')).toBeOnTheScreen());
  expect(copyText).toHaveBeenCalledWith(TEXT);
  expect(announce).toHaveBeenCalledWith('Copied');
});

test('with nothing to share, the screen says so and offers no buttons', async () => {
  await open({ kind: 'loading' });
  expect(
    screen.getByText('Nothing to share yet. Open a place with a current reading.'),
  ).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Share image' })).toBeNull();
  expect(captureView).not.toHaveBeenCalled();
});
