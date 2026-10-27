import { Pressable, Switch as NativeSwitch, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme/useTheme';

// The mockup's "on" green; the label and the checked state carry the meaning.
const SWITCH_ON = '#2ecc71';

/**
 * A Settings line with an on/off switch (Task 18, D18). The whole row is the
 * control, so the target is the row, not the small thumb; the native switch
 * inside is drawing only and hidden from screen readers.
 */
export function Switch({
  label,
  note,
  value,
  onChange,
}: {
  label: string;
  note?: string;
  value: boolean;
  onChange(value: boolean): void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      // The note is in the name, as a Row's is: a hint can be off or read late (final review M3).
      accessibilityLabel={note ? `${label}, ${note}` : label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[styles.row, { borderBottomColor: colors.border }]}
    >
      <View style={styles.text}>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        {note ? <Text style={[styles.note, { color: colors.muted }]}>{note}</Text> : null}
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <NativeSwitch
          value={value}
          onValueChange={onChange}
          trackColor={{ false: colors.border, true: SWITCH_ON }}
          thumbColor="#ffffff"
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  label: { fontSize: 16 },
  note: { fontSize: 13, marginTop: 2 },
});
