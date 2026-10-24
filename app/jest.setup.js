// @expo/vector-icons loads its font through expo-font, which has no asset registry under Jest.
jest.mock('expo-font', () => ({
  isLoaded: () => true,
  loadAsync: () => Promise.resolve(),
}));
