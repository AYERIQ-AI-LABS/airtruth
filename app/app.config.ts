// The app's Expo config. It replaced app.json in Task 16 so that Task 16b can
// read GOOGLE_MAPS_API_KEY from the environment; until then the Google engine
// is off in every build (extra.googleMapsEnabled: false, plan Task 16).
import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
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
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    // On for 1.0 (owner decision, 26 October; Task 16 plan, D16; #20): Expo writes
    // android:enableOnBackInvokedCallback="true". With targetSdk 36, ReactActivity and
    // RN's Modal take back through OnBackPressedDispatcher, so JS back handling, the
    // modals and the sheet keep working.
    predictiveBackGestureEnabled: true,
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
    'expo-notifications',
    'expo-font',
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
    configPublicKey: 'UmDmbB-RlET6ug895Fy8uETuUwL59kMzSgDvb3ZtDJE',
    eas: {
      projectId: '06c045fd-6e76-4eb6-8d18-c483cb828955',
    },
    // Task 16b sets this from GOOGLE_MAPS_API_KEY; availableEngines() reads it.
    googleMapsEnabled: false,
  },
};

export default config;
