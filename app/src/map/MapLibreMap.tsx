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
import { memo, useCallback, useMemo, useRef } from 'react';
import { StyleSheet, Text, View, type NativeSyntheticEvent } from 'react-native';
import { useTranslation } from 'react-i18next';

import squareSdf from '../../assets/map/square-sdf.png';
import { BAND_TEXT, TOKENS, USER_DOT } from '../theme/tokens';
import { MAPLIBRE_FONT, MAPLIBRE_STYLES } from './maplibreStyle';
import { CLUSTER_MAX_ZOOM, CLUSTER_RADIUS, type MapProps } from './MapProvider';

// The sensor square: a white SDF image tinted per feature by icon-color (D7, P4).
const IMAGES = { square: { source: squareSdf, sdf: true } };

type SymbolLayout = NonNullable<SymbolLayerSpecification['layout']>;
type SymbolPaint = NonNullable<SymbolLayerSpecification['paint']>;

const CLUSTER: FilterSpecification = ['has', 'point_count'];
const POINT: FilterSpecification = ['!', ['has', 'point_count']];
// Where markers overlap, the worse sub-index draws on top; no value lowest (I1).
const SORT_KEY: ['coalesce', ['get', 'value'], number] = ['coalesce', ['get', 'value'], -1];
const ofKind = (kind: 'reference' | 'sensor'): FilterSpecification => [
  'all',
  POINT,
  ['==', ['get', 'kind'], kind],
];

/**
 * The MapLibre engine (Task 16, ADR-2): OpenFreeMap tiles, MapLibre's own clustering,
 * circles for reference stations and squares for sensors in the feature's colour and
 * opacity, each with its band glyph, so it reads without colour (Q5). The "you are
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
      const feature = event.nativeEvent.features[0];
      if (!feature) return;
      const p = feature.properties ?? {};
      if (typeof p.point_count === 'number' && typeof p.cluster_id === 'number') {
        // A cluster opens one zoom step at a time to where it splits.
        void source.current?.getClusterExpansionZoom(p.cluster_id).then((zoom) => {
          if (feature.geometry.type !== 'Point') return;
          const [lon = 0, lat = 0] = feature.geometry.coordinates;
          camera.current?.easeTo({ center: [lon, lat], zoom, duration: 300 });
        });
        return;
      }
      if (typeof p.id === 'string') onPressStation(p.id);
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
          id="reference"
          type="circle"
          filter={ofKind('reference')}
          layout={{ 'circle-sort-key': SORT_KEY }}
          paint={{
            'circle-color': ['get', 'color'],
            'circle-opacity': ['get', 'opacity'],
            'circle-radius': 9,
            'circle-stroke-color': colors.bg,
            'circle-stroke-width': 1.5,
            'circle-stroke-opacity': ['get', 'opacity'],
          }}
        />
        <Layer
          id="sensor"
          type="symbol"
          filter={ofKind('sensor')}
          layout={{
            'icon-image': 'square',
            'icon-size': 0.55,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'symbol-sort-key': SORT_KEY,
          }}
          paint={{
            'icon-color': ['get', 'color'],
            'icon-opacity': ['get', 'opacity'],
            'icon-halo-color': colors.bg,
            // An SDF halo is drawn under the whole fill, so a faded stale square would
            // show it through and look dark (F1); stale squares fade without one.
            'icon-halo-width': ['case', ['get', 'stale'], 0, 1.5],
          }}
        />
        <Layer
          id="glyphs"
          type="symbol"
          filter={POINT}
          layout={{
            'text-field': glyph,
            'text-font': MAPLIBRE_FONT,
            'text-size': 10,
            'text-allow-overlap': true,
            'text-ignore-placement': true,
            'symbol-sort-key': SORT_KEY,
          }}
          // A stale marker fades its fill only: the letter is the cue that does not rely
          // on colour, so it stays at full strength, outlined in the band colour so it
          // still reads over the map (review pass 1, M2).
          paint={{ 'text-color': ink, 'text-halo-color': ['get', 'color'], 'text-halo-width': 1 }}
        />
      </GeoJSONSource>
    ),
    [data, onPress, colors, glyph, ink],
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
        // North up only (F4): a style reload had left a bearing and the compass.
        touchRotate={false}
        touchPitch={false}
        compass={false}
      >
        <Camera
          ref={camera}
          initialViewState={{
            center: [initialCenter.lon, initialCenter.lat],
            zoom: initialZoom,
            bearing: 0,
            pitch: 0,
          }}
          bearing={0}
          pitch={0}
        />
        <Images images={IMAGES} />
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
