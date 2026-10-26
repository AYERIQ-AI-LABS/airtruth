import Ionicons from '@expo/vector-icons/Ionicons';
import { MAX_PLACES, kindOf } from '@airtruth/aqi';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useProviders } from '../src/api/queries';
import { Banner } from '../src/components/Banner';
import { SearchResult } from '../src/components/SearchResult';
import { useLocation } from '../src/hooks/useLocation';
import { locationIssue } from '../src/hooks/useNowReading';
import { useSearch } from '../src/hooks/useSearch';
import { placeLabel } from '../src/now/text';
import type { CityResult, StationResult } from '../src/search/index';
import { PlacesFullError, usePlaces, type NewPlace } from '../src/store/places';
import type { LocationSnapshot } from '../src/store/location';
import { useTheme } from '../src/theme/useTheme';

/**
 * The Search modal (spec §7.3, Task 15): "Use my current location", then the
 * stations grouped by city, then the cities. Picking one saves it (or finds it
 * already saved), selects it and closes (D7, D8).
 */
export default function SearchScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const results = useSearch(query);
  const { providers } = useProviders();
  const location = useLocation();

  const saved = (save: () => void) => {
    try {
      save();
      setMessage(null);
      router.back();
    } catch (e) {
      setMessage(
        e instanceof PlacesFullError ? t('search.full', { max: MAX_PLACES }) : t('search.failed'),
      );
    }
  };
  const pick = (p: NewPlace) => saved(() => usePlaces.getState().addAndSelect(p));

  // D8: the current fix, else ask (a user tap may prompt) and use the answer's fix.
  const saveCurrent = async () => {
    let at = location.status === 'granted' ? location.coords : null;
    if (at === null) {
      const answer = await location.request();
      at = answer.coords;
      if (at === null) {
        setMessage(whyNoFix(answer));
        return;
      }
    }
    const fix = at;
    const name = t('search.currentLocationName');
    saved(() => {
      const { places, relocate, select, addAndSelect } = usePlaces.getState();
      // One "Current location" point, moved to each new fix, never a second slot.
      const point = places.find((p) => p.kind === 'point' && p.name === name);
      if (point) {
        relocate(point.key, fix);
        select(point.key);
      } else {
        addAndSelect({ kind: 'point', name, lat: fix.lat, lon: fix.lon, alerts: false });
      }
    });
  };
  const whyNoFix = (answer: LocationSnapshot) => {
    const issue = locationIssue(answer);
    if (issue === 'denied') {
      return t(answer.canAskAgain ? 'now.location.off' : 'now.location.blocked');
    }
    return t(issue === 'services_off' ? 'now.location.servicesOff' : 'now.location.noFix');
  };

  const network = (s: StationResult) =>
    providers.find((p) => p.id === s.station.provider)?.name ?? s.station.provider;
  const stationDetail = (s: StationResult) => {
    const parts = [network(s), t(`now.kind.${kindOf(s.station)}`)];
    if (s.aqi === null) parts.push(t('now.city.noReading'));
    return parts.join(t('now.separator'));
  };
  const cityDetail = (c: CityResult) => {
    const parts = [
      c.count === 0
        ? t('now.city.noReading')
        : c.count === 1
          ? t('search.monitorsOne')
          : t('search.monitors', { n: c.count }),
    ];
    if (c.near !== null) parts.push(t('search.near', { station: c.near }));
    return parts.join(t('now.separator'));
  };
  const label = (name: string, aqi: StationResult['aqi'], detail: string) =>
    t('search.resultLabel', { label: placeLabel(t, name, aqi), detail });

  const blank = query.trim() === '';
  const heading = [styles.heading, { color: colors.muted }];
  return (
    // The stack header handles the top inset, so no SafeAreaView here.
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ title: t('search.title') }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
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
          onPress={() => void saveCurrent()}
          style={[styles.current, { borderBottomColor: colors.border }]}
        >
          <Ionicons name="locate-outline" size={18} color={colors.text} />
          <Text style={[styles.currentText, { color: colors.text }]}>{t('search.useCurrent')}</Text>
        </Pressable>
        {message ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: colors.text }]}>
            {message}
          </Text>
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
        {results.sections.map((section) => (
          <View key={section.city.key}>
            <Text accessibilityRole="header" style={heading}>
              {section.stations.length === 1
                ? t('search.matchesOne', { city: section.city.group.city })
                : t('search.matches', {
                    city: section.city.group.city,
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
                  label={label(s.station.name, s.aqi, detail)}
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
              label={label(c.group.city, c.aqi, detail)}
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
        {!blank && results.status === 'ready' && results.cities.length === 0 ? (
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
  content: { paddingHorizontal: 16, paddingBottom: 24 },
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
  note: { marginTop: 12, fontSize: 14 },
  hint: { marginTop: 20, fontSize: 13, textAlign: 'center' },
});
