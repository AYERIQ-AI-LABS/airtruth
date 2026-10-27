import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme/useTheme';

export interface RowProps {
  label: string;
  /** Under the label, smaller: what the row does or why it is off. */
  note?: string;
  /** The current choice, at the right. */
  value?: string;
  /** Makes the row a button with a chevron; without it the row only informs. */
  onPress?(): void;
  disabled?: boolean;
  /** Red label: "Delete my alert registration". */
  destructive?: boolean;
  /** Drawn at the right instead of the value and chevron. */
  right?: ReactNode;
}

/** One Settings line as mocked (Task 18, D18): label and note left, value right. */
export function Row({ label, note, value, onPress, disabled, destructive, right }: RowProps) {
  const { colors } = useTheme();
  // One item for screen readers: "Theme, System, Follows the phone".
  const spoken = [label, value, note].filter(Boolean).join(', ');
  const body = (
    <>
      <View style={styles.text}>
        <Text style={[styles.label, { color: destructive ? colors.dangerInk : colors.text }]}>
          {label}
        </Text>
        {note ? <Text style={[styles.note, { color: colors.muted }]}>{note}</Text> : null}
      </View>
      {right ?? (
        <View style={styles.right}>
          {value ? <Text style={[styles.value, { color: colors.muted }]}>{value}</Text> : null}
          {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.muted} /> : null}
        </View>
      )}
    </>
  );
  const style = [styles.row, { borderBottomColor: colors.border }, disabled && styles.disabled];
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={spoken} style={style}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={style}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // No fixed height, so the text grows with the OS font size (spec §12).
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  label: { fontSize: 16 },
  note: { fontSize: 13, marginTop: 2 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  value: { fontSize: 15, textAlign: 'right', flexShrink: 1 },
  disabled: { opacity: 0.5 },
});
