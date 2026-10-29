import appConfig from '../app.config';

// Task 13, D11 (#13): approximate location is enough, so iOS ships no
// "temporary full accuracy" text, and the app never asks for Always.
test('the expo-location plugin ships no iOS full-accuracy text and no Always permission', () => {
  const plugins = appConfig.plugins as unknown[];
  const entry = plugins.find((p) => Array.isArray(p) && p[0] === 'expo-location') as
    [string, Record<string, unknown>] | undefined;
  expect(entry?.[1]).toMatchObject({
    locationFullAccuracyPermission: false,
    locationAlwaysAndWhenInUsePermission: false,
    locationAlwaysPermission: false,
  });
  // Set only with isIosReducedAccuracyByDefault; without it iOS still offers Precise.
  expect(entry?.[1]).not.toHaveProperty('isIosReducedAccuracyByDefault');
});

// Task 16: app.json became app.config.ts with nothing lost (Task 16 plan, D1).
test('app.config.ts keeps the ids, owner, EAS project and config public key', () => {
  expect(appConfig).toMatchObject({
    name: 'AirTruth',
    slug: 'airtruth',
    owner: 'ayeriq-ai-labs',
    scheme: 'airtruth',
    version: '1.0.0',
    ios: { bundleIdentifier: 'in.ayeriq.airtruth' },
    android: { package: 'in.ayeriq.airtruth' },
    experiments: { typedRoutes: true },
    extra: {
      configPublicKey: 'UmDmbB-RlET6ug895Fy8uETuUwL59kMzSgDvb3ZtDJE',
      eas: { projectId: '06c045fd-6e76-4eb6-8d18-c483cb828955' },
    },
  });
});

// Until Task 16b reads GOOGLE_MAPS_API_KEY, no build offers the Google engine.
test('the Google engine is off and the MapLibre plugin is configured', () => {
  expect(appConfig.extra?.googleMapsEnabled).toBe(false);
  expect(appConfig.plugins).toContain('@maplibre/maplibre-react-native');
});

// Task 21b, D8: no Android backup of the app's data, so the policy's "uninstalling
// the app removes everything" holds.
test('Android backup is off', () => {
  expect(appConfig.android?.allowBackup).toBe(false);
});

// #20: predictive back is off for 1.0 (owner decision, 27 October; Task 16 plan, D16).
// Turned on for a day: on Android 13, Back on the tabs and in Search left the app,
// because RN 0.88 routes back to JS under enableOnBackInvokedCallback only on Android 16+.
test('the Android predictive back gesture is off', () => {
  expect(appConfig.android?.predictiveBackGestureEnabled).toBe(false);
});

// F2 (device, #20): with Android's contrast scrim on (the default), the three-button
// bar kept the launch theme's scrim through a live theme change; expo-navigation-bar's
// style takes effect only with enforceContrast off (its NavigationBarProps docs).
test('the navigation bar plugin turns the contrast scrim off', () => {
  expect(appConfig.plugins).toContainEqual(['expo-navigation-bar', { enforceContrast: false }]);
});
