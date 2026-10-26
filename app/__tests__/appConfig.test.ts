import appJson from '../app.json';

// Task 13, D11 (#13): approximate location is enough, so iOS ships no
// "temporary full accuracy" text, and the app never asks for Always.
test('the expo-location plugin ships no iOS full-accuracy text and no Always permission', () => {
  const plugins = appJson.expo.plugins as unknown[];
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
