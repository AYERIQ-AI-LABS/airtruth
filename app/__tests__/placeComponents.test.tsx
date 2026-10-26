import '../src/i18n';

import { computeAqi } from '@airtruth/aqi';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { PlaceListRow, type PlaceListRowProps } from '../src/components/PlaceListRow';
import { SearchResult } from '../src/components/SearchResult';
import { BAND_COLORS } from '../src/theme/tokens';

const poor = computeAqi({ pm25: 100 })!; // Poor

// The swipe is a gesture handler gesture, which needs the root view the app layout gives.
const inRoot = (ui: ReactElement) => render(<GestureHandlerRootView>{ui}</GestureHandlerRootView>);

describe('SearchResult', () => {
  test('a result shows its title, subtitle and band square with the glyph, as one button', async () => {
    const onPress = jest.fn();
    await render(
      <SearchResult
        title="Delhi"
        subtitle="38 reporting monitors"
        aqi={poor}
        label="Delhi, AQI 250, Poor"
        onPress={onPress}
      />,
    );
    const button = screen.getByRole('button', { name: 'Delhi, AQI 250, Poor' });
    expect(screen.getByText('Delhi')).toBeTruthy();
    expect(screen.getByText('38 reporting monitors')).toBeTruthy();
    // Wraps in full at the largest font (device check F4).
    expect(screen.getByText('Delhi').props.numberOfLines).toBeUndefined();
    expect(screen.getByText(String(poor.aqi))).toBeTruthy();
    expect(screen.getByText('P')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('place-square').props.style).backgroundColor).toBe(
      BAND_COLORS.poor,
    );
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('no AQI shows no number and no glyph', async () => {
    await render(
      <SearchResult
        title="Kolar"
        subtitle="No current reading"
        aqi={null}
        label="Kolar, no reading"
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByText('No current reading')).toBeTruthy();
    expect(screen.queryByText(/\d/)).toBeNull();
  });
});

describe('PlaceListRow', () => {
  const props = (over: Partial<PlaceListRowProps> = {}): PlaceListRowProps => ({
    title: 'Home · CRRI Mathura Road',
    detail: 'Poor · 1.8 km · 14 min ago',
    aqi: poor,
    label: 'Home, AQI 250, Poor, 14 minutes ago, alerts on',
    alerts: true,
    selected: false,
    onPress: jest.fn(),
    onDelete: jest.fn(),
    onMoveUp: jest.fn(),
    onMoveDown: jest.fn(),
    deleteLabel: 'Delete Home',
    ...over,
  });
  const row = (name = 'Home, AQI 250, Poor, 14 minutes ago, alerts on') =>
    screen.getByRole('button', { name });

  test('one button with the label, the band square, the detail and a tap', async () => {
    const p = props();
    await inRoot(<PlaceListRow {...p} />);
    expect(screen.getByText('Home · CRRI Mathura Road')).toBeTruthy();
    expect(screen.getByText('Poor · 1.8 km · 14 min ago')).toBeTruthy();
    expect(screen.getByText('P')).toBeTruthy();
    await fireEvent.press(row());
    expect(p.onPress).toHaveBeenCalledTimes(1);
  });

  test('Delete, Move up and Move down accessibility actions call their handlers', async () => {
    const p = props();
    await inRoot(<PlaceListRow {...p} />);
    const actions = row().props.accessibilityActions.map((a: { label: string }) => a.label);
    expect(actions).toEqual(['Move up', 'Move down', 'Delete']);
    for (const actionName of ['moveUp', 'moveDown', 'delete']) {
      await fireEvent(row(), 'accessibilityAction', { nativeEvent: { actionName } });
    }
    expect(p.onMoveUp).toHaveBeenCalledTimes(1);
    expect(p.onMoveDown).toHaveBeenCalledTimes(1);
    expect(p.onDelete).toHaveBeenCalledTimes(1);
  });

  test('no Move up at the top, no Move down at the bottom', async () => {
    await inRoot(<PlaceListRow {...props({ onMoveUp: undefined })} />);
    expect(row().props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual([
      'moveDown',
      'delete',
    ]);
  });

  // The swipe itself is a native gesture, checked on the device. Under Jest the row
  // stays closed, and the Swipeable gives a closed row's actions pointerEvents
  // "none", so a stray tap on the hidden button deletes nothing (D3).
  test('the swipe reveals a labelled 44 pt Delete button that a closed row ignores', async () => {
    const p = props();
    await inRoot(<PlaceListRow {...p} />);
    // Hidden from assistive tech: the row's Delete action does the same (review M4).
    expect(screen.queryByRole('button', { name: 'Delete Home' })).toBeNull();
    const button = screen.getByRole('button', { name: 'Delete Home', includeHiddenElements: true });
    const style = StyleSheet.flatten(button.props.style);
    expect(style.minWidth).toBeGreaterThanOrEqual(44);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    // Fills the card's height on a wrapped, three-line row (review pass 2, N-M1).
    expect(style.alignSelf).toBe('stretch');
    const wrapper = screen.getByTestId('delete-action', { includeHiddenElements: true });
    expect(StyleSheet.flatten(wrapper.props.style).flexDirection).toBe('row');
    expect(screen.getByText('Delete', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(button);
    expect(p.onDelete).not.toHaveBeenCalled();
  });

  test('the bell shows the alerts state; the current location has none and no actions', async () => {
    await inRoot(<PlaceListRow {...props({ alerts: false })} />);
    expect(screen.getByTestId('bell-off')).toBeTruthy();
    await inRoot(<PlaceListRow {...props({ alerts: true })} />);
    expect(screen.getByTestId('bell-on')).toBeTruthy();
    await inRoot(
      <PlaceListRow
        {...props({
          alerts: undefined,
          onDelete: undefined,
          onMoveUp: undefined,
          onMoveDown: undefined,
          label: 'Current location',
        })}
      />,
    );
    expect(screen.queryByTestId(/^bell/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Home' })).toBeNull();
    expect(row('Current location').props.accessibilityActions ?? []).toEqual([]);
  });

  // Review M4 and device check F3: while the row is closed the action is invisible
  // (no red at the card's rounded corners) and out of the accessibility tree.
  test('a closed row shows and announces nothing of the Delete action', async () => {
    await inRoot(<PlaceListRow {...props()} />);
    const action = screen.getByTestId('delete-action', { includeHiddenElements: true });
    expect(action.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(action.props.accessibilityElementsHidden).toBe(true);
    expect(StyleSheet.flatten(action.props.style).opacity).toBe(0);
  });

  // Device check F4: at the largest font the title wraps instead of losing its end.
  test('the title wraps in full', async () => {
    await inRoot(<PlaceListRow {...props()} />);
    expect(screen.getByText('Home · CRRI Mathura Road').props.numberOfLines).toBeUndefined();
  });

  test('the row Now shows is selected', async () => {
    await inRoot(<PlaceListRow {...props({ selected: true })} />);
    expect(row().props.accessibilityState).toMatchObject({ selected: true });
  });
});
