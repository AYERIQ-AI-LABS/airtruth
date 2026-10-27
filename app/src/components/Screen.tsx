import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '../theme/useTheme';
import { MaintenanceBanner } from './MaintenanceBanner';

export interface ScreenProps {
  title?: string;
  subtitle?: string;
  /** The remote config's maintenance message above the title (Task 11b D14); default true. */
  banner?: boolean;
  /** An icon button at the right of the title, as Places' gear (Task 18, D16). */
  action?: { icon: ComponentProps<typeof Ionicons>['name']; label: string; onPress(): void };
  children?: ReactNode;
}

// No fixed heights, so text grows with the OS font size (Review Focus 5).
export function Screen({ title, subtitle, banner = true, action, children }: ScreenProps) {
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={['top']} style={[styles.root, { backgroundColor: colors.bg }]}>
      {banner ? <MaintenanceBanner /> : null}
      {title || action ? (
        <View style={styles.titleRow}>
          {title ? (
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              {title}
            </Text>
          ) : null}
          {action ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={action.onPress}
              style={styles.action}
            >
              <Ionicons name={action.icon} size={24} color={colors.text} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {subtitle ? <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  // 16 matches the mockup's 12 px side padding at its 262 px phone width.
  root: { flex: 1, paddingHorizontal: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { flex: 1, fontSize: 22, fontWeight: '700' },
  // 44 pt on the button itself (spec §12).
  action: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  subtitle: { fontSize: 14 },
});
