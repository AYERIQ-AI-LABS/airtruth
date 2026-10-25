const expoPreset = require('jest-expo/jest-preset');

// @noble/ed25519 and @noble/hashes ship ESM only. jest-expo's first ignore
// pattern lets packages under .pnpm through but still matches the inner
// /node_modules/@noble/ of their real path, so babel never transforms them and
// the import fails (Task 11b plan, P1). Add @noble to that allowlist.
const [first, ...rest] = expoPreset.transformIgnorePatterns;
if (!first.includes('(?!(.pnpm|')) {
  throw new Error(
    'jest.config.js: jest-expo changed its transformIgnorePatterns; update the @noble entry',
  );
}

module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.js'],
  transformIgnorePatterns: [first.replace('(?!(.pnpm|', '(?!(.pnpm|@noble|'), ...rest],
};
