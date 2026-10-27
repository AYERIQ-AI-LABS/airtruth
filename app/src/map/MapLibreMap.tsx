import { BANDS } from '@airtruth/aqi';
import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  Map as MapLibre,
  type CameraRef,
  type FilterSpecification,
  type GeoJSONSourceRef,
  type PressEventWithFeatures,
  type SymbolLayerSpecification,
} from '@maplibre/maplibre-react-native';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type NativeSyntheticEvent } from 'react-native';
import { useTranslation } from 'react-i18next';

import circleSdf from '../../assets/map/circle-sdf.png';
import squareSdf from '../../assets/map/square-sdf.png';
import { BAND_TEXT, TOKENS, USER_DOT } from '../theme/tokens';
import { MAPLIBRE_FONT, MAPLIBRE_STYLES } from './maplibreStyle';
import { CLUSTER_MAX_ZOOM, CLUSTER_RADIUS, type MapProps } from './MapProvider';
import { pickStation, SORT_KEY_EXPRESSION } from './markerOrder';

// White SDF images tinted per feature by icon-color: a circle for reference stations,
// a square for sensors, the same 32 px across at MapLibre's SDF scale (D7, P4, F1).
// Named per style load (R1), so removing the previous load's images cannot remove
// the ones just added to the new style, whatever order native applies the two in.
const imagesFor = (load: number) => ({
  [`circle-${load}`]: { source: circleSdf, sdf: true },
  [`square-${load}`]: { source: squareSdf, sdf: true },
});
const shapeFor = (load: number) =>
  [
    'match',
    ['get', 'kind'],
    'reference',
    `circle-${load}`,
    `square-${load}`,
  ] as unknown as SymbolLayout['icon-image'];

type SymbolLayout = NonNullable<SymbolLayerSpecification['layout']>;
type SymbolPaint = NonNullable<SymbolLayerSpecification['paint']>;

const CLUSTER: FilterSpecification = ['has', 'point_count'];
const POINT: FilterSpecification = ['!', ['has', 'point_count']];
// Where markers overlap: fresh above stale, the worse sub-index above the better, no
// value lowest (I1; round 2, A). One symbol per marker carries its shape and its
// letter, so the order holds across both kinds and a letter stays on its own marker.
const SORT_KEY = SORT_KEY_EXPRESSION as unknown as SymbolLayout['symbol-sort-key'];

/**
 * The MapLibre engine (Task 16, ADR-2): OpenFreeMap tiles, MapLibre's own clustering,
 * one symbol per marker (an SDF circle for reference stations, a square for sensors)
 * in the feature's colour and opacity with its band glyph, so it reads without
 * colour (Q5). The "you are
 * here" dot is the one-shot fix in `userLocation`; nothing here starts a location
 * feed: no UserLocation, LocationManager or trackUserLocation (#64, D8).
 */
export const MapLibreMap = memo(function MapLibreMap({
  features,
  theme,
  userLocation,
  initialCenter,
  initialZoom,
  onPressStation,
}: MapProps) {
  const { t } = useTranslation();
  const colors = TOKENS[theme];
  const camera = useRef<CameraRef>(null);
  // R1 (device): after a style reload (a theme switch, or the native map recreated
  // with the activity) every SDF marker vanished. MapLibre RN 11.5's setReactMapStyle
  // (MLRNMapView.kt:816-838) re-adds only sources, not MLRNImages; its
  // onStyleImageMissing path (MLRNImages.kt:120-135) should then add a placeholder and
  // the bitmap, so the likely cause is that the late bitmap triggers no symbol
  // re-layout. Each later style load therefore remounts Images under new names, and
  // the new icon-image names force one: likely, to be confirmed on the device. If it
  // ever flickers, the fallback is a pnpm patch that re-adds the images in the
  // setStyle callback.
  const [styleLoads, setStyleLoads] = useState(0);
  const onStyleLoaded = useCallback(() => setStyleLoads((n) => n + 1), []);
  // The first load already has the images Images added on mount; only later loads
  // (a new style) need them again, so the start does not swap images mid-download.
  const generation = Math.max(0, styleLoads - 1);
  const images = useMemo(() => imagesFor(generation), [generation]);
  const shape = useMemo(() => shapeFor(generation), [generation]);
  const source = useRef<GeoJSONSourceRef>(null);

  // Built once per language and theme, not per render.
  const { glyph, ink } = useMemo(
    () => ({
      // A match over the six bands; the spread defeats the spec types' tuple check.
      glyph: [
        'match',
        ['get', 'band'],
        ...BANDS.flatMap((b) => [b.band, t(`bands.${b.band}.glyph`)]),
        '',
      ] as unknown as SymbolLayout['text-field'],
      ink: [
        'match',
        ['get', 'band'],
        ...BANDS.flatMap((b) => [b.band, BAND_TEXT[b.band]]),
        colors.text,
      ] as unknown as SymbolPaint['text-color'],
    }),
    [t, colors.text],
  );

  const onPress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
      const { features: pressed, lngLat } = event.nativeEvent;
      // A cluster under the tap opens first, as before.
      const feature = pressed.find(
        (f) =>
          typeof f.properties?.point_count === 'number' &&
          typeof f.properties?.cluster_id === 'number',
      );
      const p = feature?.properties ?? {};
      if (feature && typeof p.cluster_id === 'number') {
        // A cluster opens one zoom step at a time to where it splits.
        void source.current?.getClusterExpansionZoom(p.cluster_id).then((zoom) => {
          if (feature.geometry.type !== 'Point') return;
          const [lon = 0, lat = 0] = feature.geometry.coordinates;
          camera.current?.easeTo({ center: [lon, lat], zoom, duration: 300 });
        });
        return;
      }
      // MapLibre lists the hitbox's features in no drawing order: take the station
      // nearest the tap, and of markers at one spot the one drawn on top (round 3, 1).
      const station = pickStation(pressed, lngLat);
      const id = station?.properties?.id;
      if (typeof id === 'string') onPressStation(id);
    },
    [onPressStation],
  );

  // MapLibre's GeoJSONSource stringifies an object `data` on every render, and the
  // native side then takes all ~1,600 features again. Serialised once per collection
  // here, and the source element kept while nothing it shows changes, so a new fix,
  // a pan or a language change sends nothing (review pass 1, M1).
  const data = useMemo(() => JSON.stringify(features), [features]);
  const stations = useMemo(
    () => (
      <GeoJSONSource
        id="stations"
        ref={source}
        data={data}
        cluster
        clusterRadius={CLUSTER_RADIUS}
        // Spec §7.4: clusters below city zoom only, so at city zoom every monitor shows.
        clusterMaxZoom={CLUSTER_MAX_ZOOM}
        onPress={onPress}
      >
        <Layer
          id="clusters"
          type="circle"
          filter={CLUSTER}
          paint={{
            // Neutral: a cluster's colour would carry meaning alone (D7).
            'circle-color': colors.surface,
            'circle-radius': ['step', ['get', 'point_count'], 14, 10, 17, 100, 21],
            'circle-stroke-color': colors.text,
            'circle-stroke-width': 1.5,
          }}
        />
        <Layer
          id="cluster-count"
          type="symbol"
          filter={CLUSTER}
          layout={{
            'text-field': ['get', 'point_count_abbreviated'],
            'text-font': MAPLIBRE_FONT,
            'text-size': 12,
            'text-allow-overlap': true,
          }}
          paint={{ 'text-color': colors.text }}
        />
        <Layer
          id="markers"
          type="symbol"
          filter={POINT}
          layout={{
            'icon-image': shape,
            // 32 px images at 0.55: about 18 px across, a circle and a square alike.
            'icon-size': 0.55,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'text-field': glyph,
            'text-font': MAPLIBRE_FONT,
            'text-size': 10,
            'text-allow-overlap': true,
            'text-ignore-placement': true,
            'symbol-sort-key': SORT_KEY,
          }}
          paint={{
            'icon-color': ['get', 'color'],
            'icon-opacity': ['get', 'opacity'],
            'icon-halo-color': colors.bg,
            // An SDF halo is drawn under the whole fill, so a faded stale marker would
            // show it through and look dark (F1); stale markers fade without one.
            'icon-halo-width': ['case', ['get', 'stale'], 0, 1.5],
            'text-color': ink,
            // A stale marker fades its fill only: the letter is the cue that does not
            // rely on colour, so it stays at full strength, outlined in the band colour
            // so it still reads over the map (review pass 1, M2).
            'text-halo-color': ['get', 'color'],
            'text-halo-width': 1,
          }}
        />
      </GeoJSONSource>
    ),
    [data, onPress, colors, glyph, ink, shape],
  );

  // The same object across renders, so Camera's memo holds and no new stop is sent
  // mid-fling or mid-ease (round 2, N-a).
  const initialViewState = useMemo(
    () => ({
      center: [initialCenter.lon, initialCenter.lat] as [number, number],
      zoom: initialZoom,
      bearing: 0,
      pitch: 0,
    }),
    [initialCenter.lon, initialCenter.lat, initialZoom],
  );

  const lat = userLocation?.lat;
  const lon = userLocation?.lon;
  const me = useMemo(
    () =>
      lat === undefined || lon === undefined
        ? null
        : {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [lon, lat] },
            properties: {},
          },
    [lat, lon],
  );

  return (
    <View style={styles.root}>
      <MapLibre
        style={styles.root}
        mapStyle={MAPLIBRE_STYLES[theme]}
        attribution
        attributionPosition={{ bottom: 8, right: 8 }}
        logo={false}
        onDidFinishLoadingStyle={onStyleLoaded}
        // North up only (F4): a style reload had left a bearing and the compass.
        touchRotate={false}
        touchPitch={false}
        compass={false}
      >
        <Camera ref={camera} initialViewState={initialViewState} bearing={0} pitch={0} />
        <Images key={generation} images={images} />
        {stations}
        {me ? (
          <GeoJSONSource id="me" data={me}>
            <Layer
              id="me-dot"
              type="circle"
              paint={{
                'circle-color': USER_DOT.fill,
                'circle-radius': 7,
                'circle-stroke-color': USER_DOT.ring,
                'circle-stroke-width': 3,
              }}
            />
          </GeoJSONSource>
        ) : null}
      </MapLibre>
      <Text style={[styles.attribution, { color: colors.muted, backgroundColor: colors.surface }]}>
        {t('map.attribution')}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  attribution: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    fontSize: 11,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
});
