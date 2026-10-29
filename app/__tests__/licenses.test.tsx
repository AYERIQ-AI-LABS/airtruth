import { fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import { useSettings } from '../src/store/settings';

// Router screens load on first use; see layoutGate.test.tsx (Task 14).
jest.setTimeout(20_000);

// Task 21b, Task 3: the Open-source licences screen over a fixture of 2 native
// libraries and 60 npm packages.
jest.mock('../src/licenses/data', () => {
  const entry = (name: string, text: string | null, repository: string | null = null) => ({
    name,
    version: '1.0.0',
    license: 'MIT',
    repository,
    text,
  });
  const npm = Array.from({ length: 60 }, (_, i) => {
    const name = `pkg-${String(i).padStart(2, '0')}`;
    if (name === 'pkg-03') return entry(name, null, 'https://github.com/x/pkg-03');
    return entry(name, i === 1 || i === 2 ? 'shared' : `own-${i}`);
  });
  const texts: Record<string, string> = { shared: 'TEXT-A', native: 'NATIVE TEXT' };
  return {
    LICENCE_SECTIONS: [
      { key: 'native', entries: [entry('MapLibre Native', 'native'), entry('OkHttp', 'native')] },
      { key: 'npm', entries: npm },
    ],
    licenceText: (e: { text: string | null }) =>
      e.text === null ? null : (texts[e.text] ?? `Text of ${e.text}`),
  };
});

beforeEach(() => useSettings.setState({ onboarded: true }));

const show = () => renderRouter('./app', { initialUrl: '/licenses' });

test('counts every entry', async () => {
  await show();
  expect(screen.getByText('62 libraries')).toBeTruthy();
});

test('sections: Android libraries, then JavaScript packages', async () => {
  await show();
  const headers = screen.getAllByRole('header').map((h) => h.props.children as string);
  expect(headers.filter((h) => h === 'Android libraries' || h === 'JavaScript packages')).toEqual([
    'Android libraries',
    'JavaScript packages',
  ]);
});

test('search filters by name, ignoring case and spaces', async () => {
  await show();
  expect(screen.queryByText('pkg-55 1.0.0')).toBeNull(); // below the first screenful
  await fireEvent.changeText(screen.getByLabelText('Search packages'), ' PKG-55 ');
  expect(screen.getByText('pkg-55 1.0.0')).toBeTruthy();
  expect(screen.queryByText('pkg-00 1.0.0')).toBeNull();
  expect(screen.queryByText('Android libraries')).toBeNull();
});

test('no match says so', async () => {
  await show();
  await fireEvent.changeText(screen.getByLabelText('Search packages'), 'zzz');
  expect(screen.getByText('No package matches "zzz".')).toBeTruthy();
});

test('a row opens and closes its licence text', async () => {
  await show();
  const row = screen.getByRole('button', { name: 'pkg-01 1.0.0, MIT' });
  expect(row.props.accessibilityState).toMatchObject({ expanded: false });
  expect(screen.queryByText('TEXT-A')).toBeNull();
  await fireEvent.press(row);
  expect(screen.getByText('TEXT-A')).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'pkg-01 1.0.0, MIT' }).props.accessibilityState,
  ).toMatchObject({ expanded: true });
  await fireEvent.press(screen.getByRole('button', { name: 'pkg-01 1.0.0, MIT' }));
  expect(screen.queryByText('TEXT-A')).toBeNull();
});

test('a package with no licence file says so, and links its source', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await show();
  await fireEvent.press(screen.getByRole('button', { name: 'pkg-03 1.0.0, MIT' }));
  expect(
    screen.getByText('No licence file is included in this package. Licence: MIT.'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByRole('link', { name: 'Source' }));
  expect(open).toHaveBeenCalledWith('https://github.com/x/pkg-03');
});
