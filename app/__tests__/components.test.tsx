import '../src/i18n';

import {
  BANDS,
  computeAqi,
  DISCLAIMER_EN,
  getAdvice,
  GROUPS,
  type AqiResult,
  type Band,
} from '@airtruth/aqi';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { Text } from 'react-native';

import { AdviceCard } from '../src/components/AdviceCard';
import { AqiBlock, AqiBlockEmpty } from '../src/components/AqiBlock';
import { BandBar } from '../src/components/BandBar';
import { Banner } from '../src/components/Banner';
import { GroupChips } from '../src/components/GroupChips';
import { NoMonitor } from '../src/components/NoMonitor';
import { PlaceRow } from '../src/components/PlaceRow';
import { Skeleton } from '../src/components/Skeleton';
import { Tiles } from '../src/components/Tiles';
import en from '../src/i18n/en.json';
import { BAND_COLORS, BAND_TEXT, dimmedFill, TOKENS } from '../src/theme/tokens';

afterEach(() => {
  jest.restoreAllMocks();
});

/** A result in `band`: the band's lowest AQI, from PM2.5 alone. */
const inBand = (band: Band, over: Partial<AqiResult> = {}): AqiResult => {
  const b = BANDS.find((x) => x.band === band)!;
  return { ...computeAqi({ pm25: 1 })!, aqi: b.min, band, dominant: 'pm25', ...over };
};
const name = (band: Band) => en.bands[band].name;
const glyph = (band: Band) => en.bands[band].glyph;

describe('BandBar', () => {
  test.each(BANDS.map((b) => b.band))(
    'the %s marker carries its glyph and names the band',
    async (band) => {
      await render(<BandBar aqi={inBand(band).aqi} band={band} outline="#111318" />);
      const marker = screen.getByLabelText(`Scale marker at ${name(band)}`);
      expect(within(marker).getByText(glyph(band))).toBeOnTheScreen();
    },
  );

  test('six segments in the CPCB colours, in order', async () => {
    await render(<BandBar aqi={10} band="good" outline="#111318" />);
    const colours = screen
      .getAllByTestId('band-segment')
      .map((s) => ReactNative.StyleSheet.flatten(s.props.style).backgroundColor);
    expect(colours).toEqual(BANDS.map((b) => b.color));
  });

  test.each([
    [0, '0%'],
    [250, '50%'],
    [500, '100%'],
    [700, '100%'],
  ])('AQI %d puts the marker at %s', async (aqi, left) => {
    await render(<BandBar aqi={aqi} band="severe" outline="#111318" />);
    const marker = screen.getByLabelText(/^Scale marker at/);
    expect(ReactNative.StyleSheet.flatten(marker.props.style)).toMatchObject({ left });
  });
});

describe('AqiBlock', () => {
  const onPress = jest.fn();
  beforeEach(() => onPress.mockClear());

  test.each(BANDS.map((b) => b.band))(
    '%s: band name in text, band colour, readable text',
    async (band) => {
      await render(<AqiBlock aqi={inBand(band)} meta="PM2.5 leads" label="L" onPress={onPress} />);
      const block = screen.getByRole('button', { name: 'L' });
      expect(block).toHaveStyle({ backgroundColor: BAND_COLORS[band] });
      expect(within(block).getByText(name(band))).toHaveStyle({ color: BAND_TEXT[band] });
      expect(within(block).getByText(String(inBand(band).aqi))).toHaveStyle({
        color: BAND_TEXT[band],
      });
    },
  );

  test('a capped result shows 500+, never the raw number', async () => {
    await render(
      <AqiBlock
        aqi={inBand('severe', { aqi: 500, capped: true })}
        meta="m"
        label="L"
        onPress={onPress}
      />,
    );
    expect(screen.getByText('500+')).toBeOnTheScreen();
    expect(screen.queryByText('500')).toBeNull();
  });

  test('an incomplete result is labelled partial', async () => {
    await render(
      <AqiBlock aqi={inBand('poor', { complete: false })} meta="m" label="L" onPress={onPress} />,
    );
    expect(screen.getByText('partial')).toBeOnTheScreen();
  });

  test('a complete result has no partial label', async () => {
    await render(
      <AqiBlock aqi={inBand('poor', { complete: true })} meta="m" label="L" onPress={onPress} />,
    );
    expect(screen.queryByText('partial')).toBeNull();
  });

  test('it is one button with the label, a hint, and opens on press', async () => {
    await render(
      <AqiBlock
        aqi={inBand('poor')}
        meta="PM10 leads · tap for scale"
        label="AQI 201"
        onPress={onPress}
      />,
    );
    const block = screen.getByRole('button', { name: 'AQI 201' });
    expect(block.props.accessibilityHint).toBe('Opens the AQI scale');
    expect(screen.getByText('PM10 leads · tap for scale')).toBeOnTheScreen();
    await fireEvent.press(block);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('AqiBlockEmpty shows its title with no number, band or band colour', async () => {
    await render(<AqiBlockEmpty title="No reading" detail="Monitor 1 is not reporting." />);
    expect(screen.getByText('No reading')).toBeOnTheScreen();
    expect(screen.getByText('Monitor 1 is not reporting.')).toBeOnTheScreen();
    for (const b of BANDS) expect(screen.queryByText(name(b.band))).toBeNull();
    expect(screen.queryByText(/^\d+$/)).toBeNull();
  });
});

describe('GroupChips', () => {
  test('six buttons in GROUPS order, only the selected one selected', async () => {
    const onSelect = jest.fn();
    await render(<GroupChips selected="asthma_copd" onSelect={onSelect} />);
    const chips = screen.getAllByRole('button');
    expect(chips.map((c) => c.props.accessibilityLabel)).toEqual(GROUPS.map((g) => en.groups[g]));
    expect(chips.map((c) => c.props.accessibilityState?.selected)).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
    ]);
    await fireEvent.press(screen.getByRole('button', { name: 'Children' }));
    expect(onSelect).toHaveBeenCalledWith('children');
  });
});

describe('AdviceCard', () => {
  test('the four precautions, the disclaimer and the source', async () => {
    const advice = getAdvice('severe', 'asthma_copd');
    await render(
      <AdviceCard band="severe" group="asthma_copd" onGroup={jest.fn()} title="Today's advice" />,
    );
    expect(screen.getByText("Today's advice")).toBeOnTheScreen();
    for (const text of [advice.mask, advice.outdoors, advice.indoors, advice.watch_for]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    for (const label of ['Mask', 'Outdoors', 'Indoors', 'Watch for']) {
      expect(screen.getByText(label)).toBeOnTheScreen();
    }
    expect(screen.getByText(`${DISCLAIMER_EN} Source: ${advice.source}.`)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Asthma / COPD' }).props.accessibilityState).toEqual({
      selected: true,
    });
  });
});

describe('Tiles', () => {
  test('PM2.5 first, then the next available pollutant, then the extra tile', async () => {
    await render(
      <Tiles concentrations={{ no2: 41, pm25: 296.4, pm10: 448 }} extra={<Text>trend</Text>} />,
    );
    const labels = screen.getAllByTestId('tile').map((tile) => tile.props.accessibilityLabel);
    expect(labels).toEqual(['PM2.5: 296 µg/m³', 'PM10: 448 µg/m³']);
    expect(screen.getByText('trend')).toBeOnTheScreen();
  });

  test('without PM10 the second tile is the next pollutant in order', async () => {
    await render(<Tiles concentrations={{ pm25: 50, co: 1.26, no2: 30 }} extra={null} />);
    const labels = screen.getAllByTestId('tile').map((tile) => tile.props.accessibilityLabel);
    expect(labels).toEqual(['PM2.5: 50 µg/m³', 'NO₂: 30 µg/m³']);
  });

  test('without PM2.5 the first two available pollutants', async () => {
    await render(<Tiles concentrations={{ co: 1.26, o3: 20 }} extra={null} />);
    const labels = screen.getAllByTestId('tile').map((tile) => tile.props.accessibilityLabel);
    expect(labels).toEqual(['CO: 1.3 mg/m³', 'O₃: 20 µg/m³']);
  });
});

describe('PlaceRow', () => {
  test('the square shows the AQI and the band glyph; the row is a button', async () => {
    const onPress = jest.fn();
    await render(
      <PlaceRow
        name="Chandigarh"
        detail="Poor · 96 km away"
        aqi={inBand('poor', { aqi: 231 })}
        label="Chandigarh, AQI 231, Poor"
        onPress={onPress}
      />,
    );
    const row = screen.getByRole('button', { name: 'Chandigarh, AQI 231, Poor' });
    expect(within(row).getByText('231')).toBeOnTheScreen();
    expect(within(row).getByText('P')).toBeOnTheScreen();
    expect(within(row).getByText('Poor · 96 km away')).toBeOnTheScreen();
    expect(within(row).getByTestId('place-square')).toHaveStyle({
      backgroundColor: BAND_COLORS.poor,
    });
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalled();
  });

  test('a capped square shows 500+', async () => {
    await render(
      <PlaceRow
        name="X"
        detail="d"
        aqi={inBand('severe', { aqi: 500, capped: true })}
        label="X"
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByText('500+')).toBeOnTheScreen();
  });

  test('without an AQI: a neutral square, no glyph, no number', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    await render(
      <PlaceRow name="Home" detail="No reading" aqi={null} label="Home" onPress={jest.fn()} />,
    );
    const square = screen.getByTestId('place-square');
    expect(square).toHaveStyle({ backgroundColor: TOKENS.dark.surface2 });
    for (const b of BANDS) expect(screen.queryByText(glyph(b.band))).toBeNull();
  });
});

describe('Banner', () => {
  test('an alert with its message and its action as a button', async () => {
    const onPress = jest.fn();
    await render(
      <Banner
        tone="info"
        icon="location-outline"
        message="Location is off."
        action={{ label: 'Use my location', onPress }}
      />,
    );
    // The message is the alert; the action stays its own button for TalkBack.
    expect(screen.getByRole('alert', { name: 'Location is off.' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Use my location' }));
    expect(onPress).toHaveBeenCalled();
  });

  test('a separate screen-reader label replaces the message in the alert only', async () => {
    await render(
      <Banner
        tone="warn"
        icon="warning-outline"
        message="Seen 3 min ago."
        label="Seen a while ago."
      />,
    );
    expect(screen.getByRole('alert', { name: 'Seen a while ago.' })).toBeOnTheScreen();
    expect(screen.getByText('Seen 3 min ago.')).toBeOnTheScreen();
  });

  test.each(['dark', 'light'] as const)('a warning uses the %s warn tokens', async (scheme) => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
    await render(<Banner tone="warn" icon="warning-outline" message="Stale." />);
    expect(screen.getByTestId('banner')).toHaveStyle({ backgroundColor: TOKENS[scheme].warnBg });
    expect(screen.getByRole('alert', { name: 'Stale.' })).toBeOnTheScreen();
    expect(screen.getByText('Stale.')).toHaveStyle({ color: TOKENS[scheme].warnText });
  });
});

describe('Skeleton', () => {
  test('a progress bar with the loading line, no spinner', async () => {
    await render(<Skeleton />);
    expect(
      screen.getByRole('progressbar', { name: 'Finding monitors near you…' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('Finding monitors near you…')).toBeOnTheScreen();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(/ActivityIndicator|ProgressBar/);
  });
});

describe('NoMonitor', () => {
  const handlers = { onOpenCity: jest.fn(), onSearch: jest.fn(), onHost: jest.fn() };

  test('title, nearest city row, search and host link', async () => {
    await render(
      <NoMonitor
        title="No monitor within 25 km of you"
        nearest={{
          name: 'Chandigarh',
          detail: 'Poor · 96 km away',
          aqi: inBand('poor', { aqi: 231 }),
          label: 'Chandigarh',
        }}
        {...handlers}
      />,
    );
    expect(
      screen.getByRole('header', { name: 'No monitor within 25 km of you' }),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Chandigarh' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Search another city' }));
    await fireEvent.press(screen.getByRole('link', { name: 'Host a monitor' }));
    // Review pass 2, #2: a 44 pt target on the link itself, no hit slop.
    const link = screen.getByRole('link', { name: 'Host a monitor' });
    expect(ReactNative.StyleSheet.flatten(link.props.style)).toMatchObject({ minHeight: 44 });
    expect(link.props.hitSlop ?? 0).toBe(0);
    expect(handlers.onOpenCity).toHaveBeenCalled();
    expect(handlers.onSearch).toHaveBeenCalled();
    expect(handlers.onHost).toHaveBeenCalled();
  });

  test('no nearest city: no row, search still there', async () => {
    await render(<NoMonitor title="T" nearest={null} {...handlers} />);
    expect(screen.queryByText(/closest covered city/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Search another city' })).toBeOnTheScreen();
  });
});

describe('AqiBlock dimmed', () => {
  test.each(['dark', 'light'] as const)(
    '%s: tint fill, band border, theme text',
    async (scheme) => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
      await render(<AqiBlock aqi={inBand('poor')} meta="m" label="L" dimmed onPress={jest.fn()} />);
      const block = screen.getByRole('button', { name: 'L' });
      expect(block).toHaveStyle({
        backgroundColor: dimmedFill('poor', TOKENS[scheme].surface),
        borderColor: BAND_COLORS.poor,
      });
      expect(within(block).getByText('Poor')).toHaveStyle({ color: TOKENS[scheme].text });
      expect(within(block).getByText('m')).toHaveStyle({ color: TOKENS[scheme].text });
    },
  );
});

describe('GroupChips touch targets', () => {
  // Spec §12: 44 pt targets. A hit slop wider than half the 6 pt gap would overlap
  // the neighbouring chip, so the chip itself is at least 44 × 44.
  test('every chip is at least 44 × 44 and has no overlapping hit slop', async () => {
    await render(<GroupChips selected="general" onSelect={jest.fn()} />);
    for (const chip of screen.getAllByRole('button')) {
      expect(ReactNative.StyleSheet.flatten(chip.props.style)).toMatchObject({
        minHeight: 44,
        minWidth: 44,
      });
      expect(chip.props.hitSlop ?? 0).toBe(0);
    }
  });
});

describe('BandBar at large font sizes', () => {
  // Review pass 1, #11: the marker is a fixed 18 × 18 circle; its glyph is decorative
  // (the label names the band), so it does not scale with the OS font size.
  test('the marker glyph does not grow with the font scale', async () => {
    await render(<BandBar aqi={420} band="severe" outline="#111318" />);
    expect(screen.getByText('X').props.maxFontSizeMultiplier).toBe(1);
  });
});

describe('pollutant names (D14)', () => {
  test('gases use subscript digits', () => {
    expect(['no2', 'so2', 'o3', 'nh3'].map((p) => en.pollutants[p as 'no2'].name)).toEqual([
      'NO₂',
      'SO₂',
      'O₃',
      'NH₃',
    ]);
  });
});

describe('AqiBlockEmpty border', () => {
  test('its border colour comes with a border width', async () => {
    await render(<AqiBlockEmpty title="No reading" detail="d" />);
    const style = ReactNative.StyleSheet.flatten(
      screen.getByRole('header', { name: 'No reading' }).parent?.props.style,
    );
    expect(style).toMatchObject({ borderWidth: 1 });
  });
});

// Device check, 26 October: on the AQI block the current band's segment was the block's
// own colour and vanished. Every segment now has an outline in the block's text colour.
describe('BandBar on its own band colour', () => {
  const segmentOf = (band: Band) =>
    screen.getAllByTestId('band-segment')[BANDS.findIndex((b) => b.band === band)]!;

  test.each(BANDS.map((b) => b.band))(
    '%s: the current segment carries the outline',
    async (band) => {
      await render(<BandBar aqi={inBand(band).aqi} band={band} outline="#123456" />);
      expect(ReactNative.StyleSheet.flatten(segmentOf(band).props.style)).toMatchObject({
        backgroundColor: BAND_COLORS[band],
        borderColor: '#123456',
        borderWidth: 1,
      });
    },
  );

  test.each(['dark', 'light'] as const)(
    '%s: the block passes its text colour as the outline',
    async (scheme) => {
      jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
      for (const dimmed of [false, true]) {
        for (const b of BANDS) {
          const { unmount } = await render(
            <AqiBlock
              aqi={inBand(b.band)}
              meta="m"
              label="L"
              dimmed={dimmed}
              onPress={jest.fn()}
            />,
          );
          const ink = dimmed ? TOKENS[scheme].text : BAND_TEXT[b.band];
          expect(segmentOf(b.band)).toHaveStyle({ borderColor: ink, borderWidth: 1 });
          await unmount();
        }
      }
    },
  );
});
