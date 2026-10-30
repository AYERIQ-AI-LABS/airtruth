import eas from '../eas.json';

// Task 22 step 0 (D7): each EAS profile names the variant app.config.ts builds.
interface Profile {
  extends?: string;
  distribution?: string;
  channel?: string;
  autoIncrement?: boolean;
  env?: Record<string, string>;
  android?: { buildType?: string };
}
const profiles = eas.build as Record<string, Profile>;

test('each build profile sets its APP_VARIANT', () => {
  expect(profiles.development?.env?.APP_VARIANT).toBe('development');
  expect(profiles['development-simulator']?.extends).toBe('development');
  expect(profiles.preview?.env?.APP_VARIANT).toBe('preview');
  expect(profiles.production?.env?.APP_VARIANT).toBe('production');
});

test('preview is an internal APK and production an app bundle', () => {
  expect(profiles.preview).toMatchObject({
    distribution: 'internal',
    android: { buildType: 'apk' },
  });
  expect(profiles.production?.android?.buildType).toBe('app-bundle');
});

// expo-updates is not installed yet (P5), and autoIncrement needs a remote or
// static version source (P6); both wait for Task 22 step 4.
test('no profile sets a channel or autoIncrement yet (P5, P6)', () => {
  for (const profile of Object.values(profiles)) {
    expect(profile).not.toHaveProperty('channel');
    expect(profile).not.toHaveProperty('autoIncrement');
  }
});

test('the version source stays local', () => {
  expect(eas.cli.appVersionSource).toBe('local');
});
