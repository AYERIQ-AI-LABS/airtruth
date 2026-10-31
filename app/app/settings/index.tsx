import { GROUPS, THRESHOLD_BANDS, type Group } from '@airtruth/aqi';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { unregisterAlerts } from '../../src/alerts/register';
import { useAlertSwitch } from '../../src/alerts/useAlertSwitch';
import { clearCachedData } from '../../src/api/cache';
import { ChoiceSheet } from '../../src/components/ChoiceSheet';
import { ConfirmSheet } from '../../src/components/ConfirmSheet';
import { NotificationsOff } from '../../src/components/NotificationsOff';
import { Row } from '../../src/components/Row';
import { Switch } from '../../src/components/Switch';
import { TimePicker } from '../../src/components/TimePicker';
import { digestTimeText } from '../../src/format';
import { availableEngines, resolveEngine, type MapEngine } from '../../src/map/MapProvider';
import { copyText } from '../../src/platform/share';
import { usePlaces } from '../../src/store/places';
import { useSettings, type ThresholdBand } from '../../src/store/settings';
import { storage } from '../../src/store/storage';
import type { ThemeSetting } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/useTheme';

type Sheet = 'group' | 'time' | 'threshold' | 'theme' | 'engine' | null;
/** The two Data & privacy rows that ask first (D12, D13). */
type DataAction = 'clear' | 'unregister';

const THEMES = ['system', 'light', 'dark'] as const satisfies readonly ThemeSetting[];
const ENGINES = ['google', 'maplibre'] as const satisfies readonly MapEngine[];

/**
 * Settings (spec §7.8, Task 18): Advice, Alerts, Appearance, Data & privacy,
 * as mocked. Language and the AQI scale only inform in 1.0 (D10, D18); there
 * is no crash-reports row until a reporter ships (D11).
 */
export default function SettingsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useQueryClient();
  const settings = useSettings();
  const places = usePlaces((s) => s.places);
  const digest = useAlertSwitch();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [confirming, setConfirming] = useState<DataAction | null>(null);
  const [done, setDone] = useState<DataAction | null>(null);
  const [copied, setCopied] = useState(false);
  const close = () => setSheet(null);

  const engines = availableEngines();
  const engine = resolveEngine(settings.mapEngine, engines);
  const alertsOn = places.filter((p) => p.alerts).length;

  const actions: Record<DataAction, () => Promise<void>> = {
    clear: () => clearCachedData(client, storage),
    unregister: async () => {
      await unregisterAlerts();
    },
  };
  // The result shows on the row that was tapped, where the eye already is, and
  // is announced for screen readers (phone check).
  const run = (key: DataAction) => {
    void actions[key]().then(() => {
      setDone(key);
      AccessibilityInfo.announceForAccessibility(t(`settings.${key}.done`));
    });
  };
  const doneNote = (key: DataAction) => (done === key ? t(`settings.${key}.done`) : undefined);

  return (
    // The stack header handles the top inset, so no SafeAreaView here.
    <View testID="settings" style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ headerShown: true, title: t('settings.title') }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
        <Section title={t('settings.sections.advice')}>
          <Row
            label={t('settings.group.label')}
            value={t(`groups.${settings.group}`)}
            note={t('settings.group.note')}
            onPress={() => setSheet('group')}
          />
        </Section>

        <Section title={t('settings.sections.alerts')}>
          <Switch
            label={t('settings.digest.label')}
            note={
              settings.digestEnabled && places.length === 0
                ? t('settings.digest.noPlaces')
                : undefined
            }
            value={settings.digestEnabled}
            onChange={(on) => void digest.change(on, (v) => settings.set('digestEnabled', v))}
          />
          {digest.blocked ? <NotificationsOff /> : null}
          <Row
            label={t('settings.digestTime')}
            value={digestTimeText(t, settings.digestTime)}
            onPress={() => setSheet('time')}
          />
          <Row
            label={t('settings.threshold.label')}
            value={t(`bands.${settings.thresholdBand}.name`)}
            note={t('settings.threshold.note')}
            onPress={() => setSheet('threshold')}
          />
          <Row
            label={t('settings.perPlace.label')}
            value={
              places.length === 0
                ? t('settings.perPlace.none')
                : t('settings.perPlace.count', { on: alertsOn, total: places.length })
            }
            onPress={() => router.push('/settings/place-alerts')}
          />
        </Section>

        <Section title={t('settings.sections.appearance')}>
          <Row
            label={t('settings.theme.label')}
            value={t(`settings.theme.${settings.theme}`)}
            onPress={() => setSheet('theme')}
          />
          {/* Only a build with a Google key offers the choice (spec §7.8, Task 16b). */}
          {engines.length > 1 ? (
            <Row
              label={t('settings.mapEngine.label')}
              value={t(`settings.mapEngine.${engine}`)}
              onPress={() => setSheet('engine')}
            />
          ) : null}
          <Row
            label={t('settings.language.label')}
            value={t('settings.language.value')}
            note={t('settings.language.note')}
          />
          <Row
            label={t('settings.scale.label')}
            value={t('settings.scale.value')}
            note={t('settings.scale.note')}
          />
        </Section>

        <Section title={t('settings.sections.data')}>
          <Row
            label={t('settings.clear.label')}
            note={doneNote('clear')}
            onPress={() => setConfirming('clear')}
          />
          {/* The install id, while alerts are on, so an access request can name the
              registration (Task 21b, D3). */}
          {settings.digestEnabled || alertsOn > 0 ? (
            <Row
              label={t('settings.alertId.label')}
              // Under the label, not as the value: 32 characters at the right squeezed
              // the label into a one-letter column (device check).
              note={`${settings.installId}\n${t(copied ? 'settings.alertId.copied' : 'settings.alertId.note')}`}
              onPress={() => void copyText(settings.installId).then(() => setCopied(true))}
            />
          ) : null}
          <Row
            label={t('settings.unregister.label')}
            note={doneNote('unregister')}
            destructive
            onPress={() => setConfirming('unregister')}
          />
        </Section>
      </ScrollView>

      {/* In the app's theme, red only for the delete; a system dialog follows the
          phone's theme and draws no red button on Android (phone check). */}
      <ConfirmSheet
        visible={confirming !== null}
        title={confirming ? t(`settings.${confirming}.title`) : ''}
        message={confirming ? t(`settings.${confirming}.message`) : ''}
        confirmLabel={confirming ? t(`settings.${confirming}.confirm`) : ''}
        destructive={confirming === 'unregister'}
        onConfirm={() => {
          if (confirming) run(confirming);
        }}
        onClose={() => setConfirming(null)}
      />

      <ChoiceSheet<Group>
        visible={sheet === 'group'}
        title={t('settings.group.label')}
        options={GROUPS.map((g) => ({ value: g, label: t(`groups.${g}`) }))}
        value={settings.group}
        onSelect={(g) => settings.set('group', g)}
        onClose={close}
      />
      <TimePicker
        visible={sheet === 'time'}
        title={t('settings.digestTime')}
        value={settings.digestTime}
        onSelect={(v) => settings.set('digestTime', v)}
        onClose={close}
      />
      <ChoiceSheet<ThresholdBand>
        visible={sheet === 'threshold'}
        title={t('settings.threshold.label')}
        options={THRESHOLD_BANDS.map((b) => ({ value: b, label: t(`bands.${b}.name`) }))}
        value={settings.thresholdBand}
        onSelect={(b) => settings.set('thresholdBand', b)}
        onClose={close}
      />
      <ChoiceSheet<ThemeSetting>
        visible={sheet === 'theme'}
        title={t('settings.theme.label')}
        options={THEMES.map((v) => ({ value: v, label: t(`settings.theme.${v}`) }))}
        value={settings.theme}
        onSelect={(v) => settings.set('theme', v)}
        onClose={close}
      />
      <ChoiceSheet<MapEngine>
        visible={sheet === 'engine'}
        title={t('settings.mapEngine.label')}
        options={ENGINES.filter((e) => engines.includes(e)).map((e) => ({
          value: e,
          label: t(`settings.mapEngine.${e}`),
        }))}
        value={engine}
        onSelect={(e) => settings.set('mapEngine', e)}
        onClose={close}
      />
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16 },
  section: { marginTop: 16 },
  heading: { fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 4 },
});
