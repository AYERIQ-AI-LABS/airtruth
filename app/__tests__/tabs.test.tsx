import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

test('tab layout renders five tabs in order', async () => {
  await renderRouter('./app', { initialUrl: '/' });

  const labels = screen
    .getAllByRole('button', { name: /, tab, \d of 5$/ })
    .map((el) => el.props.accessibilityLabel);

  expect(labels).toEqual([
    'Now, tab, 1 of 5',
    'Places, tab, 2 of 5',
    'Map, tab, 3 of 5',
    'Trend, tab, 4 of 5',
    'About, tab, 5 of 5',
  ]);
});

test('the Now tab shows its title as a header', async () => {
  await renderRouter('./app', { initialUrl: '/' });

  expect(screen.getByRole('header', { name: 'Now' })).toBeOnTheScreen();
  expect(screen.getByText('Coming soon.')).toBeOnTheScreen();
});
