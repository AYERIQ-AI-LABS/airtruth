import { render, screen } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';

import { Screen } from '../src/components/Screen';
import { TOKENS } from '../src/theme/tokens';

afterEach(() => {
  jest.restoreAllMocks();
});

test('Screen shows title and subtitle on the theme background', async () => {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');

  const { root } = await render(<Screen title="T" subtitle="S" />);

  expect(screen.getByRole('header', { name: 'T' })).toHaveStyle({ color: TOKENS.light.text });
  expect(screen.getByText('S')).toHaveStyle({ color: TOKENS.light.muted });
  expect(root).toHaveStyle({ backgroundColor: TOKENS.light.bg });
});

test('Screen text scales with the OS font size', async () => {
  await render(<Screen title="T" subtitle="S" />);

  for (const el of [screen.getByRole('header', { name: 'T' }), screen.getByText('S')]) {
    expect(el.props.allowFontScaling).not.toBe(false);
    expect(StyleSheet.flatten(el.props.style).height).toBeUndefined();
  }
});
