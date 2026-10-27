import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useProviders } from '../../src/api/queries';
import { Banner } from '../../src/components/Banner';
import { MapOverlay } from '../../src/components/MapOverlay';
import { Screen } from '../../src/components/Screen';
import { StationSheet } from '../../src/components/StationSheet';
import { useRemoteConfig } from '../../src/config/useRemoteConfig';
import { clockText } from '../../src/format';
import { useLocation } from '../../src/hooks/useLocation';
import { useStationsSnapshot } from '../../src/hooks/useNearest';
import { useNow } from '../../src/hooks/useNow';
import { initialCamera } from '../../src/map/camera';
import type { MapParam } from '../../src/map/features';
import { MapLibreMap } from '../../src/map/MapLibreMap';
import { ENGINES } from '../../src/map/engines';
import { resolveEngine } from '../../src/map/MapProvider';
import { useMapFeatures } from '../../src/map/useMapFeatures';
import { usePlaces } from '../../src/store/places';
import { useSettings } from '../../src/store/settings';
import { useTheme } from '../../src/theme/useTheme';

/**
 * The Map tab (spec §7.4, Task 16): every located monitor coloured by the chosen
 * parameter, a sheet per monitor, and the dot from the one-shot fix (#64). The
 * features are built once per data update, parameter and minute (#67); a pan or the
 * sheet changes only state outside them.
 */
export default function MapScreen() {
  const { t } = useTranslation();
  const { name: theme } = useTheme();
  const router = useRouter();
  const [param, setParam] = useState<MapParam>('pm25');
  const [openId, setOpenId] = useState<string | null>(null);

  const { snapshot, query } = useStationsSnapshot();
  const { features, total, withValue } = useMapFeatures(param);
  const now = useNow();
  const { coords } = useLocation();
  const { providers } = useProviders();
  const remoteDefault = useRemoteConfig().defaultMapEngine;
  const preferred = useSettings((s) => s.mapEngine);
  const selected = usePlaces((s) => s.places.find((p) => p.key === s.selectedKey) ?? null);
  // Once, at mount: a later fix never moves a map the user may have panned (D9).
  const [camera] = useState(() => initialCamera(coords, selected));

  const Engine = ENGINES[resolveEngine(preferred ?? remoteDefault)] ?? MapLibreMap;
  const onPressStation = useCallback((id: string) => setOpenId(id), []);
  const close = useCallback(() => setOpenId(null), []);
  const onSaved = useCallback(() => {
    setOpenId(null);
    router.navigate('/');
  }, [router]);

  const station = openId === null ? null : (snapshot?.byId.get(openId) ?? null);
  // A station that left the feed closes its sheet for good, so it cannot reopen by
  // itself when it comes back (review pass 1, N4). Set during render, as React's
  // "adjusting state when a prop changes" pattern.
  if (openId !== null && snapshot !== null && station === null) setOpenId(null);
  const network = station
    ? (providers.find((p) => p.id === station.provider)?.name ?? station.provider)
    : '';

  const subtitle =
    snapshot === null
      ? t('map.loading')
      : [
          total === 1 ? t('map.countOne') : t('map.count', { n: total }),
          t('map.withValue', { n: withValue, param: t(`pollutants.${param}.name`) }),
        ].join(t('now.separator'));

  const retry = { label: t('map.retry'), onPress: () => void query.refetch() };
  const banner =
    query.status !== 'error' ? null : snapshot === null ? (
      <Banner
        tone="info"
        icon="cloud-offline-outline"
        message={t('errors.noData')}
        action={retry}
      />
    ) : (
      <Banner
        tone="info"
        icon="cloud-offline-outline"
        // "Could not refresh", never "offline" (Task 14, D8).
        message={t('map.offline', { time: clockText(t, snapshot.fetchedAt) })}
        action={retry}
      />
    );

  return (
    <Screen title={t('tabs.map')} subtitle={subtitle}>
      <MapOverlay
        param={param}
        onParam={setParam}
        mapLabel={t('map.label', { n: total })}
        banner={banner}
      >
        <Engine
          features={features}
          theme={theme}
          userLocation={coords}
          initialCenter={camera.center}
          initialZoom={camera.zoom}
          onPressStation={onPressStation}
        />
      </MapOverlay>
      <StationSheet
        station={station}
        network={network}
        param={param}
        now={now}
        onClose={close}
        onSaved={onSaved}
      />
    </Screen>
  );
}
