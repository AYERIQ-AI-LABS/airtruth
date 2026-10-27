import '../src/i18n';

import { BANDS } from '@airtruth/aqi';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { Text } from 'react-native';

import { MapOverlay } from '../src/components/MapOverlay';
import { BAND_COLORS, BAND_TEXT } from '../src/theme/tokens';

const flat = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

async function show(param: 'pm25' | 'pm10' | 'no2' | 'o3' = 'pm25', onParam = jest.fn()) {
  await render(
    <MapOverlay param={param} onParam={onParam} mapLabel="Map of 3 air quality monitors">
      <Text>engine</Text>
    </MapOverlay>,
  );
  return onParam;
}

describe('MapOverlay (Task 16, D11, D14)', () => {
  test('four parameter chips in order, radios in a radiogroup, exactly one checked (round 2, N-b)', async () => {
    await show('pm10');
    const chips = screen.getAllByRole('radio');
    expect(chips.map((c) => c.props.accessibilityLabel)).toEqual(['PM2.5', 'PM10', 'NO₂', 'O₃']);
    expect(chips.map((c) => c.props.accessibilityState?.checked)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    // 44 pt targets (spec §12).
    for (const chip of chips) expect(flat(chip.props.style).minHeight).toBeGreaterThanOrEqual(44);
  });

  test('a chip tap picks that parameter', async () => {
    const onParam = await show();
    await fireEvent.press(screen.getByRole('radio', { name: 'O₃' }));
    expect(onParam).toHaveBeenCalledWith('o3');
  });

  test('the legend names every band next to its colour and glyph, then no reading and the shapes', async () => {
    await show();
    const legend = screen.getByTestId('map-legend');
    for (const { band } of BANDS) {
      const item = within(legend).getByTestId(`legend-${band}`);
      expect(flat(within(item).getByTestId('legend-swatch').props.style).backgroundColor).toBe(
        BAND_COLORS[band],
      );
      const glyph = within(item).getByTestId('legend-glyph');
      expect(flat(glyph.props.style).color).toBe(BAND_TEXT[band]);
    }
    for (const name of ['Good', 'Satisfactory', 'Moderate', 'Poor', 'Very Poor', 'Severe']) {
      expect(within(legend).getByText(name)).toBeTruthy();
    }
    for (const glyph of ['G', 'S', 'M', 'P', 'V', 'X']) {
      expect(within(legend).getByText(glyph)).toBeTruthy();
    }
    expect(within(legend).getByText('No reading')).toBeTruthy();
    expect(within(legend).getByText('● reference station')).toBeTruthy();
    expect(within(legend).getByText('■ community sensor')).toBeTruthy();
  });

  // Review pass 1, N6: a label on a non-accessible View is never announced, and the
  // swatch letters were read as items of their own.
  test('each legend entry is one element named by its band; the chips are a labelled group', async () => {
    await show();
    for (const { band } of BANDS) {
      const item = screen.getByTestId(`legend-${band}`);
      expect(item.props.accessible).toBe(true);
      expect(item.props.accessibilityLabel).toBe(
        {
          good: 'Good',
          satisfactory: 'Satisfactory',
          moderate: 'Moderate',
          poor: 'Poor',
          very_poor: 'Very Poor',
          severe: 'Severe',
        }[band],
      );
    }
    const group = screen.getByTestId('map-params');
    expect(group.props.accessibilityRole).toBe('radiogroup');
    expect(group.props.accessibilityLabel).toBe('Colour the map by');
    expect(screen.getByTestId('map-legend').props.accessibilityLabel).toBeUndefined();
  });

  test('the map is one labelled element with a hint, and the banner shows above it', async () => {
    await render(
      <MapOverlay
        param="pm25"
        onParam={jest.fn()}
        mapLabel="Map of 3 air quality monitors"
        banner={<Text>banner here</Text>}
      >
        <Text>engine</Text>
      </MapOverlay>,
    );
    const map = screen.getByTestId('map-area');
    expect(map.props.accessible).toBe(true);
    expect(map.props.accessibilityLabel).toBe('Map of 3 air quality monitors');
    expect(map.props.accessibilityHint).toBe('Search or Places list them by name');
    expect(screen.getByText('banner here')).toBeTruthy();
    expect(screen.getByText('engine')).toBeTruthy();
  });
});

// Review pass 1, M3: the Map screen does not scroll, so at the largest font the map
// gives up height and the chips and legend keep theirs (#20 largest-font check).
describe('MapOverlay at large font scales', () => {
  afterEach(() => jest.restoreAllMocks());
  // useWindowDimensions reads Dimensions.get('window'); Jest's default fontScale is 2.
  const dims = (fontScale: number) =>
    jest
      .spyOn(ReactNative.Dimensions, 'get')
      .mockReturnValue({ width: 360, height: 780, scale: 3, fontScale });

  test('the map keeps 240 pt at the default size and shrinks to 140 pt at 1.3 and up', async () => {
    dims(1);
    await show();
    expect(flat(screen.getByTestId('map-area').props.style).minHeight).toBe(240);
    dims(1.35);
    await show();
    expect(flat(screen.getByTestId('map-area').props.style).minHeight).toBe(140);
  });
});
