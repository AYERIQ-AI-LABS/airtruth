import {
  ageMinutes,
  computeAqi,
  concentrationsOf,
  isStale,
  kindOf,
  MAX_PLACES,
  POLLUTANTS,
  STALE_MINUTES,
  type Station,
} from '@airtruth/aqi';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ageText, concentrationText, unbroken } from '../format';
import { aqiNumber, bandName } from '../now/text';
import { PlacesFullError, usePlaces } from '../store/places';
import { SCRIM } from '../theme/tokens';
import type { MapParam } from '../map/features';
import { useTheme } from '../theme/useTheme';
import { BandSquare } from './PlaceRow';

export interface StationSheetProps {
  /** The open station; null closes the sheet. */
  station: Station | null;
  /** The network's display name (useProviders). */
  network: string;
  /** The map's parameter, so the sheet can say what the marker shows (F3). */
  param: MapParam;
  now: Date;
  onClose(): void;
  /** Called after "Save as place" saved and selected it. */
  onSaved(): void;
}

/**
 * A tapped marker's details (spec §7.4, Task 16 D12, D13): a plain Modal, no gesture
 * library. The full AQI from the screened values (not the map parameter's
 * sub-index), its age, every usable pollutant value, and "Save as place".
 */
export function StationSheet({
  station: open,
  network,
  param,
  now,
  onClose,
  onSaved,
}: StationSheetProps) {
  const { t } = useTranslation();
  // The last station stays on the panel while it slides out, so the closing sheet is
  // not an empty scrim (review pass 1, N5). Updated during render, as React's
  // "storing information from previous renders" pattern.
  const [last, setLast] = useState(open);
  if (open !== null && open !== last) setLast(open);
  const station = open ?? last;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // A message belongs to the station it was for, so another station opens clean.
  const [failure, setFailure] = useState<{ station: Station; text: string } | null>(null);
  const message = failure !== null && failure.station === station ? failure.text : null;

  const concentrations = useMemo(() => (station ? concentrationsOf(station) : {}), [station]);
  const aqi = useMemo(() => computeAqi(concentrations), [concentrations]);

  const save = () => {
    if (!station || station.lat == null || station.lon == null) return;
    try {
      // Task 15 D9: a station saved before is found, not added twice (Task 12 D8).
      usePlaces.getState().addAndSelect({
        kind: 'station',
        name: station.name,
        provider: station.provider,
        stationId: station.id,
        lat: station.lat,
        lon: station.lon,
        alerts: false,
      });
      setFailure(null);
      onSaved();
    } catch (e) {
      setFailure({
        station,
        text:
          e instanceof PlacesFullError
            ? t('map.sheet.full', { max: MAX_PLACES })
            : t('map.sheet.failed'),
      });
    }
  };

  const age = station ? ageMinutes(station, now) : null;
  const future = age === Infinity;
  // Only a readable, past time can be "over 2 hours"; an unreadable one is just
  // "time unclear" (review pass 1, N1).
  const staleLine = station !== null && age !== null && !future && isStale(station, now);

  // What the marker shows: the map parameter's sub-index, which can differ from the
  // full AQI above (F3; D4).
  const raw = concentrations[param];
  // The parameter alone through computeAqi: its sub-index, band and capped flag, so a
  // capped reading reads 500+ as in the AQI block (round 2, B).
  const marker = raw == null ? null : computeAqi({ [param]: raw });
  const paramName = t(`pollutants.${param}.name`);
  const onMap =
    marker === null
      ? t('map.sheet.onMapNone', { param: paramName })
      : t('map.sheet.onMap', {
          param: paramName,
          value: aqiNumber(t, marker),
          band: bandName(t, marker),
        });
  const ageLong = ageText(t, age, 'long');
  const label = aqi
    ? (() => {
        const base = t('map.sheet.label', {
          aqi: aqiNumber(t, aqi),
          band: bandName(t, aqi),
          age: ageLong,
        });
        return aqi.complete ? base : t('now.aqi.labelPartial', { label: base });
      })()
    : t('map.sheet.labelNone', { age: ageLong });

  return (
    <Modal
      testID="station-sheet-modal"
      visible={open !== null}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={styles.fill}
          onPress={onClose}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
        {station ? (
          <View
            testID="station-sheet"
            accessibilityViewIsModal
            style={[
              styles.panel,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: 16 + insets.bottom,
              },
            ]}
          >
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
              <View style={styles.top}>
                <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
                  {station.name}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('map.sheet.close')}
                  onPress={onClose}
                  style={styles.close}
                >
                  <Text style={[styles.closeText, { color: colors.muted }]}>
                    {t('map.sheet.close')}
                  </Text>
                </Pressable>
              </View>
              <Text style={[styles.detail, { color: colors.muted }]}>
                {[network, t(`now.kind.${kindOf(station)}`)].join(t('now.separator'))}
              </Text>

              <View accessible accessibilityLabel={label} style={styles.reading}>
                {aqi ? (
                  <>
                    <BandSquare aqi={aqi} />
                    <View style={styles.readingText}>
                      <Text style={[styles.band, { color: colors.text }]}>{bandName(t, aqi)}</Text>
                      {aqi.complete ? null : (
                        <Text style={[styles.detail, { color: colors.muted }]}>
                          {t('now.aqi.partial')}
                        </Text>
                      )}
                    </View>
                  </>
                ) : (
                  <Text style={[styles.band, { color: colors.text }]}>
                    {t('now.noReading.title')}
                  </Text>
                )}
              </View>

              {future ? (
                <Text style={[styles.detail, { color: colors.warnText }]}>
                  {t('now.stale.future')}
                </Text>
              ) : (
                <Text style={[styles.detail, { color: colors.muted }]}>
                  {t('map.sheet.read', { age: ageText(t, age, 'short') })}
                </Text>
              )}
              {staleLine ? (
                <Text style={[styles.detail, { color: colors.warnText }]}>
                  {t('map.sheet.stale', { hours: STALE_MINUTES / 60 })}
                </Text>
              ) : null}
              <Text style={[styles.detail, { color: colors.muted }]}>{onMap}</Text>

              <View style={styles.values}>
                {POLLUTANTS.flatMap((p) => {
                  const value = concentrations[p];
                  if (value == null) return [];
                  return [
                    <Text key={p} style={[styles.value, { color: colors.text }]}>
                      {unbroken(
                        t('map.sheet.value', {
                          name: t(`pollutants.${p}.name`),
                          value: concentrationText(t, p, value),
                        }),
                      )}
                    </Text>,
                  ];
                })}
              </View>

              {message ? (
                <Text accessibilityRole="alert" style={[styles.detail, { color: colors.text }]}>
                  {message}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('map.sheet.save')}
                onPress={save}
                style={[styles.save, { borderColor: colors.border }]}
              >
                <Text style={[styles.saveText, { color: colors.text }]}>{t('map.sheet.save')}</Text>
              </Pressable>
            </ScrollView>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: SCRIM },
  fill: { flex: 1 },
  panel: {
    maxHeight: '80%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 16,
  },
  content: { gap: 8 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  name: { flex: 1, fontSize: 18, fontWeight: '700', paddingTop: 10 },
  close: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 15, fontWeight: '600' },
  detail: { fontSize: 14 },
  reading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  readingText: { flex: 1 },
  band: { fontSize: 17, fontWeight: '700' },
  values: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  value: { fontSize: 14 },
  save: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  saveText: { fontSize: 15, fontWeight: '700' },
});
