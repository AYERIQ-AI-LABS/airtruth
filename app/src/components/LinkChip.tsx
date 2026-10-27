import { Linking, Pressable, StyleSheet, Text } from 'react-native';

import { useTheme } from '../theme/useTheme';

/** Opens `url`; a phone with nothing to open it (no mail app, no browser) calls `onError`. */
export function openLink(url: string, onError: () => void): void {
  Linking.openURL(url).catch(onError);
}

/** A link as a chip, "Privacy ›", with a 44 pt target (spec §12; Task 21, D9). */
export function LinkChip({ label, onPress }: { label: string; onPress(): void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: colors.surface2, borderColor: colors.border }]}
    >
      <Text style={[styles.label, { color: colors.text }]}>{`${label} ›`}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 22,
    borderWidth: 1,
  },
  label: { fontSize: 14, fontWeight: '600' },
});
