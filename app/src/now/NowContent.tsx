import Ionicons from '@expo/vector-icons/Ionicons';
import {
  ageMinutes,
  computeAqi,
  concentrationsOf,
  kindOf,
  MAX_PLACES,
  NOW_STALE_MINUTES,
  pointsFromRows,
  trendArrow,
  type AqiResult,
  type Group,
  type Nearest,
  type Station,
} from '@airtruth/aqi';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useLast24h, useProviders } from '../api/queries';
import { AdviceCard } from '../components/AdviceCard';
import { AqiBlock, AqiBlockEmpty } from '../components/AqiBlock';
import { Banner } from '../components/Banner';
import { NoMonitor } from '../components/NoMonitor';
import { BandSquare, PlaceRow } from '../components/PlaceRow';
import { Skeleton } from '../components/Skeleton';
import { Tile, Tiles } from '../components/Tiles';
import { ageText, clockText, distanceText, listText } from '../format';
import { useLocation } from '../hooks/useLocation';
import { useStaleAlternative, useStationsSnapshot } from '../hooks/useNearest';
import { useNow } from '../hooks/useNow';
import {
  locationIssue,
  readingAt,
  selectReading,
  type NowCommon,
  type NowState,
  type PlaceReading,
} from '../hooks/useNowReading';
import { PlacesFullError, usePlaces, type NewPlace } from '../store/places';
import { useSettings } from '../store/settings';
import { useTheme } from '../theme/useTheme';
import {
  asOf,
  bandName,
  cityAverageText,
  cityLabel,
  leads,
  placeLabel,
  readAt,
  stationLabel,
  stationLine,
} from './text';

/** OAQ's page for hosting a monitor (spec §7.6). */
export const HOST_URL = 'https://oaq.notf.in/own';

type DataState = PlaceReading & NowCommon;
type DeniedState = Extract<NowState, { kind: 'denied' }>;

/** Every Now state, picked by `kind` (Task 13, D7; Task 14). */
export function NowContent({ state, onRetry }: { state: NowState; onRetry(): void }) {
  const { t } = useTranslation();
  const reading = state.kind === 'reading' ? state : null;
  // Called on every render; it returns null unless the station is over 90 minutes old.
  const alternative = useStaleAlternative(reading?.station ?? null, reading?.at ?? null);
  switch (state.kind) {
    case 'loading':
      return <Skeleton />;
    case 'error':
      return (
        <Banner
          tone="info"
          icon="cloud-offline-outline"
          message={t(state.message)}
          action={{ label: t('now.error.retry'), onPress: onRetry }}
        />
      );
    case 'denied':
      return <DeniedView state={state} />;
    default:
      return <PlaceView state={state} alternative={alternative} />;
  }
}

type SaveAction = 'monitor' | 'city';

/**
 * Saves a place and selects it; a full list shows its message instead (Task 14, D7,
 * D24). The message belongs to the action and the state it was raised in, so it never
 * shows under another view after the state changes (review pass 2, #5).
 */
function useSaveAndSelect(kind: DataState['kind']) {
  const [error, setError] = useState<{
    action: SaveAction;
    kind: DataState['kind'];
    message: string;
  } | null>(null);
  const { t } = useTranslation();
  const full = { monitor: 'now.stale.full', city: 'now.noMonitor.full' } as const;
  const save = (p: NewPlace, action: SaveAction) => {
    try {
      const { add, select } = usePlaces.getState();
      select(add(p).key);
      setError(null);
    } catch (e) {
      const message =
        e instanceof PlacesFullError ? t(full[action], { max: MAX_PLACES }) : t('now.stale.failed');
      setError({ action, kind, message });
    }
  };
  const errorFor = (action: SaveAction): string | null =>
    error && error.action === action && error.kind === kind ? error.message : null;
  return { save, errorFor };
}

/**
 * "Use my location": prompt, and on a grant show the current location (D10). A grant
 * whose first fix outlasts the 10 s wait resolves `unavailable` with services on; the
 * permission is granted and the fix may still land, so that switches too (review pass 1,
 * #4). Services still off, or a refusal, keeps the selected place.
 */
function useAskForLocation() {
  const { request } = useLocation();
  return async () => {
    const result = await request();
    const granted =
      result.status === 'granted' || (result.status === 'unavailable' && result.servicesEnabled);
    if (granted) usePlaces.getState().select(null);
  };
}

function LocationBanner({
  reason,
  canAskAgain,
}: {
  reason: DeniedState['reason'];
  canAskAgain: boolean;
}) {
  const { t } = useTranslation();
  const { refresh } = useLocation();
  const ask = useAskForLocation();
  const notice =
    reason === 'denied'
      ? canAskAgain
        ? { message: t('now.location.off'), label: t('now.location.use'), onPress: ask }
        : {
            message: t('now.location.blocked'),
            label: t('now.location.openSettings'),
            onPress: () => void Linking.openSettings(),
          }
      : reason === 'services_off'
        ? // request() can show Google's "Location Accuracy" dialog; the copy names no
          // mechanism and promises nothing about it (Task 13 device check, D11).
          { message: t('now.location.servicesOff'), label: t('now.location.turnOn'), onPress: ask }
        : {
            message: t('now.location.noFix'),
            label: t('now.location.retry'),
            onPress: () => void refresh(),
          };
  return (
    <Banner
      tone="info"
      icon="location-outline"
      message={notice.message}
      action={{ label: notice.label, onPress: () => void notice.onPress() }}
    />
  );
}

/** No place is selected and the current location cannot be used: say why, offer the places. */
function DeniedView({ state }: { state: DeniedState }) {
  return (
    <View>
      <LocationBanner reason={state.reason} canAskAgain={state.canAskAgain} />
      <PlacePicker />
    </View>
  );
}

/** A picker row's AQI and age; null AQI for no reading, no monitor or no city reading. */
function rowOf(r: PlaceReading): { aqi: AqiResult | null; age: number | null } {
  if (r.kind === 'reading') return { aqi: r.aqi, age: r.ageMinutes };
  if (r.kind === 'city') return { aqi: r.average?.aqi ?? null, age: r.ageMinutes };
  return { aqi: null, age: null };
}

/** The saved places with their readings, to pick one (spec §7.1, D10). */
function PlacePicker() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const places = usePlaces((s) => s.places);
  const { snapshot, query } = useStationsSnapshot();
  const now = useNow();
  // Which monitor each place gets, once per data update; ages once per minute (#67).
  const selections = useMemo(
    () =>
      places.map((place) => ({
        place,
        selection: snapshot ? selectReading(place, snapshot, null) : null,
      })),
    [places, snapshot],
  );
  const rows = useMemo(
    () =>
      selections.map(({ place, selection }) => ({
        place,
        ...(selection ? rowOf(readingAt(selection, now)) : { aqi: null, age: null }),
      })),
    [selections, now],
  );
  return (
    <View>
      {/* No stations yet: the rows wait, and a failed load says so (review pass 2, #1). */}
      {snapshot === null && query.status === 'error' ? (
        <Banner
          tone="info"
          icon="cloud-offline-outline"
          message={t('errors.noData')}
          action={{ label: t('now.error.retry'), onPress: () => void query.refetch() }}
        />
      ) : null}
      <Text style={[styles.section, { color: colors.muted }]}>
        {t(places.length > 0 ? 'now.location.pick' : 'now.location.noPlaces')}
      </Text>
      {rows.map(({ place, aqi, age }) => (
        <PlaceRow
          key={place.key}
          name={place.name}
          detail={
            snapshot === null
              ? t('now.place.loading')
              : aqi
                ? [bandName(t, aqi), ageText(t, age, 'short')].join(t('now.separator'))
                : t('now.place.noReading')
          }
          aqi={aqi}
          label={
            snapshot === null
              ? t('now.place.labelLoading', { name: place.name })
              : placeLabel(t, place.name, aqi, age)
          }
          onPress={() => usePlaces.getState().select(place.key)}
        />
      ))}
      <OutlineButton label={t('now.location.search')} onPress={() => router.push('/search')} />
    </View>
  );
}

function OutlineButton({ label, onPress }: { label: string; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.button, { borderColor: colors.border }]}
    >
      <Text style={[styles.buttonText, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

/** Over a selected place, the soft "use my location" when the location is off (D10). */
function SelectedPlaceLocation() {
  const location = useLocation();
  const issue = locationIssue(location);
  if (issue !== 'denied' && issue !== 'services_off') return null;
  return <LocationBanner reason={issue} canAskAgain={location.canAskAgain} />;
}

function Header({
  title,
  subtitle,
  shareable,
}: {
  title: string;
  subtitle: string | null;
  shareable: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text>
        ) : null}
      </View>
      {shareable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('now.share')}
          onPress={() => router.push('/share')}
          style={[styles.share, { backgroundColor: colors.surface2 }]}
        >
          <Ionicons name="share-outline" size={20} color={colors.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** "Checked at 7:14 am", and which networks sent nothing new (D9, #73). */
function Checked({ state }: { state: DataState }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { providers } = useProviders();
  const failed = providers.filter((p) => state.failedProviders.includes(p.id)).map((p) => p.name);
  return (
    <View>
      {/* Offline, the could-not-refresh banner gives the time instead (review pass 1, #9). */}
      {state.offline ? null : (
        <Text style={[styles.checked, { color: colors.muted }]}>
          {t('now.checked', { time: clockText(t, state.fetchedAt) })}
        </Text>
      )}
      {failed.length > 0 ? (
        <Text style={[styles.checked, { color: colors.muted }]}>
          {t('now.noNewData', { networks: listText(t, failed) })}
        </Text>
      ) : null}
    </View>
  );
}

function headerFor(t: ReturnType<typeof useTranslation>['t'], state: DataState) {
  const title = state.place?.name ?? t('now.currentLocation');
  switch (state.kind) {
    case 'reading':
      return {
        title,
        subtitle: stationLine(t, state.station, state.distanceKm, state.ageMinutes),
        shareable: true,
      };
    case 'no_reading':
      return {
        title,
        subtitle: state.station
          ? stationLine(t, state.station, state.distanceKm, state.ageMinutes)
          : null,
        shareable: false,
      };
    case 'city':
      return {
        title,
        subtitle: state.average
          ? [cityAverageText(t, state.average.count), ageText(t, state.ageMinutes, 'short')].join(
              t('now.separator'),
            )
          : state.city,
        shareable: state.average !== null,
      };
    case 'no_monitor':
      return { title, subtitle: null, shareable: false };
  }
}

/** Any state with a place or position: header, notices, then the reading itself. */
function PlaceView({ state, alternative }: { state: DataState; alternative: Nearest | null }) {
  const { t } = useTranslation();
  const header = headerFor(t, state);
  const stale = state.kind === 'reading' && state.stale;
  return (
    <View>
      <Header {...header} />
      <Checked state={state} />
      {state.offline ? (
        <Banner
          tone="info"
          icon="cloud-offline-outline"
          // "Could not refresh", never "offline" or "live" (anywhere on this screen): the HTTP cache can answer a
          // refetch, and all feeds failing looks the same (D8).
          message={t('now.offline.banner', { time: clockText(t, state.fetchedAt) })}
        />
      ) : null}
      {state.place ? <SelectedPlaceLocation /> : null}
      {state.kind === 'reading' && stale ? (
        <Banner
          tone="warn"
          icon="warning-outline"
          message={[
            Number.isFinite(state.ageMinutes)
              ? t('now.stale.banner', { age: ageText(t, state.ageMinutes, 'short') })
              : t('now.stale.future'),
            ...(alternative ? [t('now.stale.withAlternative')] : []),
          ].join(' ')}
          // The age changes every minute; the live region's label must not (review pass 1, #3).
          label={[
            Number.isFinite(state.ageMinutes)
              ? t('now.stale.bannerLabel', { minutes: NOW_STALE_MINUTES })
              : t('now.stale.future'),
            ...(alternative ? [t('now.stale.withAlternative')] : []),
          ].join(' ')}
        />
      ) : null}
      <View testID="now-content">
        <Body state={state} alternative={stale ? alternative : null} />
      </View>
    </View>
  );
}

/** The advice group: the saved default, until a chip picks another for this view (D5). */
function useGroup(): [Group, (g: Group) => void] {
  const saved = useSettings((s) => s.group);
  const [choice, setChoice] = useState<{ over: Group; group: Group } | null>(null);
  // A choice holds only while the default it was made over is still the default.
  const group = choice && choice.over === saved ? choice.group : saved;
  return [group, (g) => setChoice({ over: saved, group: g })];
}

function Body({ state, alternative }: { state: DataState; alternative: Nearest | null }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [group, setGroup] = useGroup();
  const { save, errorFor } = useSaveAndSelect(state.kind);
  const openScale = () => router.push('/explainer');
  switch (state.kind) {
    case 'reading': {
      const { station, aqi, stale, ageMinutes: age } = state;
      const when = stale || state.offline ? readAt(station, age) : null;
      return (
        <View>
          <AqiBlock
            aqi={aqi}
            meta={
              (stale ? asOf(t, station, age) : null) ??
              [leads(t, aqi), t('now.aqi.tapForScale')].join(t('now.separator'))
            }
            label={stationLabel(t, aqi, station, age)}
            onPress={openScale}
            dimmed={state.offline}
          />
          {alternative ? (
            <Alternative
              alternative={alternative}
              from={state.place?.name ?? null}
              onUse={() =>
                save(
                  {
                    kind: 'station',
                    name: alternative.station.name,
                    provider: alternative.station.provider,
                    stationId: alternative.station.id,
                    lat: alternative.station.lat,
                    lon: alternative.station.lon,
                    alerts: false,
                  },
                  'monitor',
                )
              }
              error={errorFor('monitor')}
            />
          ) : null}
          <AdviceCard
            band={aqi.band}
            group={group}
            onGroup={setGroup}
            title={
              when === null
                ? t('now.advice.title')
                : t('now.advice.titleAt', { time: clockText(t, when) })
            }
          />
          <Tiles
            concentrations={concentrationsOf(station)}
            extra={<TrendTile station={station} />}
          />
        </View>
      );
    }
    case 'city':
      if (state.average === null) {
        return (
          <AqiBlockEmpty
            title={t('now.city.noReading')}
            detail={t('now.city.noReadingDetail', { city: state.city })}
          />
        );
      }
      return (
        <View>
          <AqiBlock
            aqi={state.average.aqi}
            meta={[
              leads(t, state.average.aqi),
              t('now.aqi.range', {
                min: state.average.min,
                max: state.average.maxCapped ? t('now.aqi.capped') : state.average.max,
              }),
            ].join(t('now.separator'))}
            label={cityLabel(t, state.average, state.city, state.ageMinutes)}
            onPress={openScale}
            dimmed={state.offline}
          />
          <AdviceCard
            band={state.average.aqi.band}
            group={group}
            onGroup={setGroup}
            title={t('now.advice.title')}
          />
        </View>
      );
    case 'no_reading':
      return (
        <AqiBlockEmpty
          title={t('now.noReading.title')}
          detail={
            state.station
              ? t('now.noReading.station', { station: state.station.name })
              : t('now.noReading.gone')
          }
        />
      );
    case 'no_monitor': {
      const near = state.nearestCity;
      return (
        <View>
          <NoMonitor
            title={
              state.place
                ? t('now.noMonitor.titlePlace', { place: state.place.name })
                : t('now.noMonitor.titleHere')
            }
            nearest={
              near
                ? {
                    name: near.city,
                    detail: t('now.noMonitor.away', {
                      band: bandName(t, near.aqi),
                      distance: distanceText(t, near.distanceKm),
                    }),
                    aqi: near.aqi,
                    label: placeLabel(t, near.city, near.aqi),
                  }
                : null
            }
            onOpenCity={() => {
              if (!near) return;
              // The saved centroid is what findCity matches later (Task 13, D5).
              save(
                {
                  kind: 'city',
                  name: near.city,
                  city: near.city,
                  lat: near.group.centroid.lat,
                  lon: near.group.centroid.lon,
                  alerts: false,
                },
                'city',
              );
            }}
            onSearch={() => router.push('/search')}
            onHost={() => void Linking.openURL(HOST_URL)}
          />
          <ErrorLine text={errorFor('city')} />
        </View>
      );
    }
  }
}

function ErrorLine({ text }: { text: string | null }) {
  const { colors } = useTheme();
  if (text === null) return null;
  return (
    <Text accessibilityRole="alert" style={[styles.error, { color: colors.text }]}>
      {text}
    </Text>
  );
}

/** "Nearest reporting monitor" under a stale reading, with "Use this monitor" (D6, D7). */
function Alternative({
  alternative,
  from,
  onUse,
  error,
}: {
  alternative: Nearest;
  /** The place the distance is from; null: the user. */
  from: string | null;
  onUse(): void;
  error: string | null;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const now = useNow();
  const { station, distanceKm } = alternative;
  const aqi = computeAqi(concentrationsOf(station));
  const distance = distanceText(t, distanceKm);
  // The band name in text next to the square's colour (.claude/rules/app.md; review #5).
  const detail = [
    ...(aqi ? [bandName(t, aqi)] : []),
    t(`now.kind.${kindOf(station)}`),
    from ? t('now.stale.from', { distance, name: from }) : t('now.stale.away', { distance }),
    ageText(t, ageMinutes(station, now), 'short'),
  ].join(t('now.separator'));
  return (
    <View
      testID="alternative"
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.muted }]}>
        {t('now.stale.alternative')}
      </Text>
      <View style={styles.altRow}>
        <View style={styles.headerText}>
          <Text style={[styles.altName, { color: colors.text }]}>{station.name}</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>{detail}</Text>
        </View>
        <View accessible accessibilityLabel={aqi ? placeLabel(t, station.name, aqi) : undefined}>
          <BandSquare aqi={aqi} />
        </View>
      </View>
      <OutlineButton label={t('now.stale.use')} onPress={onUse} />
      <ErrorLine text={error} />
    </View>
  );
}

/** "vs 3 h ago": the latest reading against the one 3 hours before it (Task 5, D13). */
function TrendTile({ station }: { station: Station }) {
  const { t } = useTranslation();
  const { data } = useLast24h(station.provider, station.id);
  const now = useNow();
  // The rows once per fetch; the comparison once per minute.
  const points = useMemo(
    () => (data ? pointsFromRows(data.meta.columns, data.data) : null),
    [data],
  );
  const arrow = useMemo(() => (points ? trendArrow(points, now) : null), [points, now]);
  const name = t('now.tiles.trend');
  const value = arrow ? t(`now.tiles.${arrow}`) : t('now.tiles.none');
  return (
    <Tile
      name={name}
      value={value}
      label={t('now.tiles.label', { name, value: arrow ? value : t('now.tiles.noneLabel') })}
    />
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 4 },
  headerText: { flex: 1 },
  title: { fontSize: 22, fontWeight: '700' },
  subtitle: { fontSize: 13, marginTop: 2 },
  share: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checked: { fontSize: 12, marginTop: 4 },
  section: { fontSize: 14, marginTop: 16 },
  button: {
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  buttonText: { fontSize: 15, fontWeight: '600' },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginTop: 8 },
  cardTitle: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
  altRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  altName: { fontSize: 16, fontWeight: '700' },
  error: { fontSize: 14, marginTop: 8 },
});
