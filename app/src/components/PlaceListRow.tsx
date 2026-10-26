import Ionicons from '@expo/vector-icons/Ionicons';
import type { AqiResult } from '@airtruth/aqi';
import { Pressable, StyleSheet, Text, type AccessibilityActionEvent } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { useTheme } from '../theme/useTheme';
import { PlaceRow } from './PlaceRow';

export interface PlaceListRowProps {
  title: string;
  detail: string;
  aqi: AqiResult | null;
  label: string;
  /** The bell state of a saved place; undefined for the current location (no bell). */
  alerts?: boolean;
  /** The row Now shows. */
  selected: boolean;
  onPress(): void;
  /** A saved place: swipe or the Delete action removes it. */
  onDelete?: () => void;
  /** Left out at the top and bottom of the list. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** The delete button's label, "Delete Home". */
  deleteLabel?: string;
}

/**
 * A Places row (Task 15): a left swipe reveals Delete (D3); the bell shows the
 * alerts state and is not a control until alert registration (D11); and Move up,
 * Move down and Delete are accessibility actions, so TalkBack can do what the
 * swipe and the drag do (D10).
 */
export function PlaceListRow({
  title,
  detail,
  aqi,
  label,
  alerts,
  selected,
  onPress,
  onDelete,
  onMoveUp,
  onMoveDown,
  deleteLabel,
}: PlaceListRowProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  // Rebuilt each render: the handlers are new closures each time, so a memo never held
  // (review pass 1, N2), and the list is at most three items.
  const actions: { name: string; label: string; run: () => void }[] = [];
  if (onMoveUp) actions.push({ name: 'moveUp', label: t('places.moveUp'), run: onMoveUp });
  if (onMoveDown) actions.push({ name: 'moveDown', label: t('places.moveDown'), run: onMoveDown });
  if (onDelete) actions.push({ name: 'delete', label: t('places.delete'), run: onDelete });
  const onAction = (e: AccessibilityActionEvent) =>
    actions.find((a) => a.name === e.nativeEvent.actionName)?.run();
  const bell =
    alerts === undefined ? null : (
      <Ionicons
        testID={alerts ? 'bell-on' : 'bell-off'}
        name={alerts ? 'notifications' : 'notifications-off-outline'}
        size={18}
        color={colors.muted}
        importantForAccessibility="no"
      />
    );
  const content = (
    <PlaceRow
      name={title}
      detail={detail}
      aqi={aqi}
      label={label}
      onPress={onPress}
      trailing={bell}
      selected={selected}
      accessibilityActions={actions.map(({ name, label: actionLabel }) => ({
        name,
        label: actionLabel,
      }))}
      onAccessibilityAction={onAction}
    />
  );
  if (!onDelete) return content;
  return (
    <Swipeable
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={(_progress, translation) => (
        <DeleteAction
          translation={translation}
          label={deleteLabel ?? t('places.delete')}
          onPress={onDelete}
        />
      )}
    >
      {content}
    </Swipeable>
  );
}

/**
 * The button a left swipe reveals. Painted only while the row is moved, so no red
 * shows at a closed card's rounded corners (device check F3), and always hidden from
 * assistive tech, which has the row's Delete action instead (review pass 1, M4).
 */
function DeleteAction({
  translation,
  label,
  onPress,
}: {
  translation: SharedValue<number>;
  label: string;
  onPress(): void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const shown = useAnimatedStyle(() => ({ opacity: translation.value < 0 ? 1 : 0 }));
  return (
    <Animated.View
      testID="delete-action"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      // A row, so the button stretches to the card's full height (review pass 2, N-M1).
      style={[styles.action, shown]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={[styles.delete, { backgroundColor: colors.dangerBg }]}
      >
        <Text style={[styles.deleteText, { color: colors.dangerText }]}>{t('places.delete')}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  action: { flexDirection: 'row' },
  delete: {
    alignSelf: 'stretch',
    minWidth: 88,
    minHeight: 44,
    marginTop: 8,
    marginLeft: 8,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  deleteText: { fontSize: 15, fontWeight: '700' },
});
