// The app's Jest resolver (Task 15 plan, implementation note 10).
//
// Reanimated 4 and react-native-worklets ship `.native` files that need the native
// runtime, so under Jest some of their modules must resolve to the web build. Their
// own resolvers (`react-native-reanimated/jest/resolver`, which delegates to
// `react-native-worklets/jest/resolver`) decide that with
// `options.basedir.includes('react-native-worklets')` and `…includes('react-native-reanimated')`,
// a substring of the whole path. On Linux pnpm keeps the peer suffix in the
// virtual-store folder (`react-native-reanimated@4.7.1_react-native-worklets@0.13.0_…`),
// so every file inside Reanimated, sortables or gesture handler matched, Reanimated's
// `ReanimatedModule/index.native.js` was skipped for its web `index.js`, and that
// requires react-native-web, which the app does not have (CI on PR #85). On Windows
// pnpm shortens long folder names to a hash, so the bug never showed locally.
//
// This resolver applies the same two rules, deciding by the package that owns the
// importing file: the path segment after the last `node_modules`.

/** Reanimated's list: modules whose web build is the one to use under Jest. */
const WEB_ONLY_IN_JEST = new Set([
  'initializers',
  'mutables',
  'mappers',
  'ConfigHelper',
  'UpdateLayoutAnimations',
  'useAnimatedRef',
  'useAnimatedStyle',
  'WorkletEventHandler',
  'JSPropsUpdater',
  'updateProps',
  'util',
  'css/component/AnimatedComponent',
]);

/** The package a directory belongs to (`@scope/name` or `name`), or null outside node_modules. */
function ownerPackage(basedir) {
  const parts = basedir.split(/[\\/]/);
  const at = parts.lastIndexOf('node_modules');
  if (at === -1) return null;
  const first = parts[at + 1];
  if (!first) return null;
  if (!first.startsWith('@')) return first;
  const second = parts[at + 2];
  return second ? `${first}/${second}` : null;
}

/** Whether `request` from `basedir` should skip the `.native` extensions. */
function dropsNative(request, basedir) {
  const owner = ownerPackage(basedir);
  // Reanimated's rule: its web-only modules, imported relatively from inside it.
  if (owner === 'react-native-reanimated' && request.startsWith('.')) {
    const basename = request.split('/').pop();
    const webOnly = [...WEB_ONLY_IN_JEST].some((entry) =>
      entry.includes('/') ? request.endsWith(entry) : basename === entry,
    );
    if (webOnly) return true;
  }
  // Worklets' rule: anything inside it, and the package itself wherever it is imported.
  return owner === 'react-native-worklets' || request.includes('react-native-worklets');
}

/** @type {import('jest-resolve').SyncResolver} */
function resolver(request, options) {
  if (!dropsNative(request, options.basedir)) return options.defaultResolver(request, options);
  return options.defaultResolver(request, {
    ...options,
    extensions: options.extensions?.filter((ext) => !ext.includes('native')),
  });
}

module.exports = resolver;
module.exports.ownerPackage = ownerPackage;
module.exports.dropsNative = dropsNative;
