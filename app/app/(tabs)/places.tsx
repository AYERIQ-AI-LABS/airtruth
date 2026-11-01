import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import Sortable from 'react-native-sortables';
import { useTranslation } from 'react-i18next';

import { Banner } from '../../src/components/Banner';
import { PlaceListRow } from '../../src/components/PlaceListRow';
import { Screen } from '../../src/components/Screen';
import { useLocation } from '../../src/hooks/useLocation';
import { useStationsSnapshot } from '../../src/hooks/useNearest';
import { usePlaceReading } from '../../src/hooks/usePlaceReading';
import { placeDetail, placeRowLabel, placeSummary, placeTitle } from '../../src/places/text';
import { usePlaces, type Place } from '../../src/store/places';
import { useTheme } from '../../src/theme/useTheme';

/**
 * The Places tab (spec §7.2, Task 15): the current location pinned on top when
 * permission is on, then the saved places. A tap opens the place on Now; a left
 * swipe deletes; a long press drags to reorder; TalkBack gets the same as actions.
 */
export default function PlacesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const places = usePlaces((s) => s.places);
  const selectedKey = usePlaces((s) => s.selectedKey);
  const location = useLocation();
  const { snapshot, query } = useStationsSnapshot();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();

  const openOnNow = useCallback(
    (key: string | null) => {
      usePlaces.getState().select(key);
      router.navigate('/');
    },
    [router],
  );
  // Swaps a place with its neighbour: the Move up / Move down actions (D10).
  const move = useCallback((index: number, by: -1 | 1) => {
    const keys = usePlaces.getState().places.map((p) => p.key);
    const other = index + by;
    const [a, b] = [keys[index], keys[other]];
    if (a === undefined || b === undefined) return;
    keys[index] = b;
    keys[other] = a;
    usePlaces.getState().reorder(keys);
  }, []);

  // "When permission is on" (spec §7.2, D13); Now explains a denied location.
  const pinned =
    location.status === 'granted' || (location.status === 'asking' && location.coords !== null);
  return (
    <Screen
      title={t('places.title')}
      // Settings is reached from here (spec §7.8; Task 18, D16).
      action={{
        icon: 'settings-outline',
        label: t('settings.open'),
        onPress: () => router.push('/settings'),
      }}
    >
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        ref={scrollRef}
        contentContainerStyle={styles.content}
      >
        {snapshot === null && query.status === 'error' ? (
          <Banner
            tone="info"
            icon="cloud-offline-outline"
            message={t('errors.noData')}
            action={{ label: t('now.error.retry'), onPress: () => void query.refetch() }}
          />
        ) : null}
        {pinned ? (
          <CurrentRow
            located={location.coords !== null}
            selected={selectedKey === null}
            onPress={() => openOnNow(null)}
          />
        ) : null}
        {places.length === 0 ? (
          <Text style={[styles.note, { color: colors.muted }]}>{t('places.empty')}</Text>
        ) : (
          <Sortable.Grid
            columns={1}
            data={places}
            keyExtractor={(p) => p.key}
            scrollableRef={scrollRef}
            onDragEnd={({ data }) => usePlaces.getState().reorder(data.map((p) => p.key))}
            renderItem={({ item, index }) => (
              <SavedRow
                place={item}
                selected={item.key === selectedKey}
                onPress={() => openOnNow(item.key)}
                onMoveUp={index > 0 ? () => move(index, -1) : undefined}
                onMoveDown={index < places.length - 1 ? () => move(index, 1) : undefined}
              />
            )}
          />
        )}
        {places.length > 1 ? (
          <Text style={[styles.note, { color: colors.muted }]}>{t('places.hint')}</Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('places.addLabel')}
          onPress={() => router.push('/search')}
          style={[styles.add, { borderColor: colors.border }]}
        >
          <Text style={[styles.addText, { color: colors.text }]}>{t('places.add')}</Text>
        </Pressable>
      </Animated.ScrollView>
    </Screen>
  );
}

function CurrentRow({
  located,
  selected,
  onPress,
}: {
  /** A fix is in hand; without one the row is still locating. */
  located: boolean;
  selected: boolean;
  onPress(): void;
}) {
  const { t } = useTranslation();
  const reading = usePlaceReading(null);
  const name = t('places.current');
  const summary = reading ? placeSummary(reading) : null;
  // No reading: still locating without a fix, else the stations are loading (review M1).
  const waiting = located
    ? { detail: t('now.place.loading'), label: t('now.place.labelLoading', { name }) }
    : { detail: t('places.finding'), label: t('places.labelFinding', { name }) };
  return (
    <PlaceListRow
      title={placeTitle(t, name, reading)}
      detail={reading ? placeDetail(t, reading) : waiting.detail}
      aqi={summary?.aqi ?? null}
      label={reading ? placeRowLabel(t, name, reading) : waiting.label}
      selected={selected}
      onPress={onPress}
    />
  );
}

function SavedRow({
  place,
  selected,
  onPress,
  onMoveUp,
  onMoveDown,
}: {
  place: Place;
  selected: boolean;
  onPress(): void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const { t } = useTranslation();
  const reading = usePlaceReading(place);
  const summary = reading ? placeSummary(reading) : null;
  return (
    <PlaceListRow
      title={placeTitle(t, place.name, reading)}
      detail={reading ? placeDetail(t, reading) : t('now.place.loading')}
      aqi={summary?.aqi ?? null}
      label={
        reading
          ? placeRowLabel(t, place.name, reading, place.alerts)
          : t('now.place.labelLoading', { name: place.name })
      }
      alerts={place.alerts}
      selected={selected}
      onPress={onPress}
      onDelete={() => usePlaces.getState().remove(place.key)}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
      deleteLabel={t('places.deleteLabel', { name: place.name })}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  note: { marginTop: 12, fontSize: 14 },
  add: {
    marginTop: 12,
    minHeight: 44,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
  },
  addText: { fontSize: 15, fontWeight: '600' },
});
