import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme/useTheme';

// Dims the screen behind the sheet in both themes.
const SCRIM = '#00000088';

/**
 * A bottom sheet with a title, scrolling content and Cancel (plus Done when
 * given). Android back and a tap on the dimmed area close it (Task 18, D18).
 */
export function Sheet({
  visible,
  title,
  onClose,
  onDone,
  children,
}: {
  visible: boolean;
  title: string;
  onClose(): void;
  onDone?(): void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View
          style={[
            styles.sheet,
            { backgroundColor: colors.surface, paddingBottom: 12 + insets.bottom },
          ]}
        >
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
          <ScrollView style={styles.body}>{children}</ScrollView>
          <View style={styles.buttons}>
            <SheetButton label={t('settings.cancel')} onPress={onClose} />
            {onDone ? <SheetButton label={t('settings.done')} onPress={onDone} strong /> : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function SheetButton({
  label,
  onPress,
  strong,
}: {
  label: string;
  onPress(): void;
  strong?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.button,
        strong
          ? { backgroundColor: colors.text }
          : [styles.outline, { borderColor: colors.border }],
      ]}
    >
      <Text style={[styles.buttonText, { color: strong ? colors.bg : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

/** One option in a sheet: a radio with its selected state, 48 pt tall. */
export function RadioRow({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress(): void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.radio, { borderBottomColor: colors.border }]}
    >
      <Text style={[styles.radioText, { color: colors.text }]}>{label}</Text>
      <RadioMark selected={selected} />
    </Pressable>
  );
}

/** The drawn ring and dot; the row's selected state is what screen readers hear. */
export function RadioMark({ selected }: { selected: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.mark, { borderColor: selected ? colors.text : colors.muted }]}
    >
      {selected ? <View style={[styles.dot, { backgroundColor: colors.text }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: SCRIM },
  sheet: { maxHeight: '85%', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  body: { flexGrow: 0 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 12 },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  outline: { borderWidth: 1 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  radio: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  radioText: { fontSize: 16, flex: 1 },
  mark: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
