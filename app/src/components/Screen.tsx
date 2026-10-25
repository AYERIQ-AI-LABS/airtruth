import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '../theme/useTheme';
import { MaintenanceBanner } from './MaintenanceBanner';

export interface ScreenProps {
  title?: string;
  subtitle?: string;
  /** The remote config's maintenance message above the title (Task 11b D14); default true. */
  banner?: boolean;
  children?: ReactNode;
}

// No fixed heights, so text grows with the OS font size (Review Focus 5).
export function Screen({ title, subtitle, banner = true, children }: ScreenProps) {
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={['top']} style={[styles.root, { backgroundColor: colors.bg }]}>
      {banner ? <MaintenanceBanner /> : null}
      {title ? (
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
      ) : null}
      {subtitle ? <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  // 16 matches the mockup's 12 px side padding at its 262 px phone width.
  root: { flex: 1, paddingHorizontal: 16 },
  title: { fontSize: 22, fontWeight: '700' },
  subtitle: { fontSize: 14 },
});
