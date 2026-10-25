import * as Font from 'expo-font';

// jest.setup.js stubs only what @expo/vector-icons needs; the rest of expo-font
// must stay real, or later code using it fails with "is not a function".
test('the expo-font mock keeps the module’s other exports', () => {
  expect(Font.isLoaded('Ionicons')).toBe(true);
  expect(typeof Font.useFonts).toBe('function');
  expect(typeof Font.renderToImageAsync).toBe('function');
});
