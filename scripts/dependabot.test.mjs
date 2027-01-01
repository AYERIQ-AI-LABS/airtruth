// Tests for .github/dependabot.yml: Dependabot's version updates must leave
// the Expo SDK's packages and the native modules alone. They move together,
// through `expo install` and a new store build. A Dependabot PR that moved
// react-native from 0.88 to 0.89 under Expo SDK 58 broke every app test suite
// (PR #127).
// Run: node --test scripts/dependabot.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const config = parse(readFileSync(join(root, '.github', 'dependabot.yml'), 'utf8'));
const npm = config.updates.find((u) => u['package-ecosystem'] === 'npm');
const app = JSON.parse(readFileSync(join(root, 'app', 'package.json'), 'utf8'));

// A package that holds native code, or that the Expo SDK pins.
const NATIVE =
  /^(expo|expo-.+|@expo\/.+|jest-expo|react-native|react-native-.+|@react-native\/.+|@react-native-community\/.+|@maplibre\/maplibre-react-native)$/;

const ALL_VERSION_UPDATES = [
  'version-update:semver-major',
  'version-update:semver-minor',
  'version-update:semver-patch',
];

// Dependabot's `dependency-name` takes `*` as a wildcard for any characters.
const matches = (pattern, name) =>
  new RegExp(`^${pattern.split('*').map(escape).join('.*')}$`).test(name);
const escape = (text) => text.replace(/[.+?^${}()|[\]\\/-]/g, '\\$&');

const ignoredFully = (name) =>
  npm.ignore.some(
    (entry) =>
      matches(entry['dependency-name'], name) &&
      (entry['update-types'] === undefined ||
        ALL_VERSION_UPDATES.every((type) => entry['update-types'].includes(type))),
  );

const nativeDeps = Object.keys({ ...app.dependencies, ...app.devDependencies }).filter((name) =>
  NATIVE.test(name),
);

test('the app has native and Expo packages for this test to check', () => {
  assert.ok(nativeDeps.includes('react-native'));
  assert.ok(nativeDeps.includes('expo'));
  assert.ok(nativeDeps.length >= 20, `found ${nativeDeps.length}`);
});

test('version updates ignore every native and Expo package of the app', () => {
  const moved = nativeDeps.filter((name) => !ignoredFully(name));
  assert.deepEqual(moved, []);
});

test('the ignore rules name update types, so security updates still reach these packages', () => {
  // An ignore rule without update-types also blocks Dependabot security updates.
  const blocking = npm.ignore
    .filter((entry) => NATIVE.test(entry['dependency-name'].replaceAll('*', 'x')))
    .filter((entry) => entry['update-types'] === undefined)
    .map((entry) => entry['dependency-name']);
  assert.deepEqual(blocking, []);
});

test('JavaScript-only packages still get version updates', () => {
  for (const name of ['zod', 'zustand', '@tanstack/react-query', '@testing-library/react-native']) {
    assert.equal(ignoredFully(name), false, name);
  }
});
