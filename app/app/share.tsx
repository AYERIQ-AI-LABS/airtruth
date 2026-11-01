import { Stack } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useProviders } from '../src/api/queries';
import { useNowReading } from '../src/hooks/useNowReading';
import { captureView, copyText, shareImage } from '../src/platform/share';
import { shareContent } from '../src/share/content';
import { ShareCard } from '../src/share/ShareCard';
import { useTheme } from '../src/theme/useTheme';

type Status = 'copied' | 'shareFailed' | 'copyFailed';
const STATUS_TEXT = {
  copied: 'share.copied',
  shareFailed: 'share.failed',
  copyFailed: 'share.copyFailed',
} as const;

/**
 * Share (spec §7.1; Task 20): the Now reading as an image for the share sheet, or as
 * one line of text for the clipboard. A modal with the stack header (D9).
 */
export default function ShareScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const state = useNowReading();
  const { providers } = useProviders();
  const content = shareContent(t, state, providers);
  const card = useRef<ComponentRef<typeof ShareCard>>(null);
  // One action at a time: a second tap while the sheet opens does nothing (D10).
  const busy = useRef(false);
  const [status, setStatus] = useState<Status | null>(null);

  // Shown and announced: iOS ignores live regions, and both would make TalkBack
  // say it twice (final review, Minor 4).
  const report = (next: Status) => {
    setStatus(next);
    AccessibilityInfo.announceForAccessibility(t(STATUS_TEXT[next]));
  };

  const run = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setStatus(null);
    try {
      await action();
    } finally {
      busy.current = false;
    }
  };

  const onShare = () =>
    void run(async () => {
      try {
        const uri = await captureView(card);
        // A dismissed sheet resolves too, and says nothing.
        await shareImage(uri, t('share.dialogTitle'));
      } catch {
        report('shareFailed');
      }
    });

  const onCopy = () =>
    void run(async () => {
      if (content === null) return;
      try {
        await copyText(content.text);
        report('copied');
      } catch {
        report('copyFailed');
      }
    });

  return (
    // The stack header handles the top inset, so no SafeAreaView here.
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      {/* The modal and header are set in the root layout, as Search's are: setting
          `presentation` from here remounts the screen and drops its state. */}
      <Stack.Screen options={{ title: t('share.title') }} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
      >
        {content === null ? (
          <Text style={[styles.message, { color: colors.text }]}>{t('share.nothing')}</Text>
        ) : (
          <>
            <ShareCard ref={card} content={content} />
            <Button label={t('share.shareImage')} onPress={onShare} strong />
            <Button label={t('share.copyText')} onPress={onCopy} />
            {status ? (
              <Text style={[styles.message, { color: colors.text }]}>{t(STATUS_TEXT[status])}</Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** As the first run's buttons: 48 pt, filled or outlined (Task 18, D17). */
function Button({ label, onPress, strong }: { label: string; onPress(): void; strong?: boolean }) {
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
  root: { flex: 1, paddingHorizontal: 16 },
  content: { paddingTop: 16, gap: 4 },
  message: { fontSize: 15, lineHeight: 21, marginTop: 12 },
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
