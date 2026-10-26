import '../src/i18n';

import { act, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';

import { toFeatureCollection } from '../src/map/features';
import { MapLibreMap } from '../src/map/MapLibreMap';
import { CITY_ZOOM, CLUSTER_MAX_ZOOM, CLUSTER_RADIUS, type MapProps } from '../src/map/MapProvider';
import { cameraRef, LocationManager, sourceRef } from '../test/maplibreMock';
import { HOME, NOW, station } from '../test/stations';

// #64: watching would start a live feed; the map must never call these.
jest.mock('expo-location', () => ({
  ...jest.requireActual('expo-location'),
  watchPositionAsync: jest.fn(),
  watchHeadingAsync: jest.fn(),
}));

const features = toFeatureCollection(
  [station({ id: 'r1' }), station({ id: 's1', type: 'Sensor', provider: 'airnet' })],
  'pm25',
  new Date(NOW),
);

function props(over: Partial<MapProps> = {}): MapProps {
  return {
    features,
    theme: 'dark',
    userLocation: HOME,
    initialCenter: { lat: 28.6, lon: 77.2 },
    initialZoom: 10,
    onPressStation: jest.fn(),
    ...over,
  };
}

const press = (features: unknown[]) =>
  act(async () => {
    (screen.getByTestId('maplibre-source-stations').props.onPress as (e: unknown) => void)({
      nativeEvent: { features },
      stopPropagation: jest.fn(),
    });
  });

beforeEach(() => jest.clearAllMocks());

describe('MapLibreMap (Task 16, D7, D8, D15)', () => {
  test('OpenFreeMap liberty in light, dark in dark', async () => {
    await render(<MapLibreMap {...props({ theme: 'light' })} />);
    expect(screen.getByTestId('maplibre-map').props.mapStyle).toBe(
      'https://tiles.openfreemap.org/styles/liberty',
    );
    await screen.rerender(<MapLibreMap {...props({ theme: 'dark' })} />);
    expect(screen.getByTestId('maplibre-map').props.mapStyle).toBe(
      'https://tiles.openfreemap.org/styles/dark',
    );
  });

  test('the stations source clusters at radius 40 over exactly the features passed in', async () => {
    await render(<MapLibreMap {...props()} />);
    const source = screen.getByTestId('maplibre-source-stations');
    expect(source.props.cluster).toBe(true);
    expect(source.props.clusterRadius).toBe(40);
    expect(source.props.data).toBe(JSON.stringify(features));
  });

  // Coordinator call on the device (I1): over central Delhi the first view was almost
  // all bubbles. Spec §7.4 clusters below city zoom only, and 16b's supercluster uses
  // the same constant.
  test('clusters stop below city zoom: at city zoom and closer every monitor shows', async () => {
    expect(CITY_ZOOM).toBe(10);
    expect(CLUSTER_MAX_ZOOM).toBe(CITY_ZOOM - 1);
    expect(CLUSTER_RADIUS).toBe(40);
    await render(<MapLibreMap {...props()} />);
    const source = screen.getByTestId('maplibre-source-stations').props;
    expect(source.clusterMaxZoom).toBe(CLUSTER_MAX_ZOOM);
    expect(source.clusterRadius).toBe(CLUSTER_RADIUS);
  });

  test('where markers overlap, worse bands draw on top and no-value markers lowest', async () => {
    await render(<MapLibreMap {...props()} />);
    const layer = (id: string) => screen.getByTestId(`maplibre-layer-${id}`).props;
    const key = ['coalesce', ['get', 'value'], -1];
    expect(layer('reference').layout['circle-sort-key']).toEqual(key);
    expect(layer('sensor').layout['symbol-sort-key']).toEqual(key);
    expect(layer('glyphs').layout['symbol-sort-key']).toEqual(key);
  });

  // F1 (device): a stale sensor drew as a small dark square. Its halo sat under the
  // faded fill, so a stale square gets no halo and fades like a stale circle.
  test('a stale sensor square has no halo under its faded fill', async () => {
    await render(<MapLibreMap {...props()} />);
    const sensor = screen.getByTestId('maplibre-layer-sensor').props;
    expect(sensor.paint['icon-halo-width']).toEqual(['case', ['get', 'stale'], 0, 1.5]);
    expect(sensor.paint['icon-opacity']).toEqual(['get', 'opacity']);
  });

  // F4 (coordinator call): north-up only; a style reload had left a bearing.
  test('north up: no rotate or pitch gestures, no compass, bearing and pitch pinned at 0', async () => {
    await render(<MapLibreMap {...props()} />);
    const map = screen.getByTestId('maplibre-map').props;
    expect(map.touchRotate).toBe(false);
    expect(map.touchPitch).toBe(false);
    expect(map.compass).toBe(false);
    const camera = screen.getByTestId('maplibre-camera').props;
    expect(camera.bearing).toBe(0);
    expect(camera.pitch).toBe(0);
    expect(camera.initialViewState).toMatchObject({ bearing: 0, pitch: 0 });
  });

  test('circles for reference stations, SDF squares for sensors, glyphs, neutral clusters with counts', async () => {
    await render(<MapLibreMap {...props()} />);
    const layer = (id: string) => screen.getByTestId(`maplibre-layer-${id}`).props;
    expect(layer('reference').type).toBe('circle');
    expect(JSON.stringify(layer('reference').filter)).toContain('"reference"');
    expect(layer('reference').paint['circle-color']).toEqual(['get', 'color']);
    expect(layer('reference').paint['circle-opacity']).toEqual(['get', 'opacity']);
    expect(layer('sensor').type).toBe('symbol');
    expect(JSON.stringify(layer('sensor').filter)).toContain('"sensor"');
    expect(layer('sensor').layout['icon-image']).toBe('square');
    expect(layer('sensor').paint['icon-color']).toEqual(['get', 'color']);
    expect(layer('sensor').paint['icon-opacity']).toEqual(['get', 'opacity']);
    // The band glyph, so a marker reads without colour (Q5).
    expect(JSON.stringify(layer('glyphs').layout['text-field'])).toContain('"very_poor","V"');
    expect(layer('clusters').filter).toEqual(['has', 'point_count']);
    expect(JSON.stringify(layer('clusters').paint['circle-color'])).not.toContain('get');
    expect(layer('cluster-count').layout['text-field']).toEqual(['get', 'point_count_abbreviated']);
    const images = screen.getByTestId('maplibre-images').props.images;
    expect(images.square).toMatchObject({ sdf: true });
  });

  // Review pass 1, M1: MapLibre's source stringifies an object `data` on every render
  // and the native side gets ~1,600 features again; a new theme, fix or language must
  // send nothing, and only a new collection is serialised, once.
  test('the collection is serialised once per collection, not per re-render', async () => {
    const stringify = jest.spyOn(JSON, 'stringify');
    const ofFeatures = () => stringify.mock.calls.filter(([v]) => v === features).length;
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    expect(ofFeatures()).toBe(1);
    const onPress = screen.getByTestId('maplibre-source-stations').props.onPress;
    await screen.rerender(
      <MapLibreMap
        {...props({ onPressStation, theme: 'light', userLocation: { lat: 19, lon: 72.8 } })}
      />,
    );
    await screen.rerender(
      <MapLibreMap {...props({ onPressStation, theme: 'dark', userLocation: null })} />,
    );
    expect(ofFeatures()).toBe(1);
    expect(screen.getByTestId('maplibre-source-stations').props.onPress).toBe(onPress);
    stringify.mockRestore();
  });

  // Review pass 1, M2: the letter is the cue that does not rely on colour, so a stale
  // marker fades its fill but keeps its glyph at full strength, outlined in its colour.
  test('a stale marker keeps its glyph at full opacity, with a halo in its colour', async () => {
    await render(<MapLibreMap {...props()} />);
    const glyphs = screen.getByTestId('maplibre-layer-glyphs').props;
    expect(glyphs.paint['text-opacity']).toBeUndefined();
    expect(glyphs.paint['text-halo-color']).toEqual(['get', 'color']);
    expect(glyphs.paint['text-halo-width']).toBeGreaterThan(0);
  });

  test('a press on a station opens it by its key', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    await press([features.features[1]]);
    expect(onPressStation).toHaveBeenCalledWith('airnet:s1');
  });

  test('a press on a cluster eases the camera to its expansion zoom', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    await press([
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [77.3, 28.5] },
        properties: { cluster: true, cluster_id: 7, point_count: 3 },
      },
    ]);
    expect(sourceRef.getClusterExpansionZoom).toHaveBeenCalledWith(7);
    expect(cameraRef.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [77.3, 28.5], zoom: 12 }),
    );
    expect(onPressStation).not.toHaveBeenCalled();
  });

  test('the camera starts at the given centre and zoom and never tracks the user', async () => {
    await render(<MapLibreMap {...props()} />);
    const camera = screen.getByTestId('maplibre-camera').props;
    expect(camera.initialViewState).toEqual({
      center: [77.2, 28.6],
      zoom: 10,
      bearing: 0,
      pitch: 0,
    });
    expect(camera.trackUserLocation).toBeUndefined();
  });

  test('#64: the dot is the one-shot fix, and there is none without one', async () => {
    await render(<MapLibreMap {...props()} />);
    expect(screen.getByTestId('maplibre-source-me').props.data).toEqual({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [HOME.lon, HOME.lat] },
      properties: {},
    });
    await screen.rerender(<MapLibreMap {...props({ userLocation: null })} />);
    expect(screen.queryByTestId('maplibre-source-me')).toBeNull();
  });

  test('#64: no live location feed: no UserLocation, LocationManager or location watch', async () => {
    await render(<MapLibreMap {...props()} />);
    await screen.rerender(<MapLibreMap {...props({ userLocation: { lat: 19, lon: 72.8 } })} />);
    expect(screen.queryByTestId('maplibre-user-location')).toBeNull();
    expect(screen.queryByTestId('maplibre-native-user-location')).toBeNull();
    expect(LocationManager.start).not.toHaveBeenCalled();
    expect(Location.watchPositionAsync).not.toHaveBeenCalled();
    expect(Location.watchHeadingAsync).not.toHaveBeenCalled();
  });

  test('OpenStreetMap is credited on the map, and the attribution button stays on', async () => {
    await render(<MapLibreMap {...props()} />);
    expect(screen.getByText('© OpenStreetMap contributors')).toBeTruthy();
    expect(screen.getByTestId('maplibre-map').props.attribution).toBe(true);
  });
});
