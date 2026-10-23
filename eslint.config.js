// ESLint flat config for the whole monorepo.
// - packages/aqi and worker: TypeScript strict + stylistic.
// - app: the same, plus react, react-hooks, react-native and jsx-a11y.
// - app/src/** and app/app/**: every expo-* module except expo-router is
//   imported only through app/src/platform/ (Global Constraints).
// ESLint is pinned to 9.x until eslint-plugin-react, eslint-plugin-react-native
// and eslint-plugin-jsx-a11y publish ESLint 10 support (they call
// context.getFilename / getSourceCode, removed in 10). scripts/lint-smoke.mjs
// proves this config on app-, worker- and package-shaped files.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactNative from 'eslint-plugin-react-native';
import globals from 'globals';
import tseslint from 'typescript-eslint';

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

  // The Expo app's root-level .js config files are CommonJS (no "type": "module" there).
  {
    files: ['app/*.{js,cjs}'],
    languageOptions: { sourceType: 'commonjs' },
  },

  // Shared domain package: no platform globals, no React.
  {
    files: ['packages/**/*.ts'],
    languageOptions: { globals: {} },
  },

  // Cloudflare Worker: service-worker style globals (fetch, Request, crypto, ...).
  {
    files: ['worker/**/*.ts'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },

  // Expo app: React Native + accessibility rules.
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
      'react-native/no-unused-styles': 'error',
      'react-native/no-inline-styles': 'warn',
      'react-native/no-color-literals': 'warn',
      'react-native/no-raw-text': 'off',
      'react/prop-types': 'off',
    },
  },

  // Expo modules go through the platform wrappers, never imported directly.
  // Both the bare module and any subpath are covered; expo-router is the exception.
  {
    files: ['app/src/**/*.{ts,tsx}', 'app/app/**/*.{ts,tsx}'],
    ignores: ['app/src/platform/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['expo-*', 'expo-*/**', '!expo-router', '!expo-router/**'],
              message:
                'Import expo-* modules only through app/src/platform/ (location, notifications, crypto, secureStore, sharing, constants, updates). expo-router is the one exception.',
            },
          ],
        },
      ],
    },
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
