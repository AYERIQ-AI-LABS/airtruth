import { GROUPS, THRESHOLD_BANDS, type Group } from '@airtruth/aqi';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { unregisterAlerts, type UnregisterResult } from '../../src/alerts/register';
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
import { useAlerts, type AlertsStatus } from '../../src/store/alerts';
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
  const [done, setDone] = useState<{ key: DataAction; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const alerts = useAlerts();
  const close = () => setSheet(null);

  const engines = availableEngines();
  const engine = resolveEngine(settings.mapEngine, engines);
  const alertsOn = places.filter((p) => p.alerts).length;
  const enabled = settings.digestEnabled || alertsOn > 0;

  // Each action resolves to the line its row shows when it is done.
  const actions: Record<DataAction, () => Promise<string>> = {
    clear: async () => {
      await clearCachedData(client, storage);
      return t('settings.clear.done');
    },
    unregister: async () => {
      const result = await unregisterAlerts();
      return t(UNREGISTER_NOTES[result]);
    },
  };
  // The result shows on the row that was tapped, where the eye already is, and
  // is announced for screen readers (phone check).
  const run = (key: DataAction) => {
    void actions[key]().then((text) => {
      setDone({ key, text });
      AccessibilityInfo.announceForAccessibility(text);
    });
  };
  const statusLine = alertsStatusLine(alerts.status, enabled);
  const doneNote = (key: DataAction) => {
    if (done?.key !== key) return undefined;
    // A delete still waiting for the network is said by the status line, once;
    // when the later sync lands it, this row says so (device check).
    if (done.text === t('settings.unregister.pending')) {
      return alerts.registered ? undefined : t('settings.unregister.done');
    }
    return done.text;
  };

  return (
    // The stack header handles the top inset, so no SafeAreaView here.
    <View testID="settings" style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ headerShown: true, title: t('settings.title') }} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
      >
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
          {digest.blocked || alerts.status === 'permissionOff' ? <NotificationsOff /> : null}
          {statusLine ? (
            <Text accessibilityLiveRegion="polite" style={[styles.status, { color: colors.text }]}>
              {t(statusLine)}
            </Text>
          ) : null}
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
          {/* The install id, while the server may hold a registration, so an access
              request can name it (Task 21b, D3; Task 19, D12). */}
          {alerts.registered ? (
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

const UNREGISTER_NOTES = {
  deleted: 'settings.unregister.done',
  pending: 'settings.unregister.pending',
  reset: 'settings.alertsStatus.reset',
} as const satisfies Record<UnregisterResult, string>;

const STATUS_LINES = {
  failed: 'settings.alertsStatus.failed',
  reset: 'settings.alertsStatus.reset',
  unavailable: 'settings.alertsStatus.unavailable',
  noSecureStore: 'settings.alertsStatus.noSecureStore',
} as const satisfies Partial<Record<AlertsStatus, string>>;

/**
 * What the last alert sync found, as an i18n key (Task 19, D6). A failure with
 * alerts off is a DELETE still waiting, not paused alerts (D11).
 */
function alertsStatusLine(status: AlertsStatus, enabled: boolean) {
  if (status === 'failed' && !enabled) return 'settings.unregister.pending';
  return status in STATUS_LINES ? STATUS_LINES[status as keyof typeof STATUS_LINES] : undefined;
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
  status: { fontSize: 14, marginTop: 8 },
});
