import { setAutoInitOff } from '../plugins/withFcmAutoInitOff';

// Task 19, D15: no FCM token is fetched from Google until the app asks for one,
// which it does only once alerts are turned on.
type Manifest = Parameters<typeof setAutoInitOff>[0];

const manifest = (): Manifest =>
  ({
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      application: [{ $: { 'android:name': '.MainApplication' }, 'meta-data': [] }],
    },
  }) as unknown as Manifest;

const entries = (m: Manifest) =>
  (m.manifest.application?.[0]?.['meta-data'] ?? []).filter(
    (d) => d.$['android:name'] === 'firebase_messaging_auto_init_enabled',
  );

test('setAutoInitOff adds the meta-data once, set to false', () => {
  const once = setAutoInitOff(manifest());
  const twice = setAutoInitOff(once);
  expect(entries(twice)).toHaveLength(1);
  expect(entries(twice)[0]?.$['android:value']).toBe('false');
});
