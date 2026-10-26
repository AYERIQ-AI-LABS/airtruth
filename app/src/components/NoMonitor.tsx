import Ionicons from '@expo/vector-icons/Ionicons';
import type { AqiResult } from '@airtruth/aqi';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';
import { PlaceRow } from './PlaceRow';

export interface NoMonitorProps {
  title: string;
  nearest: { name: string; detail: string; aqi: AqiResult; label: string } | null;
  onOpenCity(): void;
  onSearch(): void;
  onHost(): void;
}

/** Nothing within 25 km: honest copy, the closest covered city and a way out (spec §7.1). */
export function NoMonitor({ title, nearest, onOpenCity, onSearch, onHost }: NoMonitorProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <View style={styles.art}>
        <Ionicons
          name="planet-outline"
          size={56}
          color={colors.muted}
          importantForAccessibility="no"
        />
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
        {nearest ? (
          <Text style={[styles.body, { color: colors.muted }]}>{t('now.noMonitor.body')}</Text>
        ) : null}
      </View>
      {nearest ? (
        <PlaceRow
          name={nearest.name}
          detail={nearest.detail}
          aqi={nearest.aqi}
          label={nearest.label}
          onPress={onOpenCity}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('now.noMonitor.search')}
        onPress={onSearch}
        style={[styles.button, { borderColor: colors.border }]}
      >
        <Text style={[styles.buttonText, { color: colors.text }]}>{t('now.noMonitor.search')}</Text>
      </Pressable>
      <View style={styles.host}>
        <Text style={[styles.small, { color: colors.muted }]}>{t('now.noMonitor.hostPrompt')}</Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('now.noMonitor.host')}
          onPress={onHost}
          style={styles.hostLink}
        >
          <Text style={[styles.small, styles.link, { color: colors.text }]}>
            {t('now.noMonitor.host')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: 24 },
  art: { alignItems: 'center', paddingHorizontal: 8 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginTop: 12 },
  body: { fontSize: 15, textAlign: 'center', marginTop: 6 },
  button: {
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  buttonText: { fontSize: 15, fontWeight: '600' },
  host: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4, marginTop: 12 },
  small: { fontSize: 13 },
  link: { textDecorationLine: 'underline' },
  // 44 pt on the link itself; a hit slop on 13 pt text fell short (review pass 2, #2).
  hostLink: { minHeight: 44, justifyContent: 'center' },
});
