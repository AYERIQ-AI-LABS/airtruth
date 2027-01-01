// The app's Expo config. It replaced app.json in Task 16 so that Task 16b can
// read GOOGLE_MAPS_API_KEY from the environment; until then the Google engine
// is off in every build (extra.googleMapsEnabled: false, plan Task 16).
import type { ExpoConfig } from 'expo/config';

// Task 22 step 0 (D6). EAS sets APP_VARIANT per build profile (eas.json): the
// development and preview builds talk to staging, production to production.
// Unset is `local`: Metro, Jest and `expo prebuild` get no worker URL. A dev
// client reads the config Metro serves, so `APP_VARIANT=development pnpm start`
// is what points it at staging. `eas update` evaluates this file on the
// publisher's machine too, so it needs APP_VARIANT set (Task 22 step 4b).
export type AppVariant = 'local' | 'development' | 'preview' | 'production';

// The workers.dev hosts (worker/wrangler.toml). Public, and fixed in every
// shipped build, so they cannot change without a new release.
export const WORKER_URLS = {
  staging: 'https://airtruth-staging.ayeriq-ai.workers.dev',
  production: 'https://airtruth.ayeriq-ai.workers.dev',
};

// The Ed25519 keys that verify /v1/config. Staging signs with its own key, so
// a staging config never verifies in a production build (Task 11b, D18). Only
// the public halves live here; the private ones are worker secrets.
export const CONFIG_PUBLIC_KEYS = {
  staging: 'rnDvBidarFPPW-q6ofUzTMiA1drLFq0eJzVFSyqMJE8',
  production: 'UmDmbB-RlET6ug895Fy8uETuUwL59kMzSgDvb3ZtDJE',
};

const VARIANTS: readonly AppVariant[] = ['local', 'development', 'preview', 'production'];

/**
 * APP_VARIANT as a variant; unset or empty is `local`, and a typo fails the build.
 * On an EAS builder (`onEasBuild`) unset fails too, so no store build ships
 * without a worker (final review I4).
 */
export function appVariant(raw: string | undefined, onEasBuild = false): AppVariant {
  if (raw === undefined || raw === '') {
    if (onEasBuild) throw new Error('APP_VARIANT must be set on EAS builds (eas.json profile env)');
    return 'local';
  }
  const variant = VARIANTS.find((v) => v === raw);
  if (!variant)
    throw new Error(`Unknown APP_VARIANT "${raw}"; expected one of ${VARIANTS.join(', ')}`);
  return variant;
}

// Permissions that libraries and the Expo template declare and the app never uses.
// Play lists every declared permission on the store page, and the listing promises
// two (location and notifications). scripts/apk-permissions.mjs checks the built APK.
export const BLOCKED_PERMISSIONS = [
  // React Native's debug overlay; the Expo template declares it for every build.
  'android.permission.SYSTEM_ALERT_WINDOW',
  // expo-file-system's legacy storage; the share image is written to the app's cache.
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  // expo-secure-store's biometric option; the app never asks for authentication.
  'android.permission.USE_BIOMETRIC',
  'android.permission.USE_FINGERPRINT',
  // expo-notifications restores scheduled local notifications after a restart; the
  // app has none, its pushes come from the worker.
  'android.permission.RECEIVE_BOOT_COMPLETED',
  // NetInfo's Wi-Fi details (network name, signal); the app reads online or offline only.
  'android.permission.ACCESS_WIFI_STATE',
  // expo-application's install referrer; never read.
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  // Launcher icon badges (expo-notifications' ShortcutBadger); the app sets no badge.
  'android.permission.READ_APP_BADGE',
  'com.anddoes.launcher.permission.UPDATE_COUNT',
  'com.htc.launcher.permission.READ_SETTINGS',
  'com.htc.launcher.permission.UPDATE_SHORTCUT',
  'com.huawei.android.launcher.permission.CHANGE_BADGE',
  'com.huawei.android.launcher.permission.READ_SETTINGS',
  'com.huawei.android.launcher.permission.WRITE_SETTINGS',
  'com.majeur.launcher.permission.UPDATE_BADGE',
  'com.oppo.launcher.permission.READ_SETTINGS',
  'com.oppo.launcher.permission.WRITE_SETTINGS',
  'com.sec.android.provider.badge.permission.READ',
  'com.sec.android.provider.badge.permission.WRITE',
  'com.sonyericsson.home.permission.BROADCAST_BADGE',
  'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
  'me.everything.badger.permission.BADGE_COUNT_READ',
  'me.everything.badger.permission.BADGE_COUNT_WRITE',
];

const shared: ExpoConfig = {
  name: 'AirTruth',
  slug: 'airtruth',
  owner: 'ayeriq-ai-labs',
  scheme: 'airtruth',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'in.ayeriq.airtruth',
  },
  android: {
    package: 'in.ayeriq.airtruth',
    // The icon (Task 22 step 1): masters and the export notes are in docs/store/icon/.
    // The colour is the gradient's start, for launchers that draw no background image.
    adaptiveIcon: {
      backgroundColor: '#1e90ff',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    // Off for 1.0 (owner decision, 27 October; Task 16 plan, D16; #20), revisit at
    // 1.1. Tried on: with enableOnBackInvokedCallback="true", RN 0.88's ReactActivity
    // registers its OnBackPressedCallback (which routes back to JS) only on Android 16+
    // (AndroidVersion.isAtLeastTargetSdk36), so on Android 13 Back on the tabs and in
    // Search left the app instead of navigating.
    predictiveBackGestureEnabled: false,
    // No Android backup of the app's data, so uninstalling removes everything the
    // privacy policy lists (Task 21b, D8).
    allowBackup: false,
    blockedPermissions: BLOCKED_PERMISSIONS,
  },
  plugins: [
    'expo-router',
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'AirTruth uses your location only on this phone to find the nearest air quality monitor.',
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        locationFullAccuracyPermission: false,
      },
    ],
    // The small icon in the status bar and the shade; without one Android draws a
    // white square. No color: the theme has no brand accent (Task 19, D17). Its own
    // file, because the launcher's monochrome layer keeps the 66 dp safe zone and
    // would draw too small at 24 dp (Task 22 step 1).
    ['expo-notifications', { icon: './assets/notification-icon.png' }],
    // No FCM token from Google until alerts are turned on (Task 19, D15).
    './plugins/withFcmAutoInitOff',
    'expo-font',
    // The mark on each theme's background while the app starts (Task 22 step 1). The
    // image is a disc inside Android 12's round splash mask.
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#f4f5f8',
        dark: { backgroundColor: '#0f1115' },
      },
    ],
    'expo-status-bar',
    // MapLibre's Gradle properties and iOS Podfile setup (Task 16, D2).
    '@maplibre/maplibre-react-native',
    // Android draws no contrast scrim behind the three-button bar, so the bar shows the
    // app's own background and its buttons take the style the root layout sets on
    // every theme change. With the scrim on (the default) the bar kept the launch
    // theme's scrim through a live switch (#20; Task 16 plan, D17, F2).
    ['expo-navigation-bar', { enforceContrast: false }],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    eas: {
      projectId: '06c045fd-6e76-4eb6-8d18-c483cb828955',
    },
    // Task 16b sets this from GOOGLE_MAPS_API_KEY; availableEngines() reads it.
    googleMapsEnabled: false,
  },
};

/**
 * The config one variant builds: `shared` plus its worker URL and config key.
 * `googleServicesFile` is the path EAS gives its secret file variable
 * GOOGLE_SERVICES_JSON; without it there is no FCM, so no push token (Task 19, D1).
 */
export function appConfigFor(variant: AppVariant, googleServicesFile?: string): ExpoConfig {
  const worker = variant === 'local' ? null : variant === 'production' ? 'production' : 'staging';
  return {
    ...shared,
    android: { ...shared.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
    extra: {
      ...shared.extra,
      ...(worker ? { workerUrl: WORKER_URLS[worker] } : {}),
      configPublicKey: CONFIG_PUBLIC_KEYS[worker ?? 'production'],
    },
  };
}

export default appConfigFor(
  appVariant(process.env.APP_VARIANT, process.env.EAS_BUILD === 'true'),
  process.env.GOOGLE_SERVICES_JSON || undefined,
);
