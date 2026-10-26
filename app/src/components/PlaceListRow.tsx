import Ionicons from '@expo/vector-icons/Ionicons';
import type { AqiResult } from '@airtruth/aqi';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, type AccessibilityActionEvent } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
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
  const actions = useMemo(() => {
    const list: { name: string; label: string; run: () => void }[] = [];
    if (onMoveUp) list.push({ name: 'moveUp', label: t('places.moveUp'), run: onMoveUp });
    if (onMoveDown) list.push({ name: 'moveDown', label: t('places.moveDown'), run: onMoveDown });
    if (onDelete) list.push({ name: 'delete', label: t('places.delete'), run: onDelete });
    return list;
  }, [t, onMoveUp, onMoveDown, onDelete]);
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
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={deleteLabel ?? t('places.delete')}
          onPress={onDelete}
          style={[styles.delete, { backgroundColor: colors.dangerBg }]}
        >
          <Text style={[styles.deleteText, { color: colors.dangerText }]}>
            {t('places.delete')}
          </Text>
        </Pressable>
      )}
    >
      {content}
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  delete: {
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
