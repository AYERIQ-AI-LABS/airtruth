import '../src/i18n';

import { computeAqi, concentrationsOf, MAX_PLACES, subIndex, type Station } from '@airtruth/aqi';

import en from '../src/i18n/en.json';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { StationSheet } from '../src/components/StationSheet';
import { usePlaces } from '../src/store/places';
import { BAND_COLORS, BAND_TEXT } from '../src/theme/tokens';
import { HOME, NOW, northOf, seen, station } from '../test/stations';

const NBSP = ' ';
const flat = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const gurugram = (over: Partial<Station> = {}) =>
  station({
    name: 'Sector 44, Gurugram',
    pm25: 148,
    pm10: 262,
    no2: 41,
    o3: 36,
    so2: 6278, // implausible (A7): never listed
    last_seen: seen(29),
    ...over,
  });

async function open(
  s: Station | null,
  handlers: { onClose?: jest.Mock; onSaved?: jest.Mock } = {},
) {
  const onClose = handlers.onClose ?? jest.fn();
  const onSaved = handlers.onSaved ?? jest.fn();
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <StationSheet
        station={s}
        network="CPCB"
        param="pm25"
        now={new Date(NOW)}
        onClose={onClose}
        onSaved={onSaved}
      />
    </SafeAreaProvider>,
  );
  return { onClose, onSaved };
}

beforeEach(() => {
  usePlaces.setState({ places: [], selectedKey: null });
});

describe('StationSheet (Task 16, D12, D13)', () => {
  test('closed when no station is open', async () => {
    await open(null);
    expect(screen.queryByTestId('station-sheet')).toBeNull();
  });

  test('name, network and kind, and the AQI with its band named next to its colour', async () => {
    const s = gurugram();
    const aqi = computeAqi(concentrationsOf(s))!;
    await open(s);
    expect(screen.getByRole('header')).toHaveTextContent('Sector 44, Gurugram');
    expect(screen.getByText('CPCB · reference station')).toBeTruthy();
    const square = screen.getByTestId('place-square');
    expect(flat(square.props.style).backgroundColor).toBe(BAND_COLORS[aqi.band]);
    expect(within(square).getByText(String(aqi.aqi))).toBeTruthy();
    expect(flat(within(square).getByText('V').props.style).color).toBe(BAND_TEXT.very_poor);
    expect(screen.getByText('Very Poor')).toBeTruthy();
    expect(screen.getByLabelText(`AQI ${aqi.aqi}, Very Poor, read 29 minutes ago`)).toBeTruthy();
    expect(screen.getByText(`Read 29${NBSP}min${NBSP}ago`)).toBeTruthy();
  });

  test('500+ when capped, and partial when incomplete', async () => {
    await open(station({ pm25: 900, pm10: null, last_seen: seen(5) }));
    expect(screen.getByText('500+')).toBeTruthy();
    expect(screen.getByText('partial')).toBeTruthy();
    expect(
      screen.getByLabelText('AQI 500+, Severe, read 5 minutes ago, partial reading'),
    ).toBeTruthy();
  });

  test('no usable value: "No reading", never a number or a band (Review Focus 2)', async () => {
    await open(station({ pm25: null, pm10: -4, last_seen: seen(12) }));
    expect(screen.getByText('No reading')).toBeTruthy();
    expect(screen.queryByTestId('place-square')).toBeNull();
    expect(screen.queryByText('Good')).toBeNull();
    expect(screen.getByLabelText('No reading, read 12 minutes ago')).toBeTruthy();
  });

  test('stale over 2 hours says so; a future time says why and shows no minutes', async () => {
    await open(gurugram({ last_seen: seen(150) }));
    expect(screen.getByText('Not reporting for over 2 hours.')).toBeTruthy();
    await screen.rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <StationSheet
          station={gurugram({ last_seen: seen(-30) })}
          network="CPCB"
          param="pm25"
          now={new Date(NOW)}
          onClose={jest.fn()}
          onSaved={jest.fn()}
        />
      </SafeAreaProvider>,
    );
    expect(
      screen.getByText('This monitor reports a time in the future, so its reading may be wrong.'),
    ).toBeTruthy();
    expect(screen.queryByText(/min/)).toBeNull();
  });

  // F3 (device): the marker showed PM2.5's Satisfactory and the sheet PM10's
  // Moderate; the sheet now says what the marker shows, band named in text.
  test("names what the marker shows: the parameter's sub-index and band, or no reading", async () => {
    await open(gurugram());
    expect(screen.getByText(`On the map: PM2.5 ${subIndex('pm25', 148)} · Very Poor`)).toBeTruthy();
    await screen.rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <StationSheet
          station={gurugram({ pm25: null })}
          network="CPCB"
          param="pm25"
          now={new Date(NOW)}
          onClose={jest.fn()}
          onSaved={jest.fn()}
        />
      </SafeAreaProvider>,
    );
    expect(screen.getByText('On the map: PM2.5, no reading')).toBeTruthy();
  });

  // Round 2, B: a capped reading shows as 500+ on the line as in the AQI block.
  test('the "On the map" line shows 500+ for a capped reading', async () => {
    await open(gurugram({ pm25: 900 }));
    expect(screen.getByText('On the map: PM2.5 500+ · Severe')).toBeTruthy();
  });

  // N1: an unreadable time said "Read time unclear" and the stale line both.
  test('an unreadable time says only that the time is unclear', async () => {
    await open(gurugram({ last_seen: 'yesterday' }));
    expect(screen.getByText('Read time unclear')).toBeTruthy();
    expect(screen.queryByText(/Not reporting/)).toBeNull();
  });

  // N2, N3: the stale line takes its hours from STALE_MINUTES; no unused copy.
  test('the stale copy interpolates its hours, and the sheet has no unused key', () => {
    expect(en.map.sheet.stale).toContain('{{hours}}');
    expect(en.map.sheet).not.toHaveProperty('values');
  });

  test('every usable pollutant value, none implausible', async () => {
    await open(gurugram());
    for (const text of ['PM2.5 148 µg/m³', 'PM10 262 µg/m³', 'NO₂ 41 µg/m³', 'O₃ 36 µg/m³']) {
      expect(screen.getByText(text.replace(/ /g, NBSP))).toBeTruthy();
    }
    expect(screen.queryByText(/SO₂/)).toBeNull();
  });

  test('"Save as place" saves the station, selects it and reports back', async () => {
    const s = gurugram();
    const { onSaved } = await open(s);
    await fireEvent.press(screen.getByRole('button', { name: 'Save as place' }));
    const { places, selectedKey } = usePlaces.getState();
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      kind: 'station',
      name: 'Sector 44, Gurugram',
      provider: 'cpcb',
      stationId: s.id,
      lat: s.lat,
      lon: s.lon,
      alerts: false,
    });
    expect(selectedKey).toBe(places[0]!.key);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  test('at the place limit it says so and stays open', async () => {
    for (let i = 0; i < MAX_PLACES; i++) {
      usePlaces
        .getState()
        .add({ kind: 'point', name: `P${i}`, alerts: false, ...northOf(HOME, i) });
    }
    const { onSaved, onClose } = await open(gurugram());
    await fireEvent.press(screen.getByRole('button', { name: 'Save as place' }));
    expect(
      screen.getByText(
        `You have ${MAX_PLACES} saved places. Remove one in Places to save this monitor.`,
      ),
    ).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('station-sheet')).toBeTruthy();
  });

  test('a save message belongs to its station: another station opens without it', async () => {
    for (let i = 0; i < MAX_PLACES; i++) {
      usePlaces
        .getState()
        .add({ kind: 'point', name: `P${i}`, alerts: false, ...northOf(HOME, i) });
    }
    await open(gurugram());
    await fireEvent.press(screen.getByRole('button', { name: 'Save as place' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    await screen.rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <StationSheet
          station={gurugram({ name: 'Another' })}
          network="CPCB"
          param="pm25"
          now={new Date(NOW)}
          onClose={jest.fn()}
          onSaved={jest.fn()}
        />
      </SafeAreaProvider>,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('Close and the back button close it', async () => {
    const { onClose } = await open(gurugram());
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    screen.getByTestId('station-sheet-modal').props.onRequestClose();
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(
      flat(screen.getByRole('button', { name: 'Close' }).props.style).minHeight,
    ).toBeGreaterThanOrEqual(44);
  });

  test('the panel keeps clear of the bottom inset', async () => {
    await open(gurugram());
    expect(
      flat(screen.getByTestId('station-sheet').props.style).paddingBottom,
    ).toBeGreaterThanOrEqual(metrics.insets.bottom + 16);
  });
});
