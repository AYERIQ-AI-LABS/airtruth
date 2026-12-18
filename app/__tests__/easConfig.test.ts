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

/** A profile's env with its `extends` chain applied, as EAS resolves it. */
function resolvedEnv(name: string): Record<string, string> {
  const profile = profiles[name];
  if (!profile) throw new Error(`no profile ${name}`);
  const parent = profile.extends ? resolvedEnv(profile.extends) : {};
  return { ...parent, ...profile.env };
}

// Final review I4: a new profile without APP_VARIANT would build an app with no
// worker; app.config.ts now refuses that on EAS, and this catches it earlier.
test('every profile, after extends, builds a known non-local variant', () => {
  for (const name of Object.keys(profiles)) {
    expect([name, resolvedEnv(name).APP_VARIANT]).toEqual([
      name,
      expect.stringMatching(/^(development|preview|production)$/),
    ]);
  }
});

test('preview is an internal APK and production an app bundle', () => {
  expect(profiles.preview).toMatchObject({
    distribution: 'internal',
    android: { buildType: 'apk' },
  });
  expect(profiles.production?.android?.buildType).toBe('app-bundle');
});

// expo-updates is not installed yet (P5); Task 22 step 4b adds the channels.
test('no profile sets a channel yet (P5)', () => {
  for (const profile of Object.values(profiles)) {
    expect(profile).not.toHaveProperty('channel');
  }
});

// Play refuses a versionCode it has seen. EAS keeps the count, because it cannot
// write a new number into app.config.ts (P6); only store builds use one up.
test('only production takes a new build number', () => {
  const counting = Object.keys(profiles).filter((name) => profiles[name]?.autoIncrement);
  expect(counting).toEqual(['production']);
  expect(profiles.production?.autoIncrement).toBe(true);
});

test('EAS holds the build number', () => {
  expect(eas.cli.appVersionSource).toBe('remote');
});

// Task 22 step 4: a submit can only reach the internal track, as a draft, and
// the Play key stays on EAS; production is promoted by hand in Play Console.
test('production submits a draft to the internal track with the key held by EAS', () => {
  const { submit } = eas as { submit?: Record<string, unknown> };
  expect(submit).toEqual({
    production: { android: { track: 'internal', releaseStatus: 'draft' } },
  });
});
