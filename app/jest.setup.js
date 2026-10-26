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

// jest-expo's expo-constants mock has an empty expoConfig ({}), so the app
// version and app.json's extra (the config public key) were missing in every
// test. Give it app.json's expo object, as a device build has (Task 11b, P10).
// extra.workerUrl stays absent, so WORKER_URL stays null.
// The real object's getters are non-configurable, so expoConfig cannot be
// redefined on it. The mock is an object whose prototype is the real one: its
// other getters (manifest, manifest2, expoGoConfig, easConfig) stay lazy and are
// never evaluated or copied (first code review, M9).
// It reads app.json because that is the app's config today. When Task 16 moves
// it to app.config.ts, this mock must read that instead; a jestSetup test fails
// as soon as an app.config file exists, so the switch cannot be missed
// (second code review, N13).
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  const constants = Object.create(actual.default, {
    expoConfig: { value: require('./app.json').expo, enumerable: true },
  });
  return { ...actual, __esModule: true, default: constants };
});

// Swipe-to-delete and drag reorder on Places (Task 15): gesture handler's own
// Jest mocks for its native module and components, and Reanimated's test setup
// (jest.config.js points the resolver at Reanimated's, so its JS paths load).
require('react-native-gesture-handler/jestSetup');
require('react-native-reanimated').setUpTests();
// Under Reanimated's resolver, react-native-worklets runs its web build, whose
// getUIRuntimeHolder throws. Gesture handler calls it from a queued task to bind
// its UI runtime (its mocked module then no-ops), so give it an empty holder.
jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => ({}),
}));
