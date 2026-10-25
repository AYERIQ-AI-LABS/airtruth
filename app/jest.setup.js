// @expo/vector-icons loads its font through expo-font, which has no asset registry under Jest.
// Stub only the two calls it makes; every other expo-font export stays real.
jest.mock('expo-font', () => ({
  ...jest.requireActual('expo-font'),
  isLoaded: () => true,
  loadAsync: () => Promise.resolve(),
}));
