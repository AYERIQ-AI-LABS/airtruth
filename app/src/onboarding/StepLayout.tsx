import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '../theme/useTheme';

export const STEPS = 4;

interface Action {
  label: string;
  onPress(): void;
}

/**
 * One first-run step as mocked (spec §7.7, Task 18 D17): art, title, text and
 * any extra content scroll, so the largest font never clips; the step dots and
 * the buttons stay at the bottom. Skip shows from step 2 on (D9).
 */
export function StepLayout({
  step,
  art,
  title,
  body,
  children,
  primary,
  secondary,
  onSkip,
}: {
  step: number;
  art: ReactNode;
  title: string;
  body: readonly string[];
  children?: ReactNode;
  primary: Action;
  secondary?: Action;
  onSkip?(): void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.root, { backgroundColor: colors.bg }]}>
      <View style={styles.top}>
        {onSkip ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.skip')}
            onPress={onSkip}
            style={styles.skip}
          >
            <Text style={[styles.skipText, { color: colors.muted }]}>{t('onboarding.skip')}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View
          style={styles.art}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {art}
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
        {body.map((line) => (
          <Text key={line} style={[styles.body, { color: colors.muted }]}>
            {line}
          </Text>
        ))}
        {children}
      </ScrollView>
      <View
        accessible
        accessibilityLabel={t('onboarding.step', { n: step, total: STEPS })}
        style={styles.dots}
      >
        {Array.from({ length: STEPS }, (_, i) => (
          <View
            key={i}
            style={[styles.dot, { backgroundColor: i + 1 === step ? colors.text : colors.border }]}
          />
        ))}
      </View>
      <StepButton {...primary} strong />
      {secondary ? <StepButton {...secondary} /> : null}
    </SafeAreaView>
  );
}

function StepButton({ label, onPress, strong }: Action & { strong?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.button,
        strong ? { backgroundColor: colors.text } : [styles.ghost, { borderColor: colors.border }],
      ]}
    >
      <Text style={[styles.buttonText, { color: strong ? colors.bg : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 16, paddingBottom: 8 },
  top: { minHeight: 44, flexDirection: 'row', justifyContent: 'flex-end' },
  skip: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' },
  skipText: { fontSize: 16 },
  content: { flexGrow: 1, justifyContent: 'center', paddingVertical: 12 },
  art: { alignItems: 'center', marginBottom: 24 },
  title: { fontSize: 26, fontWeight: '700', marginBottom: 8 },
  body: { fontSize: 16, lineHeight: 23, marginBottom: 12 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginVertical: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  ghost: { borderWidth: 1 },
  buttonText: { fontSize: 16, fontWeight: '700' },
});
