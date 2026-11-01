// ESLint flat config for the whole monorepo.
// - packages/aqi and worker: TypeScript strict + stylistic.
// - app: the same, plus react, react-hooks, react-native and jsx-a11y.
// - app/src/** and app/app/**: every expo-* module except expo-router is
//   imported only through app/src/platform/ (Global Constraints).
// ESLint is pinned to 9.x until eslint-plugin-react, eslint-plugin-react-native
// and eslint-plugin-jsx-a11y publish ESLint 10 support (they call
// context.getFilename / getSourceCode, removed in 10). scripts/lint-smoke.mjs
// proves this config on app-, worker- and package-shaped files.
//
// Note: typescript-eslint turns `no-undef` off for TypeScript files (tsc owns
// that check), so the `globals` blocks below matter only for .js/.mjs/.cjs
// files. Platform globals in TypeScript are policed by each workspace's
// tsconfig `lib`/`types`, e.g. packages/aqi uses `lib: ES2022` and `types: []`.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactNative from 'eslint-plugin-react-native';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const APP_FILES = ['app/src/**/*.{ts,tsx}', 'app/app/**/*.{ts,tsx}'];
const EXPO_ONLY_VIA_PLATFORM = {
  group: ['expo-*', 'expo-*/**', '!expo-router', '!expo-router/**'],
  message:
    'Import expo-* modules only through app/src/platform/ (location, notifications, crypto, secureStore, sharing, constants, updates, statusBar, navigationBar). expo-router is the one exception.',
};
const ZUSTAND_ONLY_IN_STORE = {
  group: ['zustand', 'zustand/**'],
  message:
    'Import zustand only in app/src/store/; elsewhere use the hooks the stores export (Task 12, Task 13 D21).',
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/.wrangler/**',
      '**/.expo/**',
      'app/android/**',
      'app/ios/**',
      '.superpowers/**',
      '.remember/**',
      // Git worktrees for branch work (CLAUDE.md): each is a full copy of the repo.
      '.claude/worktrees/**',
      'docs/mockups/**',
      'pnpm-lock.yaml',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.strict,
  ...tseslint.configs.stylistic,

  {
    files: ['**/*.{ts,tsx,js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.es2021 },
    },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },

  // Tooling config files and scripts run under Node, in every workspace
  // (root eslint/commitlint configs, app/babel|metro|jest.config.js, vitest configs).
  {
    files: ['**/*.config.{js,cjs,mjs,ts}', '**/babel.config.js', 'scripts/**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
  },

  // CommonJS files: the Expo app's root-level .js configs (no "type": "module"
  // there; Expo requires CommonJS for babel/metro config), its local config plugins,
  // which Expo loads with require(), and any .cjs file.
  // require() is the module system in these files, so the TS rule against it is off.
  {
    files: ['app/*.js', 'app/plugins/*.js', '**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },

  // The app's Jest setup file runs inside Jest, which provides `jest` as a global.
  {
    files: ['app/jest.setup.js'],
    languageOptions: { globals: { ...globals.jest } },
  },

  // Cloudflare Worker .js/.mjs helpers (if any): service-worker style globals.
  {
    files: ['worker/**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },

  // Worker source logs only through src/log.ts (O1): every line is JSON with
  // an `event` field, never free text.
  {
    files: ['worker/src/**/*.ts'],
    ignores: ['worker/src/log.ts'],
    rules: { 'no-console': 'error' },
  },

  // Tooling run by Node: the worker's config key generator and the app's licence
  // list generator (Task 21b).
  {
    files: ['worker/scripts/*.mjs', 'app/scripts/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },

  // Expo app: React Native + accessibility rules.
  // jsx-a11y keys on DOM elements, so it catches little in React Native; the
  // accessibility-label requirements are tested with React Native Testing Library.
  {
    files: ['app/**/*.{ts,tsx}'],
    plugins: {
      react,
      'react-hooks': reactHooks,
      'react-native': reactNative,
      'jsx-a11y': jsxA11y,
    },
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, __DEV__: 'readonly' },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,
      'jsx-a11y/no-autofocus': ['error', { ignoreNonDOM: true }],
      'react-native/no-unused-styles': 'error',
      'react-native/no-inline-styles': 'warn',
      'react-native/no-color-literals': 'warn',
      'react-native/no-raw-text': 'off',
      'react/prop-types': 'off',
    },
  },

  // Expo modules go through the platform wrappers, never imported directly.
  // Both the bare module and any subpath are covered; expo-router is the exception.
  // Zustand is imported only by the stores in app/src/store/ (Task 12; Task 13, D21).
  // A later block's no-restricted-imports replaces an earlier one for the same
  // file instead of merging, so the three blocks below never overlap.
  {
    files: APP_FILES,
    ignores: ['app/src/platform/**', 'app/src/store/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [EXPO_ONLY_VIA_PLATFORM, ZUSTAND_ONLY_IN_STORE] },
      ],
    },
  },
  {
    files: ['app/src/platform/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [ZUSTAND_ONLY_IN_STORE] }] },
  },
  {
    files: ['app/src/store/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [EXPO_ONLY_VIA_PLATFORM] }] },
  },

  // Tests may use non-null assertions and inline fixtures freely.
  {
    files: ['**/test/**/*.ts', '**/__tests__/**/*.{ts,tsx}', '**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      'react-native/no-inline-styles': 'off',
    },
  },

  // Prettier owns formatting; turn off any rule that would fight it.
  prettier,
);
