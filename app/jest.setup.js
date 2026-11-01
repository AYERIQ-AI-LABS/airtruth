// @expo/vector-icons loads its font through expo-font, which has no asset registry under Jest.
// Stub only the two calls it makes; every other expo-font export stays real.
jest.mock('expo-font', () => ({
  ...jest.requireActual('expo-font'),
  isLoaded: () => true,
  loadAsync: () => Promise.resolve(),
}));

// react-native-mmkv imports react-native-nitro-modules at module level, and
// Nitro looks up its native module there, which throws under Jest. MMKV itself
// switches to an in-memory store under Jest, so it never calls Nitro
// (Task 12 plan, P1).
jest.mock('react-native-nitro-modules', () => ({ NitroModules: {} }));

// jest-expo's automock leaves getRandomValues' array untouched (all zeros),
// so every "random" id under Jest would be "AAAA…". Fill it from Node's
// crypto instead; tests that need fixed bytes mock expo-crypto themselves.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  getRandomValues: (array) => require('node:crypto').getRandomValues(array),
}));

// jest-expo's stand-in for the native emitter hands back subscriptions without
// remove(), and setNotificationHandler removes the previous one, so a layout
// that installs the alert listeners threw on its second mount or unmount
// (Task 19). Stub the listener calls; the rest of expo-notifications stays real.
jest.mock('expo-notifications', () => {
  const subscription = () => ({ remove: () => undefined });
  return {
    ...jest.requireActual('expo-notifications'),
    addPushTokenListener: subscription,
    addNotificationResponseReceivedListener: subscription,
    setNotificationHandler: () => undefined,
    getLastNotificationResponseAsync: () => Promise.resolve(null),
    clearLastNotificationResponseAsync: () => Promise.resolve(),
  };
});

// jest-expo's expo-constants mock has an empty expoConfig ({}), so the app
// version and the config's extra (the config public key) were missing in every
// test. Give it app.config.ts's object, as a device build has (Task 11b, P10;
// app.json until Task 16). With APP_VARIANT unset, the default export is the `local`
// variant, which has no extra.workerUrl, so WORKER_URL stays null (Task 22 step 0, D6).
// The real object's getters are non-configurable, so expoConfig cannot be
// redefined on it. The mock is an object whose prototype is the real one: its
// other getters (manifest, manifest2, expoGoConfig, easConfig) stay lazy and are
// never evaluated or copied (first code review, M9).
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  const constants = Object.create(actual.default, {
    expoConfig: { value: require('./app.config').default, enumerable: true },
  });
  return { ...actual, __esModule: true, default: constants };
});

// Swipe-to-delete and drag reorder on Places (Task 15): gesture handler's own
// Jest mocks for its native module and components, and Reanimated's test setup
// (jest.config.js points at the app's resolver, which applies Reanimated's rules).
require('react-native-gesture-handler/jestSetup');
require('react-native-reanimated').setUpTests();
// Under that resolver, react-native-worklets runs its web build, whose
// getUIRuntimeHolder throws. Gesture handler calls it from a queued task to bind
// its UI runtime (its mocked module then no-ops), so give it an empty holder.
jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => ({}),
}));

// MapLibre looks up its native components at import; Jest has none. The stand-ins
// render Views that carry their props, and expose the ref methods as jest.fns
// (Task 16, D23).
jest.mock('@maplibre/maplibre-react-native', () => require('./test/maplibreMock'));

// NetInfo's own Jest mock (online, cellular); tests that need another state
// replace addEventListener (Task 16, D20).
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);
