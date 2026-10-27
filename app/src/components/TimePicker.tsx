import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';
import { Sheet } from './Sheet';

// The 24 hours as six rows of four: [0..3], [4..7], …
const HOUR_ROWS = Array.from({ length: 6 }, (_, r) => [0, 1, 2, 3].map((c) => r * 4 + c));
// The worker sends a digest within the 15 minutes after its time (spec §11), so
// quarter hours are all the precision the digest has (Task 18, D8).
const QUARTERS = ['00', '15', '30', '45'] as const;

const pad = (n: number) => String(n).padStart(2, '0');

interface TimePickerProps {
  visible: boolean;
  title: string;
  /** "HH:MM" */
  value: string;
  onSelect(hhmm: string): void;
  onClose(): void;
}

/**
 * The digest time as four quarter chips and a grid of 24 hours, with Done. A stored
 * minute off the quarter is kept unless a chip is picked.
 */
export function TimePicker(props: TimePickerProps) {
  // Remounted on every open, so it starts from the stored time, not the last
  // unsaved draft.
  return <TimeSheet key={String(props.visible)} {...props} />;
}

function TimeSheet({ visible, title, value, onSelect, onClose }: TimePickerProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [hh = '07', mm = '30'] = value.split(':');
  const [hour, setHour] = useState(Number(hh));
  const [minute, setMinute] = useState(mm);
  const hourLabel = (h: number) => {
    const time = String(h % 12 === 0 ? 12 : h % 12);
    return h < 12 ? t('format.am', { time }) : t('format.pm', { time });
  };
  return (
    <Sheet
      visible={visible}
      title={title}
      onClose={onClose}
      action={{
        label: t('settings.done'),
        onPress: () => {
          onSelect(`${pad(hour)}:${minute}`);
          onClose();
        },
      }}
    >
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
        {t('settings.minutes')}
      </Text>
      <View style={styles.chips}>
        {QUARTERS.map((q) => (
          <Chip
            key={q}
            label={t('settings.minute', { mm: q })}
            selected={q === minute}
            onPress={() => setMinute(q)}
          />
        ))}
      </View>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
        {t('settings.hours')}
      </Text>
      {/* Six rows of four, so the whole day shows at once and no stored hour is
          off-screen when the sheet opens (phone check). */}
      {HOUR_ROWS.map((row, i) => (
        <View key={i} testID={`hours-row-${i}`} style={styles.chips}>
          {row.map((h) => (
            <Chip key={h} label={hourLabel(h)} selected={h === hour} onPress={() => setHour(h)} />
          ))}
        </View>
      ))}
    </Sheet>
  );
}

/** One choice as a pill radio, 48 pt tall. */
function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        selected
          ? { backgroundColor: colors.text, borderColor: colors.text }
          : { borderColor: colors.border },
      ]}
    >
      <Text style={[styles.chipText, { color: selected ? colors.bg : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 13, textTransform: 'uppercase', marginTop: 8, marginBottom: 4 },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  chip: {
    flex: 1,
    minHeight: 48,
    minWidth: 44,
    borderWidth: 1,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
