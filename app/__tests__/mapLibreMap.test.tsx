import '../src/i18n';

import { act, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';

import { toFeatureCollection } from '../src/map/features';
import { MapLibreMap } from '../src/map/MapLibreMap';
import { SORT_KEY_EXPRESSION } from '../src/map/markerOrder';
import { CITY_ZOOM, CLUSTER_MAX_ZOOM, CLUSTER_RADIUS, type MapProps } from '../src/map/MapProvider';
import { cameraRef, imageMounts, LocationManager, sourceRef } from '../test/maplibreMock';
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

const press = (features: unknown[], lngLat: [number, number] = [HOME.lon, HOME.lat]) =>
  act(async () => {
    (screen.getByTestId('maplibre-source-stations').props.onPress as (e: unknown) => void)({
      nativeEvent: { features, lngLat },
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

  // R1 (device): a theme switch loads a new style, and MapLibre RN 11.5 re-adds its
  // sources and layers to it but not the Images (MLRNMapView.setReactMapStyle re-adds
  // `sources` only), so every SDF marker vanished and only the letters stayed. The
  // Images remount after each style load, which adds them to the style now loaded.
  test('the marker images are added again after every style load', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation, theme: 'dark' })} />);
    const loaded = () =>
      act(async () => {
        (screen.getByTestId('maplibre-map').props.onDidFinishLoadingStyle as () => void)();
      });
    const afterMount = imageMounts.count;
    await loaded();
    // The first load keeps the images mounted with the map.
    expect(imageMounts.count).toBe(afterMount);
    const afterFirst = imageMounts.count;
    await screen.rerender(<MapLibreMap {...props({ onPressStation, theme: 'light' })} />);
    await loaded();
    expect(imageMounts.count).toBe(afterFirst + 1);
    // Names new to each load, which the marker layer follows, so the old Images'
    // removal cannot take the new style's images with it, whatever the native order.
    const images = screen.getByTestId('maplibre-images').props.images;
    expect(Object.keys(images).sort()).toEqual(['circle-1', 'square-1']);
    expect(images['circle-1']).toMatchObject({ sdf: true });
    expect(screen.getByTestId('maplibre-layer-markers').props.layout['icon-image']).toEqual([
      'match',
      ['get', 'kind'],
      'reference',
      'circle-1',
      'square-1',
    ]);
  });

  // R1, second device path: at font scale 1.35 Android recreated the activity and the
  // markers lost their images again. Whether the native map reloads its style under
  // the same React tree or the tree mounts afresh, each load ends with the images in
  // the style: a reload without a style change remounts Images, and a fresh mount
  // registers them on its own first load.
  test('a style reload with no theme change, as after an activity recreation, re-adds the images', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    const loaded = () =>
      act(async () => {
        (screen.getByTestId('maplibre-map').props.onDidFinishLoadingStyle as () => void)();
      });
    await loaded();
    const before = imageMounts.count;
    await loaded();
    expect(imageMounts.count).toBe(before + 1);
    expect(Object.keys(screen.getByTestId('maplibre-images').props.images).sort()).toEqual([
      'circle-1',
      'square-1',
    ]);
  });

  // Review of ac43473: a style reload swaps the image names and re-renders the marker
  // layer, but the collection must not be serialised and sent again (M1).
  test('a style reload re-serialises no features', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    const loaded = () =>
      act(async () => {
        (screen.getByTestId('maplibre-map').props.onDidFinishLoadingStyle as () => void)();
      });
    await loaded();
    const data = screen.getByTestId('maplibre-source-stations').props.data;
    const stringify = jest.spyOn(JSON, 'stringify');
    await loaded();
    expect(stringify.mock.calls.filter(([v]) => v === features)).toHaveLength(0);
    expect(screen.getByTestId('maplibre-source-stations').props.data).toBe(data);
    stringify.mockRestore();
  });

  test('a fresh mount registers the images with the names its layer uses', async () => {
    const first = await render(<MapLibreMap {...props()} />);
    await first.unmount();
    const before = imageMounts.count;
    await render(<MapLibreMap {...props()} />);
    expect(imageMounts.count).toBe(before + 1);
    const names = Object.keys(screen.getByTestId('maplibre-images').props.images).sort();
    expect(names).toEqual(['circle-0', 'square-0']);
    const shape = screen.getByTestId('maplibre-layer-markers').props.layout['icon-image'];
    expect(shape.slice(3)).toEqual(['circle-0', 'square-0']);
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

  // Round 2, A: one symbol per marker (fill and letter together), sorted across kinds:
  // fresh above stale, worse above better, no value lowest. Separate circle, square and
  // glyph layers stacked by layer, so a Good square could hide a Severe circle under
  // the Severe circle's "X".
  test('every marker is one symbol, sorted fresh over stale, worse over better, no value lowest', async () => {
    await render(<MapLibreMap {...props()} />);
    for (const id of ['reference', 'sensor', 'glyphs']) {
      expect(screen.queryByTestId(`maplibre-layer-${id}`)).toBeNull();
    }
    const markers = screen.getByTestId('maplibre-layer-markers').props;
    expect(markers.type).toBe('symbol');
    expect(markers.filter).toEqual(['!', ['has', 'point_count']]);
    // The shared expression; markerOrder.test.ts evaluates it with MapLibre's style
    // spec against the JS order a tap uses (round 3, 2).
    expect(markers.layout['symbol-sort-key']).toEqual(SORT_KEY_EXPRESSION);
  });

  // F1: an SDF halo sits under the whole fill, so a faded stale marker drops it.
  test('a stale marker has no halo under its faded fill', async () => {
    await render(<MapLibreMap {...props()} />);
    const markers = screen.getByTestId('maplibre-layer-markers').props;
    expect(markers.paint['icon-halo-width']).toEqual(['case', ['get', 'stale'], 0, 1.5]);
    expect(markers.paint['icon-opacity']).toEqual(['get', 'opacity']);
  });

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

  test('SDF circles for reference stations, SDF squares for sensors, glyphs, neutral clusters with counts', async () => {
    await render(<MapLibreMap {...props()} />);
    const layer = (id: string) => screen.getByTestId(`maplibre-layer-${id}`).props;
    const markers = layer('markers');
    expect(markers.layout['icon-image']).toEqual([
      'match',
      ['get', 'kind'],
      'reference',
      'circle-0',
      'square-0',
    ]);
    expect(markers.layout['icon-size']).toBe(0.55);
    expect(markers.layout['icon-allow-overlap']).toBe(true);
    expect(markers.layout['text-allow-overlap']).toBe(true);
    expect(markers.paint['icon-color']).toEqual(['get', 'color']);
    // The band glyph, so a marker reads without colour (Q5).
    expect(JSON.stringify(markers.layout['text-field'])).toContain('"very_poor","V"');
    expect(layer('clusters').filter).toEqual(['has', 'point_count']);
    expect(JSON.stringify(layer('clusters').paint['circle-color'])).not.toContain('get');
    expect(layer('cluster-count').layout['text-field']).toEqual(['get', 'point_count_abbreviated']);
    const images = screen.getByTestId('maplibre-images').props.images;
    expect(images['square-0']).toMatchObject({ sdf: true });
    expect(images['circle-0']).toMatchObject({ sdf: true });
  });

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
    const markers = screen.getByTestId('maplibre-layer-markers').props;
    expect(markers.paint['text-opacity']).toBeUndefined();
    expect(markers.paint['text-halo-color']).toEqual(['get', 'color']);
    expect(markers.paint['text-halo-width']).toBeGreaterThan(0);
  });

  test('a press on a station opens it by its key', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    await press([features.features[1]]);
    expect(onPressStation).toHaveBeenCalledWith('airnet:s1');
  });

  // Round 3, 1: MapLibre lists the hitbox's features in no drawing order, so a tap
  // takes the station nearest it, and of markers at one spot the one drawn on top.
  test('a press opens the station nearest the tap, not the first MapLibre lists', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    const at = (id: string, lon: number, value: number) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, HOME.lat] },
      properties: { id, value, stale: false },
    });
    await press(
      [at('cpcb:neighbour', HOME.lon + 0.0003, 450), at('cpcb:tapped', HOME.lon, 90)],
      [HOME.lon, HOME.lat],
    );
    expect(onPressStation).toHaveBeenLastCalledWith('cpcb:tapped');
    await press(
      [at('airnet:good', HOME.lon, 30), at('cpcb:severe', HOME.lon, 450)],
      [HOME.lon, HOME.lat],
    );
    expect(onPressStation).toHaveBeenLastCalledWith('cpcb:severe');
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

  // Round 2, N-a: a new initialViewState object on each render would send a new camera
  // stop and could cut short a fling or the cluster ease.
  test('the camera props keep their identity across re-renders', async () => {
    const onPressStation = jest.fn();
    await render(<MapLibreMap {...props({ onPressStation })} />);
    const first = screen.getByTestId('maplibre-camera').props.initialViewState;
    await screen.rerender(<MapLibreMap {...props({ onPressStation, theme: 'light' })} />);
    expect(screen.getByTestId('maplibre-camera').props.initialViewState).toBe(first);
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
