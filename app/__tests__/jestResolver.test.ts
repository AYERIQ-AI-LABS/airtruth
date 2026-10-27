// The app's Jest resolver (Task 15 plan, implementation note 10): Reanimated's and
// worklets' rules, decided by the package that owns the importing file, not by a
// substring of its whole path.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const resolver = require('../jest.resolver.cjs') as {
  (request: string, options: Options): string;
  ownerPackage(basedir: string): string | null;
  dropsNative(request: string, basedir: string): boolean;
};

interface Options {
  basedir: string;
  extensions: string[];
  defaultResolver(request: string, options: Options): string;
}

// pnpm on Linux keeps the peer suffix in the virtual-store folder name; on Windows
// it shortens names past 60 characters to a hash.
const LINUX = '/home/runner/work/airtruth/airtruth/node_modules/.pnpm';
const linux = {
  reanimated: `${LINUX}/react-native-reanimated@4.7.1_react-native-worklets@0.13.0_@babel+core@7.29.7_supports-color@7.2.0__react-native@0.88.0_react@19.3.0/node_modules/react-native-reanimated/lib/module/ReanimatedModule/js-reanimated`,
  reanimatedRoot: `${LINUX}/react-native-reanimated@4.7.1_react-native-worklets@0.13.0_@babel+core@7.29.7/node_modules/react-native-reanimated/lib/module/featureFlags`,
  worklets: `${LINUX}/react-native-worklets@0.13.0_@babel+core@7.29.7_react-native@0.88.0_react@19.3.0/node_modules/react-native-worklets/lib/module/WorkletsModule`,
  sortables: `${LINUX}/react-native-sortables@1.10.1_react-native-gesture-handler@3.3.0_react-native-reanimated@4.7.1_react-native-worklets@0.13.0/node_modules/react-native-sortables/src/providers`,
  gestureHandler: `${LINUX}/react-native-gesture-handler@3.3.0_react-native-reanimated@4.7.1_react-native-worklets@0.13.0_react-native@0.88.0/node_modules/react-native-gesture-handler/src/handlers/gestures`,
};
const WINDOWS = 'D:\\ayeriq-work\\airtruth\\node_modules\\.pnpm';
const windows = {
  reanimated: `${WINDOWS}\\react-native-reanimated@4.7_6b92e7405395e0293fbc142964661ab5\\node_modules\\react-native-reanimated\\lib\\module\\ReanimatedModule`,
  worklets: `${WINDOWS}\\react-native-worklets@0.13._ba52eb17b873663b1f70c4c339947148\\node_modules\\react-native-worklets\\src\\WorkletsModule`,
  scoped: `${WINDOWS}\\@expo+vector-icons@15.1.1_abc\\node_modules\\@expo\\vector-icons\\build`,
};

test.each([
  [linux.reanimated, 'react-native-reanimated'],
  [linux.worklets, 'react-native-worklets'],
  [linux.sortables, 'react-native-sortables'],
  [linux.gestureHandler, 'react-native-gesture-handler'],
  [windows.reanimated, 'react-native-reanimated'],
  [windows.worklets, 'react-native-worklets'],
  [windows.scoped, '@expo/vector-icons'],
  ['/home/runner/work/airtruth/airtruth/app/src/components', null],
])('ownerPackage(%s) is %s', (basedir, owner) => {
  expect(resolver.ownerPackage(basedir)).toBe(owner);
});

test('inside Reanimated, a native module stays native even with a worklets peer suffix', () => {
  // The CI failure: ReanimatedModule/index.native.js was skipped for the web build.
  expect(resolver.dropsNative('../ReanimatedModule', linux.reanimatedRoot)).toBe(false);
  expect(resolver.dropsNative('./index', linux.reanimated)).toBe(false);
  expect(resolver.dropsNative('../ReanimatedModule', windows.reanimated)).toBe(false);
});

test('Reanimated’s web-only files resolve to their web build, on both layouts', () => {
  for (const basedir of [linux.reanimated, windows.reanimated]) {
    expect(resolver.dropsNative('./useAnimatedStyle', basedir)).toBe(true);
    expect(resolver.dropsNative('../css/component/AnimatedComponent', basedir)).toBe(true);
  }
});

test('gesture handler and sortables keep native files despite their peer suffixes', () => {
  for (const basedir of [linux.sortables, linux.gestureHandler]) {
    expect(resolver.dropsNative('./util', basedir)).toBe(false);
    expect(resolver.dropsNative('./useAnimatedStyle', basedir)).toBe(false);
    expect(resolver.dropsNative('react-native-reanimated', basedir)).toBe(false);
  }
});

test('worklets resolves its web build, from inside it or when imported', () => {
  expect(resolver.dropsNative('./NativeWorklets', linux.worklets)).toBe(true);
  expect(resolver.dropsNative('./NativeWorklets', windows.worklets)).toBe(true);
  expect(resolver.dropsNative('react-native-worklets', linux.gestureHandler)).toBe(true);
});

test('the resolver passes the native extensions through unless the rule drops them', () => {
  const extensions = ['.native.js', '.android.js', '.js'];
  const seen = (request: string, basedir: string) =>
    resolver(request, {
      basedir,
      extensions,
      defaultResolver: (_req, options) => options.extensions.join(','),
    });
  expect(seen('../ReanimatedModule', linux.reanimatedRoot)).toBe('.native.js,.android.js,.js');
  expect(seen('./NativeWorklets', linux.worklets)).toBe('.android.js,.js');
});

// Task 16, D23: MapLibre and NetInfo keep their native builds; Jest mocks them
// instead (jest.setup.js), so the resolver must not route them to a web build.
test('MapLibre and NetInfo keep their native extensions, on Linux paths too', () => {
  const maplibre = `${LINUX}/@maplibre+maplibre-react-native@11.5.0_@types+geojson@7946.0.16_@types+react@19.3.0_expo@58.0.17_react-native-worklets@0.13.0/node_modules/@maplibre/maplibre-react-native/lib/module/components/map`;
  const netinfo = `${LINUX}/@react-native-community+netinfo@12.0.1_react-native@0.88.0_react@19.3.0/node_modules/@react-native-community/netinfo/lib/module/internal`;
  expect(resolver.ownerPackage(maplibre)).toBe('@maplibre/maplibre-react-native');
  expect(resolver.dropsNative('./MapNativeComponent', maplibre)).toBe(false);
  expect(resolver.dropsNative('@maplibre/maplibre-react-native', linux.sortables)).toBe(false);
  expect(resolver.ownerPackage(netinfo)).toBe('@react-native-community/netinfo');
  expect(resolver.dropsNative('./nativeModule', netinfo)).toBe(false);
});
