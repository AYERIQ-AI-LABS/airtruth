import { GROUPS, type Group } from '@airtruth/aqi';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';

/** The six advice groups as buttons with a selected state (Q5, Task 14 D5). */
export function GroupChips({
  selected,
  onSelect,
}: {
  selected: Group;
  onSelect(group: Group): void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={styles.row} accessibilityLabel={t('now.advice.groupsLabel')}>
      {GROUPS.map((g) => {
        const on = g === selected;
        const label = t(`groups.${g}`);
        return (
          <Pressable
            key={g}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(g)}
            style={[
              styles.chip,
              on
                ? { backgroundColor: colors.text, borderColor: colors.text }
                : { borderColor: colors.border },
            ]}
          >
            <Text style={[styles.label, on ? { color: colors.bg } : { color: colors.muted }]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  // 44 × 44 on the chip itself: a hit slop would overlap the neighbour across the 6 pt gap.
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
  },
  label: { fontSize: 13, fontWeight: '600' },
});
