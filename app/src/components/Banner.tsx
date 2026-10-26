import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme/useTheme';

export interface BannerProps {
  /** warn: amber, a reading to doubt; info: grey, location and refresh notices. */
  tone: 'warn' | 'info';
  icon: ComponentProps<typeof Ionicons>['name'];
  message: string;
  /**
   * What a screen reader hears, when the message changes on its own (a reading's age):
   * the alert is a polite live region, so a changing label is re-announced (review pass 1, #3).
   */
  label?: string;
  action?: { label: string; onPress(): void };
}

/** A one-line notice above the content; neutral or amber, never a band colour. */
export function Banner({ tone, icon, message, label, action }: BannerProps) {
  const { colors } = useTheme();
  const box =
    tone === 'warn'
      ? { backgroundColor: colors.warnBg, borderColor: colors.warnBorder }
      : { backgroundColor: colors.surface2, borderColor: colors.border };
  const ink = { color: tone === 'warn' ? colors.warnText : colors.muted };
  return (
    <View testID="banner" style={[styles.banner, box]}>
      {/* The message is the alert; the action stays a separate button for screen readers. */}
      <View
        accessible
        accessibilityRole="alert"
        accessibilityLabel={label ?? message}
        // Android only: iOS ignores accessibilityLiveRegion.
        accessibilityLiveRegion="polite"
        style={styles.row}
      >
        <Ionicons name={icon} size={16} color={ink.color} importantForAccessibility="no" />
        <Text style={[styles.message, ink]}>{message}</Text>
      </View>
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          style={styles.action}
        >
          <Text style={[styles.actionText, { color: colors.text }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 8 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  message: { flex: 1, fontSize: 14 },
  action: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 2 },
  actionText: { fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
});
