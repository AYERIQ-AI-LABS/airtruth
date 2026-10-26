import Ionicons from '@expo/vector-icons/Ionicons';
import { MAX_PLACES, kindOf } from '@airtruth/aqi';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useProviders } from '../src/api/queries';
import { Banner } from '../src/components/Banner';
import { SearchResult } from '../src/components/SearchResult';
import { useLocation } from '../src/hooks/useLocation';
import { locationIssue } from '../src/hooks/useNowReading';
import { useSearch } from '../src/hooks/useSearch';
import { clockText } from '../src/format';
import { bandName, placeLabel } from '../src/now/text';
import type { CityResult, StationResult } from '../src/search/index';
import { PlacesFullError, usePlaces, type NewPlace } from '../src/store/places';
import type { LocationSnapshot } from '../src/store/location';
import { useTheme } from '../src/theme/useTheme';

/**
 * The Search modal (spec §7.3, Task 15): "Use my current location", then the
 * cities, then the stations grouped by city. Picking one saves it (or finds it
 * already saved), selects it and closes (D7); the first row shows the live current
 * location instead (D8).
 */
export default function SearchScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  // The permission cannot be asked for again: offer the phone's settings, as Now does
  // (review pass 2, N-N2).
  const [blocked, setBlocked] = useState(false);
  const results = useSearch(query);
  const { providers } = useProviders();
  const location = useLocation();

  // The modal can close while the location prompt is open; an answer that lands
  // after that saves nothing and navigates nowhere (review pass 1, M7).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const saved = (save: () => void) => {
    try {
      save();
      setMessage(null);
      router.back();
    } catch (e) {
      setBlocked(false);
      setMessage(
        e instanceof PlacesFullError ? t('search.full', { max: MAX_PLACES }) : t('search.failed'),
      );
    }
  };
  const pick = (p: NewPlace) => saved(() => usePlaces.getState().addAndSelect(p));

  // D8 (owner, 26 October: option c): show the live current location on Now and save
  // nothing, as the pinned Places row does. Without permission the tap asks first (a
  // user tap may prompt); a grant whose first fix is late still counts, since Now
  // waits for it (Task 14, D10). A denial or services off says why and stays open.
  const showCurrent = async () => {
    if (location.status !== 'granted') {
      const answer = await location.request();
      if (!mounted.current) return;
      const granted =
        answer.status === 'granted' || (answer.status === 'unavailable' && answer.servicesEnabled);
      if (!granted) {
        setMessage(whyNot(answer));
        setBlocked(answer.status === 'denied' && !answer.canAskAgain);
        return;
      }
    }
    usePlaces.getState().select(null);
    setMessage(null);
    router.back();
  };
  const whyNot = (answer: LocationSnapshot) =>
    // Any denial, a prompt just declined included, means the permission is off; Now's
    // "Use my location" wording would offer what was just refused (review pass 1, M2).
    t(locationIssue(answer) === 'denied' ? 'now.location.blocked' : 'now.location.servicesOff');

  // A subtitle names the band next to the square's colour (review pass 1, I1). The
  // label already says the band, or "no reading", so it leaves both out (N1).
  const network = (s: StationResult) =>
    providers.find((p) => p.id === s.station.provider)?.name ?? s.station.provider;
  const stationDetail = (s: StationResult, forLabel = false) => {
    const parts = [network(s), t(`now.kind.${kindOf(s.station)}`)];
    if (!forLabel) parts.push(s.aqi ? bandName(t, s.aqi) : t('now.city.noReading'));
    return parts.join(t('now.separator'));
  };
  const cityDetail = (c: CityResult, forLabel = false) => {
    const parts: string[] = [];
    if (c.aqi === null) {
      if (!forLabel) parts.push(t('now.city.noReading'));
    } else {
      if (!forLabel) parts.push(bandName(t, c.aqi));
      parts.push(c.count === 1 ? t('search.monitorsOne') : t('search.monitors', { n: c.count }));
    }
    if (c.near !== null) parts.push(t('search.near', { station: c.near }));
    return parts.join(t('now.separator'));
  };
  const label = (name: string, aqi: StationResult['aqi'], detail: string) =>
    detail === ''
      ? placeLabel(t, name, aqi)
      : t('search.resultLabel', { label: placeLabel(t, name, aqi), detail });
  const cityName = (c: CityResult) =>
    c.near === null ? c.group.city : t('search.cityNear', { city: c.group.city, station: c.near });

  const insets = useSafeAreaInsets();
  const blank = query.trim() === '';
  const heading = [styles.heading, { color: colors.muted }];
  return (
    // The stack header handles the top inset, so no SafeAreaView here.
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ title: t('search.title') }} />
      <ScrollView
        testID="search-scroll"
        keyboardShouldPersistTaps="handled"
        // Clear of the Android navigation bar (device check F2).
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
      >
        <TextInput
          accessibilityLabel={t('search.inputLabel')}
          placeholder={t('search.placeholder')}
          placeholderTextColor={colors.muted}
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={[
            styles.input,
            { backgroundColor: colors.surface2, borderColor: colors.border, color: colors.text },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('search.useCurrent')}
          onPress={() => void showCurrent()}
          style={[styles.current, { borderBottomColor: colors.border }]}
        >
          <Ionicons name="locate-outline" size={18} color={colors.text} />
          <Text style={[styles.currentText, { color: colors.text }]}>{t('search.useCurrent')}</Text>
        </Pressable>
        {message ? (
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[styles.message, { color: colors.text }]}
          >
            {message}
          </Text>
        ) : null}
        {message && blocked ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('now.location.openSettings')}
            onPress={() => void Linking.openSettings()}
            style={[styles.settings, { borderColor: colors.border }]}
          >
            <Text style={[styles.currentText, { color: colors.text }]}>
              {t('now.location.openSettings')}
            </Text>
          </Pressable>
        ) : null}
        {results.status === 'loading' ? (
          <Text style={[styles.note, { color: colors.muted }]}>{t('search.loading')}</Text>
        ) : null}
        {results.status === 'error' ? (
          <Banner
            tone="info"
            icon="cloud-offline-outline"
            message={t('errors.noData')}
            action={{ label: t('now.error.retry'), onPress: results.retry }}
          />
        ) : null}
        {results.offline && results.fetchedAt !== null ? (
          <Banner
            tone="info"
            icon="cloud-offline-outline"
            message={t('search.offline', { time: clockText(t, results.fetchedAt) })}
            action={{ label: t('now.error.retry'), onPress: results.retry }}
          />
        ) : null}
        {/* Cities first: someone typing a city name sees the city (device check F1). */}
        {results.cities.length > 0 ? (
          <Text accessibilityRole="header" style={heading}>
            {t('search.cities')}
          </Text>
        ) : null}
        {results.cities.map((c) => {
          const detail = cityDetail(c);
          return (
            <SearchResult
              key={c.key}
              title={c.group.city}
              subtitle={detail}
              aqi={c.aqi}
              label={label(c.group.city, c.aqi, cityDetail(c, true))}
              // The saved centroid is what findCity matches later (Task 13).
              onPress={() =>
                pick({
                  kind: 'city',
                  name: c.group.city,
                  city: c.group.city,
                  lat: c.group.centroid.lat,
                  lon: c.group.centroid.lon,
                  alerts: false,
                })
              }
            />
          );
        })}
        {results.sections.map((section) => (
          <View key={section.city.key}>
            <Text accessibilityRole="header" style={heading}>
              {section.stations.length === 1
                ? t('search.matchesOne', { city: cityName(section.city) })
                : t('search.matches', {
                    city: cityName(section.city),
                    n: section.stations.length,
                  })}
            </Text>
            {section.stations.map((s) => {
              const detail = stationDetail(s);
              return (
                <SearchResult
                  key={s.key}
                  title={s.station.name}
                  subtitle={detail}
                  aqi={s.aqi}
                  label={label(s.station.name, s.aqi, stationDetail(s, true))}
                  onPress={() =>
                    pick({
                      kind: 'station',
                      name: s.station.name,
                      provider: s.station.provider,
                      stationId: s.station.id,
                      lat: s.station.lat,
                      lon: s.station.lon,
                      alerts: false,
                    })
                  }
                />
              );
            })}
          </View>
        ))}
        {!blank &&
        results.status === 'ready' &&
        results.cities.length === 0 &&
        results.stations.length === 0 ? (
          <Text style={[styles.note, { color: colors.muted }]}>
            {t('search.noMatch', { query: query.trim() })}
          </Text>
        ) : null}
        <Text style={[styles.hint, { color: colors.muted }]}>{t('search.hint')}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16 },
  input: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    minHeight: 44,
  },
  current: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  currentText: { fontSize: 15, fontWeight: '600' },
  heading: {
    marginTop: 16,
    marginBottom: 4,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  message: { marginTop: 12, fontSize: 14 },
  settings: {
    marginTop: 8,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  note: { marginTop: 12, fontSize: 14 },
  hint: { marginTop: 20, fontSize: 13, textAlign: 'center' },
});
