import * as Font from 'expo-font';
import * as Crypto from 'expo-crypto';
import { createMMKV } from 'react-native-mmkv';

// jest.setup.js stubs only what @expo/vector-icons needs; the rest of expo-font
// must stay real, or later code using it fails with "is not a function".
test('the expo-font mock keeps the module’s other exports', () => {
  expect(Font.isLoaded('Ionicons')).toBe(true);
  expect(typeof Font.useFonts).toBe('function');
  expect(typeof Font.renderToImageAsync).toBe('function');
});

// react-native-mmkv imports react-native-nitro-modules at module level, which
// throws under Jest without the jest.setup.js mock (Task 12 plan, P1).
test('react-native-mmkv imports under Jest and createMMKV is an in-memory store', () => {
  const kv = createMMKV({ id: 'jest-setup' });
  kv.set('a', 'b');
  expect(kv.getString('a')).toBe('b');
});

// jest.setup.js replaces only getRandomValues (jest-expo's automock left its
// array all zeros); the rest of expo-crypto must stay as it was.
test('the expo-crypto mock fills random bytes and keeps the other exports', () => {
  const a = Crypto.getRandomValues(new Uint8Array(16));
  const b = Crypto.getRandomValues(new Uint8Array(16));
  expect(a).not.toEqual(b);
  expect(typeof Crypto.randomUUID).toBe('function');
  expect(typeof Crypto.digestStringAsync).toBe('function');
});
