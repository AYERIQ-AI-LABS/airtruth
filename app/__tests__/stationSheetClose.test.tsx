import '../src/i18n';

import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { StationSheet } from '../src/components/StationSheet';
import { NOW, station } from '../test/stations';

// N5: React Native's Jest Modal renders nothing once hidden, so this file stands in a
// Modal that keeps its children, to see what the slide-out animation would show.
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = jest.requireActual('react-native');
  function Modal({ visible, children }: { visible: boolean; children: ReactNode }) {
    return (
      <View testID="modal" accessibilityState={{ expanded: visible }}>
        {children}
      </View>
    );
  }
  return { __esModule: true, default: Modal };
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const sheet = (s: ReturnType<typeof station> | null) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <StationSheet
      station={s}
      network="CPCB"
      param="pm25"
      now={new Date(NOW)}
      onClose={jest.fn()}
      onSaved={jest.fn()}
    />
  </SafeAreaProvider>
);

test('closing keeps the last station on the sliding panel, not an empty scrim', async () => {
  await render(sheet(station({ name: 'Anand Vihar' })));
  await screen.rerender(sheet(null));
  expect(screen.getByTestId('modal').props.accessibilityState.expanded).toBe(false);
  expect(screen.getByText('Anand Vihar')).toBeTruthy();
});
