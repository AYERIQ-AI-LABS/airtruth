import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme/useTheme';

/** A titled surface card, as the explainer and About use (Task 21). */
export function Card({
  title,
  testID,
  children,
}: {
  title: string;
  testID?: string;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginTop: 12, gap: 6 },
  title: { fontSize: 16, fontWeight: '700' },
});
