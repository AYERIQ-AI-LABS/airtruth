import appConfig, {
  appConfigFor,
  appVariant,
  CONFIG_PUBLIC_KEYS,
  WORKER_URLS,
} from '../app.config';
import { workerUrlFrom } from '../src/api/config';
import { TOKENS } from '../src/theme/tokens';

// The app has no Node types; the icon tests read PNG headers from disk.
declare const __dirname: string;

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

// Libraries and the Expo template declare permissions the app never uses; Play lists
// them on the store page, and the listing promises two (location and notifications).
test('Android blocks the permissions the app never uses', () => {
  const blocked = appConfig.android?.blockedPermissions ?? [];
  expect(blocked).toEqual(
    expect.arrayContaining([
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.USE_BIOMETRIC',
      'android.permission.USE_FINGERPRINT',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.ACCESS_WIFI_STATE',
      'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
      'android.permission.READ_APP_BADGE',
      'com.sec.android.provider.badge.permission.WRITE',
    ]),
  );
  expect(blocked).toHaveLength(24);
  expect(new Set(blocked).size).toBe(blocked.length);
  // Never block what the app needs.
  for (const needed of ['LOCATION', 'POST_NOTIFICATIONS', 'INTERNET', 'NETWORK_STATE', 'c2dm']) {
    expect(blocked.filter((p) => p.includes(needed))).toEqual([]);
  }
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

// Task 22 step 0 (D6): APP_VARIANT picks the worker and the config key. Unset is
// `local`, the default export: no worker URL, the production key.
describe('build variants', () => {
  test('APP_VARIANT unset or empty is local: no workerUrl, the production public key', () => {
    expect(appVariant(undefined)).toBe('local');
    expect(appVariant('')).toBe('local');
    const local = appConfigFor('local');
    expect(local.extra).not.toHaveProperty('workerUrl');
    expect(local.extra?.configPublicKey).toBe(CONFIG_PUBLIC_KEYS.production);
    expect(appConfig).toEqual(local);
  });

  test.each(['development', 'preview'] as const)(
    '%s talks to staging with the staging key',
    (variant) => {
      expect(appVariant(variant)).toBe(variant);
      const { extra } = appConfigFor(variant);
      expect(extra?.workerUrl).toBe(WORKER_URLS.staging);
      expect(extra?.configPublicKey).toBe(CONFIG_PUBLIC_KEYS.staging);
    },
  );

  test('production talks to production with the production key', () => {
    expect(appVariant('production')).toBe('production');
    const { extra } = appConfigFor('production');
    expect(extra?.workerUrl).toBe(WORKER_URLS.production);
    expect(extra?.configPublicKey).toBe('UmDmbB-RlET6ug895Fy8uETuUwL59kMzSgDvb3ZtDJE');
  });

  test('an unknown APP_VARIANT throws, naming the value', () => {
    expect(() => appVariant('prod')).toThrow(/prod/);
  });

  // Final review I4: on an EAS builder, unset would silently build an app with
  // no worker, so it fails the build instead.
  test('APP_VARIANT unset or empty fails an EAS build', () => {
    expect(() => appVariant(undefined, true)).toThrow(/APP_VARIANT/);
    expect(() => appVariant('', true)).toThrow(/APP_VARIANT/);
    expect(appVariant('production', true)).toBe('production');
  });

  test('every worker URL is an https origin that workerUrlFrom keeps as is', () => {
    for (const url of Object.values(WORKER_URLS)) {
      expect(workerUrlFrom({ workerUrl: url })).toBe(url);
    }
    expect(new URL(WORKER_URLS.staging).host.startsWith('airtruth-staging.')).toBe(true);
    expect(WORKER_URLS.staging).not.toBe(WORKER_URLS.production);
  });

  // Task 11b D18: staging signs with its own key, so a staging config can never
  // pass as production's.
  test('staging and production keys differ and are 43 base64url characters', () => {
    expect(CONFIG_PUBLIC_KEYS.staging).not.toBe(CONFIG_PUBLIC_KEYS.production);
    for (const key of Object.values(CONFIG_PUBLIC_KEYS)) {
      expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
  });

  test.each(['development', 'preview', 'production'] as const)(
    '%s keeps the ids, plugins and Android settings of local',
    (variant) => {
      const { extra, ...rest } = appConfigFor(variant);
      const { extra: localExtra, ...localRest } = appConfigFor('local');
      expect(rest).toEqual(localRest);
      const { workerUrl: _w, configPublicKey: _k, ...extraRest } = extra ?? {};
      const { configPublicKey: _lk, ...localExtraRest } = localExtra ?? {};
      expect(extraRest).toEqual(localExtraRest);
    },
  );
});

// Task 19, D1: FCM needs google-services.json in the Android build. EAS hands it
// over as a secret file variable, so the path comes from GOOGLE_SERVICES_JSON and
// nothing is set without it (Jest, Metro, local prebuilds).
describe('push notifications (Task 19)', () => {
  test('googleServicesFile comes from GOOGLE_SERVICES_JSON', () => {
    expect(appConfigFor('development', '/tmp/eas/google-services.json').android).toMatchObject({
      googleServicesFile: '/tmp/eas/google-services.json',
    });
    expect(appConfigFor('development').android).not.toHaveProperty('googleServicesFile');
  });

  test('the FCM auto-init plugin is listed (D15)', () => {
    expect(appConfig.plugins).toContain('./plugins/withFcmAutoInitOff');
  });

  // Task 22 step 1: its own file, the mark sized for the 24 dp status bar; the
  // launcher's monochrome layer keeps the 66 dp safe zone and drew too small there.
  test('expo-notifications has the notification icon (D17)', () => {
    const plugins = appConfig.plugins as unknown[];
    const entry = plugins.find((p) => Array.isArray(p) && p[0] === 'expo-notifications') as
      [string, Record<string, unknown>] | undefined;
    expect(entry?.[1]).toEqual({ icon: './assets/notification-icon.png' });
  });

  test('every eas.json profile names its environment, so EAS passes its file variables', () => {
    const { build } = jest.requireActual<{
      build: Record<string, { environment?: string; extends?: string }>;
    }>('../eas.json');
    expect(build.development?.environment).toBe('development');
    expect(build.preview?.environment).toBe('preview');
    expect(build.production?.environment).toBe('production');
  });
});

// Task 22 step 1: the icon, its Android layers, the notification icon and the splash.
describe('app icon and splash (Task 22 step 1)', () => {
  const { readFileSync } = jest.requireActual<{ readFileSync(path: string): Uint8Array }>(
    'node:fs',
  );
  // Width, height and colour type (2 RGB, 6 RGBA) from the PNG's IHDR chunk.
  const png = (path: string) => {
    const bytes = readFileSync(`${__dirname}/../${path}`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20), colorType: bytes[25] };
  };
  const pluginOptions = (name: string) => {
    const plugins = appConfig.plugins as unknown[];
    const entry = plugins.find((p) => Array.isArray(p) && p[0] === name) as
      [string, Record<string, unknown>] | undefined;
    return entry?.[1];
  };

  test('the icon is a 1024 px square with no alpha, which the App Store rejects', () => {
    expect(appConfig.icon).toBe('./assets/icon.png');
    expect(png('assets/icon.png')).toEqual({ width: 1024, height: 1024, colorType: 2 });
  });

  test('the adaptive icon layers are 1024 px; the foreground and monochrome are transparent', () => {
    const { adaptiveIcon } = appConfig.android ?? {};
    expect(adaptiveIcon).toEqual({
      backgroundColor: '#1e90ff',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    });
    expect(png('assets/android-icon-background.png')).toEqual({
      width: 1024,
      height: 1024,
      colorType: 2,
    });
    for (const layer of ['foreground', 'monochrome']) {
      expect(png(`assets/android-icon-${layer}.png`)).toEqual({
        width: 1024,
        height: 1024,
        colorType: 6,
      });
    }
  });

  test('the notification icon is 96 px with alpha, the only channel the status bar draws', () => {
    expect(png('assets/notification-icon.png')).toEqual({ width: 96, height: 96, colorType: 6 });
  });

  test('the splash shows the mark on each theme background', () => {
    expect(pluginOptions('expo-splash-screen')).toEqual({
      image: './assets/splash-icon.png',
      imageWidth: 200,
      resizeMode: 'contain',
      backgroundColor: TOKENS.light.bg,
      dark: { backgroundColor: TOKENS.dark.bg },
    });
    expect(png('assets/splash-icon.png')).toEqual({ width: 1024, height: 1024, colorType: 6 });
  });
});
