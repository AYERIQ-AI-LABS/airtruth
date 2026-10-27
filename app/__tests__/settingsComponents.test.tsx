import '../src/i18n';

import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ChoiceSheet } from '../src/components/ChoiceSheet';
import { ConfirmSheet } from '../src/components/ConfirmSheet';
import { Row } from '../src/components/Row';
import { Switch } from '../src/components/Switch';
import { TimePicker } from '../src/components/TimePicker';
import { TOKENS } from '../src/theme/tokens';

// Task 18, D8 and D18: the Settings building blocks. Spec §12: 44 pt targets.
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
// The sheets read the bottom inset, as the app's root provider gives it.
const wrapper = ({ children }: { children: ReactNode }) => (
  <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>
);

const minHeight = (node: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(node.props.style as never) as { minHeight?: number }).minHeight ?? 0;

describe('Row', () => {
  test('with onPress it is a button that reads its label, value and note', async () => {
    const onPress = jest.fn();
    await render(<Row label="Theme" value="System" note="Follows the phone" onPress={onPress} />);
    const row = screen.getByRole('button', { name: 'Theme, System, Follows the phone' });
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(minHeight(row)).toBeGreaterThanOrEqual(44);
  });

  test('without onPress it is not a button, but is still read as one item', async () => {
    await render(<Row label="AQI scale" value="Indian (CPCB)" note="US EPA scale coming in 1.1" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(
      screen.getByLabelText('AQI scale, Indian (CPCB), US EPA scale coming in 1.1'),
    ).toBeTruthy();
  });

  test('disabled says so and ignores presses', async () => {
    const onPress = jest.fn();
    await render(<Row label="Clear" onPress={onPress} disabled />);
    const row = screen.getByRole('button', { name: 'Clear' });
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(row);
    expect(onPress).not.toHaveBeenCalled();
  });

  test('a right element is drawn beside the label', async () => {
    await render(<Row label="Digest" right={<Text>extra</Text>} />);
    expect(screen.getByText('extra')).toBeTruthy();
  });
});

describe('Switch', () => {
  test('is a switch with its checked state, and a press flips it', async () => {
    const onChange = jest.fn();
    await render(<Switch label="Morning digest" value={false} onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Morning digest' });
    expect(sw.props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(sw);
    expect(onChange).toHaveBeenCalledWith(true);
    expect(minHeight(sw)).toBeGreaterThanOrEqual(44);
  });

  test('on, a press turns it off', async () => {
    const onChange = jest.fn();
    await render(<Switch label="Home" value onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Home' });
    expect(sw.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(sw);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe('ChoiceSheet', () => {
  const options = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ] as const;

  test('marks the current option and picks another, then closes', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await render(
      <ChoiceSheet
        visible
        title="Theme"
        options={options}
        value="system"
        onSelect={onSelect}
        onClose={onClose}
      />,
      { wrapper },
    );
    expect(screen.getByRole('header', { name: 'Theme' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'System' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole('radio', { name: 'Dark' }).props.accessibilityState).toMatchObject({
      selected: false,
    });
    await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
    expect(onSelect).toHaveBeenCalledWith('dark');
    expect(onClose).toHaveBeenCalledTimes(1);
    for (const radio of screen.getAllByRole('radio')) {
      expect(minHeight(radio)).toBeGreaterThanOrEqual(44);
    }
  });

  test('Cancel closes without a pick', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await render(
      <ChoiceSheet
        visible
        title="Theme"
        options={options}
        value="system"
        onSelect={onSelect}
        onClose={onClose}
      />,
      { wrapper },
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('TimePicker (D8: quarter hours)', () => {
  const open = async (value: string, onSelect = jest.fn(), onClose = jest.fn()) => {
    await render(
      <TimePicker
        visible
        title="Digest time"
        value={value}
        onSelect={onSelect}
        onClose={onClose}
      />,
      { wrapper },
    );
    return { onSelect, onClose };
  };
  const selected = (name: string) =>
    screen.getByRole('radio', { name }).props.accessibilityState?.selected;

  test('07:30 selects 7 am and :30', async () => {
    await open('07:30');
    expect(selected('7 am')).toBe(true);
    expect(selected(':30')).toBe(true);
    expect(selected('8 am')).toBe(false);
    expect(selected(':00')).toBe(false);
  });

  test('offers 24 hours and four quarters, each at least 44 tall', async () => {
    await open('07:30');
    expect(screen.getByRole('radio', { name: '12 am' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '12 pm' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '11 pm' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(28);
    for (const r of radios) expect(minHeight(r)).toBeGreaterThanOrEqual(44);
  });

  // Phone check item 1: a list opened at 12 am hid evening hours; a grid of
  // six rows of four shows the whole day at once.
  test('the hours are a grid of six rows of four, in time order', async () => {
    await open('18:30');
    const rows = [0, 1, 2, 3, 4, 5].map((i) =>
      within(screen.getByTestId(`hours-row-${i}`))
        .getAllByRole('radio')
        .map((r) => r.props.accessibilityLabel as string),
    );
    expect(rows[0]).toEqual(['12 am', '1 am', '2 am', '3 am']);
    expect(rows[4]).toEqual(['4 pm', '5 pm', '6 pm', '7 pm']);
    expect(rows.flat()).toHaveLength(24);
    expect(selected('6 pm')).toBe(true);
  });

  test('picking 8 am then :15 and Done gives 08:15 and closes', async () => {
    const { onSelect, onClose } = await open('07:30');
    await fireEvent.press(screen.getByRole('radio', { name: '8 am' }));
    await fireEvent.press(screen.getByRole('radio', { name: ':15' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onSelect).toHaveBeenCalledWith('08:15');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('an afternoon hour is stored in 24-hour form', async () => {
    const { onSelect } = await open('07:30');
    await fireEvent.press(screen.getByRole('radio', { name: '6 pm' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onSelect).toHaveBeenCalledWith('18:30');
  });

  test('07:40, off the quarter, selects 7 am and no minute, and keeps :40 on Done', async () => {
    const { onSelect } = await open('07:40');
    expect(selected('7 am')).toBe(true);
    for (const m of [':00', ':15', ':30', ':45']) expect(selected(m)).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onSelect).toHaveBeenCalledWith('07:40');
  });

  test('Cancel closes without a change', async () => {
    const { onSelect, onClose } = await open('07:30');
    await fireEvent.press(screen.getByRole('radio', { name: '9 am' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('reopening after a cancelled draft starts from the stored time', async () => {
    const props = { title: 'Digest time', value: '07:30', onSelect: jest.fn(), onClose: jest.fn() };
    await render(<TimePicker visible {...props} />, { wrapper });
    await fireEvent.press(screen.getByRole('radio', { name: '9 am' }));
    await screen.rerender(<TimePicker visible={false} {...props} />);
    await screen.rerender(<TimePicker visible {...props} />);
    expect(selected('7 am')).toBe(true);
    expect(selected('9 am')).toBe(false);
  });
});

// Final review M3: a hint can be switched off or read late, so the note is in the label.
test('a switch reads its note in its name, as a Row does', async () => {
  await render(
    <Switch
      label="Morning digest"
      note="Add a place to get it in your digest"
      value
      onChange={jest.fn()}
    />,
  );
  expect(
    screen.getByRole('switch', { name: 'Morning digest, Add a place to get it in your digest' }),
  ).toBeTruthy();
});

describe('ConfirmSheet (phone check items 3 and 4)', () => {
  const props = {
    visible: true,
    title: 'Delete your alert registration?',
    message: 'Your morning digest and place alerts turn off.',
    confirmLabel: 'Delete',
  };

  test('shows the question and the message, and confirm runs then closes', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    await render(<ConfirmSheet {...props} onConfirm={onConfirm} onClose={onClose} />, {
      wrapper,
    });
    expect(screen.getByRole('header', { name: props.title })).toBeTruthy();
    expect(screen.getByText(props.message)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('a destructive confirm is red with its own text colour', async () => {
    await render(
      <ConfirmSheet {...props} destructive onConfirm={jest.fn()} onClose={jest.fn()} />,
      { wrapper },
    );
    const confirm = screen.getByRole('button', { name: 'Delete' });
    expect(StyleSheet.flatten(confirm.props.style).backgroundColor).toBe(TOKENS.dark.dangerBg);
    expect(StyleSheet.flatten(within(confirm).getByText('Delete').props.style).color).toBe(
      TOKENS.dark.dangerText,
    );
  });

  test('Cancel closes without confirming', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    await render(<ConfirmSheet {...props} onConfirm={onConfirm} onClose={onClose} />, {
      wrapper,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
