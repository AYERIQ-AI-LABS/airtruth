// Lint smoke test: proves the ESLint config behaves on the file shapes each
// workspace will contain, before those workspaces exist. Each case lints a
// snippet under a virtual path and asserts exactly which rules fire.
// Run: pnpm lint:smoke
import { ESLint } from 'eslint';

const cases = [
  {
    name: 'app component: expo-* restricted (bare and subpath), react-native rules active, expo-router allowed',
    filePath: 'app/src/components/Smoke.tsx',
    code: `import { Link } from 'expo-router';
import * as Location from 'expo-location';
import { getCurrentPositionAsync } from 'expo-location/build/Location';
import { StyleSheet, Text, View } from 'react-native';

export function Smoke() {
  void Location;
  void getCurrentPositionAsync;
  return (
    <View style={{ padding: 4 }}>
      <Link href="/">home</Link>
      <Text style={styles.used}>hi</Text>
    </View>
  );
}

const styles = StyleSheet.create({ used: { flex: 1 }, unused: { flex: 2 } });
`,
    expectRules: {
      'no-restricted-imports': 2,
      'react-native/no-unused-styles': 1,
      'react-native/no-inline-styles': 1,
    },
  },
  {
    name: 'app component: react-hooks rules active (conditional hook call)',
    filePath: 'app/src/components/Hooks.tsx',
    code: `import { useState } from 'react';

export function Hooks({ on }: { on: boolean }) {
  if (on) {
    const [a] = useState(0);
    return a;
  }
  return 0;
}
`,
    expectRules: { 'react-hooks/rules-of-hooks': 1 },
  },
  {
    name: 'app platform wrapper: may import expo-* directly',
    filePath: 'app/src/platform/location.ts',
    code: `import * as Location from 'expo-location';
export const getPosition = () => Location.getCurrentPositionAsync({});
`,
    expectRules: {},
  },
  {
    name: 'app hook: zustand restricted outside app/src/store (bare and subpath)',
    filePath: 'app/src/hooks/Smoke.ts',
    code: `import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
export const smoke = [create, useShallow];
`,
    expectRules: { 'no-restricted-imports': 2 },
  },
  {
    name: 'app screen: zustand and expo-* both restricted',
    filePath: 'app/app/smoke.tsx',
    code: `import { create } from 'zustand';
import * as Location from 'expo-location';
export const smoke = [create, Location];
`,
    expectRules: { 'no-restricted-imports': 2 },
  },
  {
    name: 'app store: may import zustand, still not expo-*',
    filePath: 'app/src/store/smoke.ts',
    code: `import { create } from 'zustand';
import * as Location from 'expo-location';
export const smoke = [create, Location];
`,
    expectRules: { 'no-restricted-imports': 1 },
  },
  {
    name: 'app platform wrapper: zustand still restricted',
    filePath: 'app/src/platform/smoke.ts',
    code: `import { create } from 'zustand';
export const smoke = create;
`,
    expectRules: { 'no-restricted-imports': 1 },
  },
  {
    name: 'app babel config: CommonJS with Node globals',
    filePath: 'app/babel.config.js',
    code: `module.exports = function (api) {
  api.cache(true);
  return { presets: ['babel-preset-expo'] };
};
`,
    expectRules: {},
  },
  {
    name: 'app metro config: require() allowed in CommonJS config files',
    filePath: 'app/metro.config.js',
    code: `const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
module.exports = config;
`,
    expectRules: {},
  },
  {
    name: 'app test file: non-null assertion and any allowed',
    filePath: 'app/__tests__/smoke.test.tsx',
    code: `const first = [1][0]!;
const loose: any = first;
export { loose };
`,
    expectRules: {},
  },
  {
    name: 'worker: unused variable fails',
    filePath: 'worker/src/index.ts',
    code: `const unused = 1;
export default {
  fetch(request: Request): Response {
    return new Response(request.url);
  },
};
`,
    expectRules: { '@typescript-eslint/no-unused-vars': 1 },
  },
  {
    name: 'worker source: console is banned outside log.ts',
    filePath: 'worker/src/Smoke.ts',
    code: `export function smoke(): void {
  console.log('hi');
}
`,
    expectRules: { 'no-console': 1 },
  },
  {
    name: 'worker log.ts: the one console user',
    filePath: 'worker/src/log.ts',
    code: `export function smoke(): void {
  console.log('hi');
}
`,
    expectRules: {},
  },
  {
    name: 'worker key script: Node globals in .mjs',
    filePath: 'worker/scripts/gen-config-key.mjs',
    code: `console.log(process.argv.length);
`,
    expectRules: {},
  },
  {
    name: 'shared package: clean strict TypeScript passes',
    filePath: 'packages/aqi/src/smoke.ts',
    code: `export const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, n));
`,
    expectRules: {},
  },
  {
    name: 'shared package test file: non-null assertion allowed',
    filePath: 'packages/aqi/test/smoke.test.ts',
    code: `export const first = [1][0]!;
`,
    expectRules: {},
  },
];

const eslint = new ESLint({ cwd: process.cwd() });
let failed = 0;

for (const c of cases) {
  let messages;
  try {
    const [result] = await eslint.lintText(c.code, { filePath: c.filePath });
    messages = result.messages;
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${c.name}\n  crashed: ${err instanceof Error ? err.message : String(err)}`);
    continue;
  }
  const fatal = messages.filter((m) => m.fatal);
  if (fatal.length > 0) {
    failed += 1;
    console.error(`FAIL ${c.name}\n  parse error: ${fatal.map((m) => m.message).join('; ')}`);
    continue;
  }
  const counts = {};
  for (const m of messages) counts[m.ruleId ?? '(none)'] = (counts[m.ruleId ?? '(none)'] ?? 0) + 1;
  const expected = c.expectRules;
  const keys = new Set([...Object.keys(counts), ...Object.keys(expected)]);
  const diffs = [...keys]
    .filter((k) => (counts[k] ?? 0) !== (expected[k] ?? 0))
    .map((k) => `${k}: expected ${expected[k] ?? 0}, got ${counts[k] ?? 0}`);
  if (diffs.length > 0) {
    failed += 1;
    console.error(`FAIL ${c.name}\n  ${diffs.join('\n  ')}`);
  } else {
    console.log(`ok   ${c.name}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} of ${cases.length} lint smoke cases failed`);
  process.exit(1);
}
console.log(`\nall ${cases.length} lint smoke cases passed`);
