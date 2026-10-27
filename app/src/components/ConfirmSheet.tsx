import { StyleSheet, Text } from 'react-native';

import { useTheme } from '../theme/useTheme';
import { Sheet } from './Sheet';

/**
 * "Are you sure?" in the app's theme: the question, what happens, Cancel and
 * the confirm button, red when it deletes something (Task 18 phone check).
 */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  destructive,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm(): void;
  onClose(): void;
}) {
  const { colors } = useTheme();
  return (
    <Sheet
      visible={visible}
      title={title}
      onClose={onClose}
      action={{
        label: confirmLabel,
        destructive,
        onPress: () => {
          onConfirm();
          onClose();
        },
      }}
    >
      <Text style={[styles.message, { color: colors.text }]}>{message}</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  message: { fontSize: 16, lineHeight: 23 },
});
