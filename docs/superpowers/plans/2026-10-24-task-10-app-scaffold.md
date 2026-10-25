# Task 10: Expo app scaffold, theme, i18n, tabs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create `app/` as the `@airtruth/app` workspace: an Expo SDK 58 Router app inside the pnpm monorepo, with the mockup theme tokens, i18next, the five tabs, a `Screen` component, and Jest tests, all passing `pnpm check` on Windows and Linux.

**Architecture:** Expo Router owns navigation (`app/app/`), and everything else lives in `app/src/`. Theme is a pure `resolveTheme(system, setting)` plus a thin `useTheme()` hook, so Task 12 only has to pass the stored setting in. Strings come from `app/src/i18n/en.json` through i18next, which is initialised synchronously at import, so the first render is never untranslated. Every `expo-*` import except `expo-router` goes through `app/src/platform/` (Global Constraints). This task adds the first wrapper, `statusBar.ts`.

**Tech Stack** (probe-verified on 24 October): Expo SDK 58 (`expo ~58.0.17`, one patch behind `latest`, D4), React Native 0.88.0, React 19.3.0, `expo-router ~58.0.25`, `react-native-safe-area-context ~5.10.1`, `react-native-screens ~4.30.0`, `@expo/vector-icons ^15.1.1` (Ionicons), `expo-font ~58.0.9`, `expo-location ~58.0.18`, `expo-notifications ~58.1.6`, i18next 26 and react-i18next 17. Tests: Jest 30 (`jest ^30.5.2`; `expo` bundles no `jest` entry, so pnpm writes `^`), `jest-expo ~58.0.12`, `@react-native/jest-preset 0.88.0`, `@testing-library/react-native ^14.1.0`. TypeScript stays `^5.9.3` (the template pins 6.0; the repo pins 5.x, Q1). The `expo-*` patch numbers are as of 24 October. `~58.0.17` is a floor: from about 23:30Z on 24 October (05:00 IST, 25 October) pnpm resolves it to 58.0.19, and the offline `expo install` then writes that version's companions (D4).

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7 (five tabs), §12 (Expo, Router, i18next; dark theme as mocked, system font, 44 pt targets), §13 (strings in i18next from day one); `docs/mockups/all-screens-both-themes.html` (tokens, tab bar); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 10 and Global Constraints; issue #10, and the `.gitignore` item of issue #31. No readiness id is cited by this task.

## Probe findings that shaped this plan

Baseline: `main` at `e7a447a`. Branch `feat/app-scaffold`, worktree `.claude/worktrees/app-scaffold`. A full probe ran in this worktree on 24 October and was then wiped (`git status` clean). The probe's final files are in the session scratchpad, for reference only.

1. **P1: Scaffold.** `pnpm create expo-app app --template blank-typescript --yes` (create-expo-app 5.0.0) generates `App.tsx`, `index.ts`, `app.json`, `tsconfig.json`, `assets/` (6 PNGs), `.gitignore`, `AGENTS.md`, `LICENSE` (Expo's own MIT, "650 Industries") and `.claude/settings.json` (it enables an Expo Claude plugin). It pins `typescript ~6.0.3`. It then runs a root `pnpm install`, which fails (P2). It creates no nested `.git` and no app lockfile.
2. **P2: Install.** pnpm's default isolated layout works, with no `.npmrc` and no `node-linker=hoisted`. Jest brings `@parcel/watcher` and `unrs-resolver`, which fail with `ERR_PNPM_IGNORED_BUILDS` until `allowBuilds` lists them as `false`; their prebuilt binaries still work. Expo's 23 October patch train (published around 23:25Z) trips pnpm's one-day `minimumReleaseAge`. pnpm then writes 18 `minimumReleaseAgeExclude` entries, without which `--frozen-lockfile` (CI) fails. On Windows, pnpm 12 twice failed with "concurrent package import did not settle", and simply re-running fixed it. A cold install takes 73 s, a warm one 3–10 s.
3. **P3: No Metro or Babel config needed.** `expo/metro-config`'s defaults detect the workspace. `expo export --platform android` (31 s) and `--platform ios` (27 s) bundle with no device, and the bundle contains `@airtruth/aqi`'s band colours and zod 4. The default `babel-preset-expo` covers both Metro and Jest.
4. **P4: TypeScript.** `"extends": ["../tsconfig.base.json", "expo/tsconfig.base"]` passes under 5.9.3: the repo's strict flags apply, and Expo's `jsx`, `lib` and `module` win. Extending only the repo base fails (TS17004). `expo install --check` fails on the 5.9 pin unless `package.json` has `"expo": { "install": { "exclude": ["typescript"] } }`. Upstream type mismatch: RN 0.88's `ColorValue` includes `null | number`, but `@expo/vector-icons` accepts `string | OpaqueColorValue`. Typed routes work locally, but `.expo/types` is generated only by `expo start`, so CI typechecks `href`s as plain strings.
5. **P5: Jest.** `preset: 'jest-expo'` needs no `transformIgnorePatterns` under pnpm, and `@airtruth/aqi`'s TS source is transformed. `@expo/vector-icons` throws "Module "1" is missing from the asset registry" unless a setup file mocks `expo-font` (`isLoaded: () => true`, `loadAsync: () => Promise.resolve()`). `renderRouter` from `expo-router/testing-library` is **async**. Its string directory is resolved against the working directory, which is `app/` under both `pnpm --filter` and `pnpm -r`. Tab buttons are `role="button"`, labelled `"Now, tab, 1 of 5"`. `jest.spyOn(ReactNative, 'useColorScheme')` takes effect. A cold run takes 62 s, a warm one 9–15 s.
6. **P6: Lint.** The existing app ESLint block works on all files. The template's `expo-status-bar` import breaks the `expo-*` rule, so it needs a platform wrapper. `jest.setup.js` needs Jest globals (`no-undef jest`). `pnpm lint:smoke` still passes.
7. **P7: Audit.** `pnpm audit --prod --audit-level=high` fails on two highs, both reached through `@expo/cli`, which `expo` lists as a dependency:
   - node-forge 1.4.0 (GHSA-86w9-cpqp-85rv), which has no patched release;
   - zod 3.25.76 (GHSA-mrhx-c7xc-m3w5), where `@expo/cli` wants `zod ^3`.

   Neither is in the app bundle (node-forge is confirmed absent): `@expo/cli` is the dev server and build CLI.
8. **P8: Doctor and config.** `expo-doctor` passes 20/20 once `expo-font` is a direct dependency (it is a native peer of `@expo/vector-icons`). `expo config --type public` shows the expected name, slug, scheme, package and bundle id, and the plugins.
9. **P9: No Android SDK or emulator on this machine.** The "tabs render on a device" check is the owner's: Expo Go on their phone, scanning the `expo start` QR code. (Note, 25 October: Expo Go stopped working for this app at Task 12, which added MMKV and the first EAS development build. The Expo Go wording here and in D12 is this task's history.)
10. **P10: `expo install` ignores the installed `expo`.** Online, `expo install`, `expo install --check` and `expo-doctor` take versions from Expo's servers, which list the SDK's newest patches. With `expo` 58.0.17 installed, `expo install` still wrote `expo-router 58.0.26`, `expo-font 58.0.10` and `expo-location 58.0.19` (all from the 23 October train), and pnpm added five `minimumReleaseAgeExclude` entries (`expo-font`, `expo-glass-effect`, `expo-location`, `expo-router`, `expo-server`). With `EXPO_OFFLINE=1`, all three read the installed `expo`'s `bundledNativeModules.json` instead: `expo install` wrote `expo-router ~58.0.25`, `expo-font ~58.0.9` and `expo-location ~58.0.18`, and pnpm wrote no exclusions. Then a clean `pnpm install --frozen-lockfile` passed, `expo install --check` reported "Dependencies are up to date", `expo-doctor` passed 20/20, and `pnpm audit --prod` showed the same two highs as P7. Online, the last two flag the four packages as one patch behind. Both print "Dependency validation is unreliable in offline-mode", which is only a warning.

## Decisions (need owner sign-off before Task 1 starts)

| #   | Question | Recommended |
| --- | -------- | ----------- |
| D1  | Package name | `@airtruth/app`, matching `@airtruth/aqi` and `@airtruth/worker`. The master plan's `pnpm --filter airtruth-app` changes to `--filter @airtruth/app`. |
| D2  | Expo SDK | SDK 58 (current stable since 29 September), at the versions in Tech Stack. On 24 October that is the patch set that shipped with `expo` 58.0.17 on 21 October, not the 23 October train. Later, it is whatever set matches the `expo` pnpm resolves (D4). Expo has no LTS line; older SDKs only get `sdk-NN` backports, and the Play Store's Expo Go runs the newest SDK only (P9). TypeScript stays `^5.9.3`, with `expo.install.exclude: ["typescript"]` (P4). |
| D3  | Config files | No `metro.config.js` and no `babel.config.js` (P3). The master plan's Step 1 ("ensure `metro.config.js` watches the monorepo root") is dropped. `eas.json` moves to Task 16, the first task that runs an EAS build. Until then it would be an unused file, and `eas init` writes the project id then anyway. `jest.config.js` plus `jest.setup.js` (the `expo-font` mock, P5). |
| D4  | Release-age exclusions (P2, P10) | Never commit `minimumReleaseAgeExclude`. Set `expo` to `~58.0.17`, the newest `expo` over a day old on 24 October, and run every `expo install`, `expo install --check`, `expo-doctor` and `expo start` with `EXPO_OFFLINE=1`, so the companion packages follow the installed `expo`'s own `bundledNativeModules.json` (P10). Then Task 10 needs no wait for Expo's 23 October train to age. The range is a floor, not a pin: pnpm takes the newest matching `expo` that is over a day old, and offline `expo install` follows whatever it took, so the rule holds on any day. Once the lockfile is committed, CI's `--frozen-lockfile` keeps it fixed; only `pnpm update`, a deleted lockfile or a Dependabot bump moves `expo`. Online validation flags the companions as behind until then. Never act on that with `expo install --fix`. pnpm's `trustLockfile` default (`false`) re-applies `minimumReleaseAge` to every lockfile entry, which is why `--frozen-lockfile` failed in P2, so a single too-new entry breaks CI as well as the local install. If `expo` 58.0.17's set ever trips the age check (a fresh transitive patch), lower that package's floor by one patch, as Task 6 did for `@cloudflare/workers-types`. Moving to the newer patches is a later `chore(deps)` PR, once they are a day old. After every install, `git diff pnpm-workspace.yaml` may show only the `allowBuilds` and `audit` lines. |
| D5  | Audit (P7) | `audit: { ignore: [GHSA-86w9-cpqp-85rv, GHSA-mrhx-c7xc-m3w5] }` in `pnpm-workspace.yaml` (pnpm 12's name; `auditConfig.ignoreGhsas` is the deprecated pre-11.16 one). Each gets a row in `docs/governance/accepted-risks.md`: dev-tooling only, not in the bundle, revisited at Task 22 and on every Expo SDK bump. No override can fix them: zod 3 has no patched 3.x and `@expo/cli` wants `^3`, and node-forge has no patched release. `--ignore-unfixable` would cover node-forge only. Dropping `--prod` from the gate, or excluding `app`, would hide real runtime advisories. |
| D6  | Status bar | `app/src/platform/statusBar.ts` re-exports `StatusBar` from `expo-status-bar`. The wrapper list in the master plan's Global Constraints and in the ESLint rule message gains `statusBar` (CONTRIBUTING states the rule without a list). From Task 3 the root layout passes `style={name === 'dark' ? 'light' : 'dark'}` from `useTheme()`, not `"auto"`. Then Task 12's stored theme override also sets the status bar, with no edit to `_layout.tsx`. |
| D7  | Template leftovers | Scaffold with `--no-install --no-agents-md`. That skips the failing install (with its 18 auto-written release-age lines), `AGENTS.md` (which contradicts the repo's rules, for example `src/app/` for routes and `npx`) and `.claude/settings.json` (a committed plugin toggle is the owner's call, not a template's). Delete `App.tsx`, `index.ts` (`main` becomes `expo-router/entry`), `app/LICENSE` (the repo's MIT `LICENSE` covers `app/`) and `app/.gitignore` (merged into the root one, D8). `expo start` with typed routes then writes its own `app/.gitignore` unless one already lists `expo-env.d.ts`. So Task 3 commits a three-line `app/.gitignore` that holds only that entry; it is not the template's file. Keep the template `assets/` as placeholder icons until the app icon is designed (spec §18). |
| D8  | `.gitignore` (issue #31 item) | Add to the root `.gitignore`: `credentials.json`, `.dev.vars.*`, `google-services.json`, `GoogleService-Info.plist`, `*.apk`, `*.aab`, `*.ipa`, `*.pem`, `*.key`, `expo-env.d.ts`, `.kotlin/`, `.metro-health-check*`, `*.orig.*`. Tick that item on #31. |
| D9  | Theme resolution | `resolveTheme(system: ColorSchemeName, setting: ThemeSetting = 'system'): ThemeName`. An explicit setting wins. `'system'` follows the OS, and an unknown scheme (`null` or `undefined`) falls back to `'dark'`, because the mockups are dark-first (spec §12). `useTheme()` calls it with `useColorScheme()` and `'system'`; Task 12 passes the stored setting. |
| D10 | Tab bar | `headerShown: false` (each screen's `Screen` shows its title). Colours as in the mockup's `.tabs`: background `tabBar`, top border `border`, active `text`, inactive `muted`. Ionicons outlines: `speedometer-outline`, `location-outline`, `map-outline`, `trending-up-outline` and `information-circle-outline`. The icon colour is passed as `typeof color === 'string' ? color : undefined` (P4). Labels come from i18n. |
| D11 | i18n init | `i18next.use(initReactI18next).init({ lng: 'en', fallbackLng: 'en', resources: { en: { translation: en } }, initAsync: false, interpolation: { escapeValue: false }, returnNull: false })`, run once at import of `src/i18n/index.ts`. The root layout imports it first. English only (spec §13), so no language detector yet; Task 18 adds the language setting. |
| D12 | Device check (P9) | The automated proof is `expo export` for Android and iOS (both platforms, per the cross-platform constraint). The owner's Expo Go check on a phone is listed in the PR as a manual step. It does not block CI, but issue #10's acceptance needs it ticked before merge. |
| D13 | Task 1 without tests | Task 1 is toolchain only, so it has no tests (`"test": "jest --passWithNoTests"` until Task 2) and commits no user-visible strings: the tab screens render an empty `View`, and the `Tabs.Screen`s have no `title` (route names show until Task 3). TDD starts at Task 2. |

## Global Constraints

- Cross-platform: nothing is guarded by `Platform.OS === 'android'`, and both `expo export --platform android` and `--platform ios` must bundle (master plan Global Constraints).
- Every `expo-*` module except `expo-router` is imported only through `app/src/platform/`. Every user-visible string comes from `app/src/i18n/en.json` (`.claude/rules/app.md`).
- Tests are Jest (`jest-expo`) with React Native Testing Library, never Vitest (`.claude/rules/app.md`). In RNTL 14, `render`, `renderHook`, `fireEvent` and `act` return Promises, as does `renderRouter`. Always `await` them, and query through `screen` (P5).
- Token values are exactly the master plan's: dark `bg #0f1115, surface #171a22, surface2 #1e2230, border #2b3040, text #ffffff, muted #9aa0ad, tabBar #0b0d12, skeleton #232735`; light `bg #f4f5f8, surface #ffffff, surface2 #eef0f4, border #dfe3ea, text #111318, muted #5f6673, tabBar #ffffff, skeleton #e3e6ec`. `BAND_COLORS` is re-exported from `@airtruth/aqi`, never copied.
- Do not change the ESLint 9 or TypeScript 5 pins (CLAUDE.md). Do not commit `minimumReleaseAgeExclude` (D4).
- TDD per CLAUDE.md, from Task 2 on: stubs first, so the new tests fail on an assertion, not an import error. Task 1 is toolchain scaffolding; its proof is the gate commands listed there (D13).
- Every commit leaves `pnpm check` green and ends with a `Co-Authored-By:` trailer naming the Claude model that wrote it. Never copy it from an earlier commit. On Windows, pass messages as PowerShell `@'…'@` here-strings. If pnpm fails with "concurrent package import did not settle", re-run it (P2).
- The PR title is `feat(app): Expo scaffold, theme tokens, i18n, tab navigation`, and the body says `Closes #10`.

## Review Focus

1. The OS reports no colour scheme (`null`, which happens on some Android builds and in Jest). The app must render dark, not crash or pick light. Test in Task 2.
2. A string missing from `en.json` must not ship as a raw key such as `tabs.now`. The test asserts the rendered labels, and a separate test checks that every `en.json` value is a non-empty string. Test in Task 3.
3. A fresh clone on Linux CI (`pnpm install --frozen-lockfile`, then `pnpm check`) must pass with no committed release-age exclusions and no locally generated `.expo/types`. Verified in Task 1, then on the PR's CI run.
4. The template's Expo `LICENSE`, `App.tsx`, `index.ts` or `.gitignore` (the committed `app/.gitignore` is the one-entry file from D7) must not slip into the commit, and neither may an `AGENTS.md` or `.claude/` if `--no-agents-md` is ever dropped. They change licensing, entry points or agent behaviour for `app/` (D7). Check in Task 1 Step 6.
5. The largest OS font size must not clip the tab labels or the `Screen` title. A full check belongs to Task 14's layouts. Here, `Screen`'s title uses no fixed height and `allowFontScaling` is not disabled anywhere. Test in Task 3.

## File structure

```
app/
  package.json           @airtruth/app; main expo-router/entry; scripts start, typecheck, test
  app.json               name, slug, scheme, ids, plugins, typedRoutes
  tsconfig.json          extends ../tsconfig.base.json + expo/tsconfig.base
  jest.config.js         preset jest-expo, setupFiles
  jest.setup.js          expo-font mock
  assets/                template placeholders
  app/_layout.tsx        root Stack; imports src/i18n first; StatusBar
  app/(tabs)/_layout.tsx five tabs, themed, i18n labels
  app/(tabs)/{index,places,map,trend,about}.tsx   placeholders via Screen
  src/platform/statusBar.ts
  src/theme/tokens.ts    ThemeName, ThemeSetting, Tokens, TOKENS, BAND_COLORS
  src/theme/useTheme.ts  resolveTheme, useTheme
  src/i18n/index.ts      i18next init (sync)
  src/i18n/en.json
  src/components/Screen.tsx
  __tests__/theme.test.tsx  __tests__/i18n.test.ts  __tests__/screen.test.tsx  __tests__/tabs.test.tsx
  README.md
.gitignore  pnpm-workspace.yaml  pnpm-lock.yaml  eslint.config.js
README.md  CONTRIBUTING.md  CLAUDE.md (Layout)  docs/... (Task 3 sync)
```

---

### Task 1: Workspace scaffold and toolchain

**Files:**
- Create: everything under `app/` listed above except `src/theme`, `src/i18n`, `src/components` and `__tests__`. The tab screens render an empty `View` for now (D13).
- Modify: `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.gitignore`, `eslint.config.js`, `docs/governance/accepted-risks.md`
- Delete: the template files in D7

**Interfaces:**
- Produces:
  - Workspace `@airtruth/app` with scripts `"start": "expo start"`, `"typecheck": "tsc --noEmit"` and `"test": "jest"`, so the root gate's `pnpm -r run` picks it up.
  - `app.json` as master plan Task 10 says, plus `"plugins": ["expo-router", ["expo-location", { "locationWhenInUsePermission": "AirTruth uses your location only on this phone to find the nearest air quality monitor.", "locationAlwaysAndWhenInUsePermission": false, "locationAlwaysPermission": false }], "expo-notifications", "expo-font"]` and `"experiments": { "typedRoutes": true }`. Drop `ios.supportsTablet` (phones only in 1.0) and the `web` block.
  - `src/platform/statusBar.ts`: `export { StatusBar } from 'expo-status-bar';`

- [ ] **Step 1: Scaffold.** Move `app/README.md` aside. Run `pnpm create expo-app app --template blank-typescript --yes --no-install --no-agents-md` (D7). Delete the D7 files, and restore `app/README.md`.

- [ ] **Step 2: Dependencies.**
  - Set `name` to `@airtruth/app`, `private` to `true` and `main` to `expo-router/entry`. Set `expo` to `~58.0.17` (the template writes `~58.0.19`, D4). Set `typescript` to `^5.9.3` and add `expo.install.exclude: ["typescript"]`. Add `@airtruth/aqi: workspace:*`.
  - In `pnpm-workspace.yaml`, add `'@parcel/watcher': false` and `unrs-resolver: false` under `allowBuilds`, with a comment that Jest's watchers ship prebuilt binaries. Add `audit.ignore` (D5).
  - Run `pnpm install` at the root, so that `expo` is in `node_modules` for `expo install`.
  - Every Expo CLI command in this plan sets `EXPO_OFFLINE` on its own command line (D4, P10). Shell state does not carry over between tool calls, so a variable set once does not cover later commands. In PowerShell write `$env:EXPO_OFFLINE='1'; pnpm exec expo …`, and in bash `EXPO_OFFLINE=1 pnpm exec expo …`. The commands below use the PowerShell form.
  - From `app/`: `$env:EXPO_OFFLINE='1'; pnpm exec expo install expo-router react-native-safe-area-context react-native-screens expo-linking expo-constants expo-status-bar expo-font @expo/vector-icons expo-location expo-notifications`.
  - Then `$env:EXPO_OFFLINE='1'; pnpm exec expo install --dev jest-expo jest @types/jest @testing-library/react-native @react-native/jest-preset`, and `pnpm add i18next react-i18next`.
  - After each install, `git diff pnpm-workspace.yaml` may show only the `allowBuilds` and `audit` lines (D4). Each `expo-*` range in `app/package.json` must equal that package's entry in the installed `expo`, read from `app/` with `node -p "require('expo/bundledNativeModules.json')['expo-router']"` (likewise for `expo-font` and `expo-location`). A newer range means `EXPO_OFFLINE` was not set.

- [ ] **Step 3: Config.**
  - `tsconfig.json` (P4): `extends` both bases, and `include: ["**/*.ts", "**/*.tsx", ".expo/types/**/*.ts", "expo-env.d.ts"]`.
  - `jest.config.js`: `{ preset: 'jest-expo', setupFiles: ['<rootDir>/jest.setup.js'] }`. `jest.setup.js`: the `expo-font` mock (P5), with a one-line comment on why.
  - `eslint.config.js`: a block giving `app/jest.setup.js` `globals.jest`. Add `statusBar` to the wrapper list in the rule message (D6).
  - `.gitignore`: the D8 lines.
  - `app/app/_layout.tsx`: `<Stack screenOptions={{ headerShown: false }} />` plus `<StatusBar style="auto" />` from the wrapper (Task 3 switches it to the theme, D6). The tabs layout: five `Tabs.Screen` with no `title` (D13; Task 3 adds the i18n titles).

- [ ] **Step 4: Verify the toolchain.** Run `pnpm format` first: the template's `app.json` and `tsconfig.json` are not in Prettier's style, and the pre-commit hook formats only at commit time, after this gate. Then each must succeed:
  - `pnpm install --frozen-lockfile` (after deleting `node_modules`, to mimic CI);
  - `$env:EXPO_OFFLINE='1'; pnpm dlx expo-doctor`, run from `app/` (all checks pass; `expo-doctor` is its own package, not a bin of `expo`; online, it flags the companions as behind, D4);
  - `$env:EXPO_OFFLINE='1'; pnpm --filter @airtruth/app exec expo install --check` (same reason);
  - `pnpm --filter @airtruth/app exec expo export --platform android --output-dir <scratchpad>/export-android`, and the same for `ios`;
  - `pnpm --filter @airtruth/app exec expo config --type public`, which shows `in.ayeriq.airtruth` for both platforms;
  - `pnpm check`. At this point `jest` finds no tests: give `"test"` the flag `--passWithNoTests` until Task 2, and drop it there.

- [ ] **Step 5: accepted-risks.** Two rows, each with id `S4` (the `pnpm audit --prod` gate that Task 1b closed):
  - What is open: "`pnpm audit --prod` ignores GHSA-86w9-cpqp-85rv (node-forge, no fix)" for one row, and "GHSA-mrhx-c7xc-m3w5 (zod 3 under `@expo/cli`)" for the other.
  - Why: "Reached only through `@expo/cli`, the dev server and build CLI; not in the app bundle (verified with `expo export`, 24 October)."
  - Revisit: "Every Expo SDK bump, and Task 22."

- [ ] **Step 6: Commit** `feat(app): scaffold the Expo workspace and toolchain`. Before committing, `git status` must not list `app/.git`, `app/.claude`, `app/AGENTS.md`, `app/LICENSE`, `app/App.tsx`, `app/index.ts`, `app/.gitignore` or any `minimumReleaseAgeExclude` (Review Focus 4). Afterwards, check `git show HEAD --stat`.

---

### Task 2: Theme tokens and `useTheme`

**Files:**
- Create: `app/src/theme/tokens.ts`, `app/src/theme/useTheme.ts`, `app/__tests__/theme.test.tsx`
- Modify: `app/package.json` (drop `--passWithNoTests`)

**Interfaces:**
- Produces:
  - `tokens.ts`: `type ThemeName = 'dark' | 'light'`; `type ThemeSetting = 'system' | ThemeName`; `interface Tokens { bg: string; surface: string; surface2: string; border: string; text: string; muted: string; tabBar: string; skeleton: string }`; `const TOKENS: Readonly<Record<ThemeName, Tokens>>` (frozen); `export { BAND_COLORS } from '@airtruth/aqi'`.
  - `useTheme.ts`: `resolveTheme(system: ColorSchemeName | null | undefined, setting: ThemeSetting = 'system'): ThemeName`; `useTheme(): { name: ThemeName; colors: Tokens }` (`colors`, not `t`, which `useTranslation()` owns; renamed after the PR #61 review).

- [ ] **Step 1: Stub** `TOKENS` with both themes set to the dark values, `resolveTheme` returning `'dark'`, and `useTheme` returning `{ name: 'dark', colors: TOKENS.dark }`.

- [ ] **Step 2: Write the failing tests:**
  - `'tokens are exactly the mockup values'`: `TOKENS.dark` and `TOKENS.light` each deep-equal the Global Constraints values.
  - `'BAND_COLORS is the @airtruth/aqi table'`: `BAND_COLORS` is `toBe` the object imported from `@airtruth/aqi` (same reference).
  - `test.each` over `[system, setting, expected]`: `['light', 'system', 'light']`, `['dark', 'system', 'dark']`, `[null, 'system', 'dark']`, `[undefined, 'system', 'dark']`, `['light', 'dark', 'dark']`, `['dark', 'light', 'light']`. The test is named `'resolveTheme(%s, %s) is %s'` (Review Focus 1).
  - `'useTheme returns light tokens when the system scheme is light'`: `jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light')`, then `await renderHook(() => useTheme())` gives `{ name: 'light', colors: TOKENS.light }`.
  - `'useTheme renders dark when the OS reports no scheme'`: mock `null`, expect `name` `'dark'`.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/app exec jest __tests__/theme.test.tsx`. Expected: the light-token and resolve cases fail on assertions. The `BAND_COLORS` reference test passes, since the stub already re-exports it.

- [ ] **Step 4: Implement** the tokens and the D9 rule.

- [ ] **Step 5: Verify.** `pnpm --filter @airtruth/app test`, then `pnpm check`. Both green.

- [ ] **Step 6: Commit** `feat(app): theme tokens and useTheme`.

---

### Task 3: i18n, `Screen`, themed tabs, and docs sync

**Files:**
- Create: `app/src/i18n/index.ts`, `app/src/i18n/en.json`, `app/src/components/Screen.tsx`, `app/__tests__/i18n.test.ts`, `app/__tests__/screen.test.tsx`, `app/__tests__/tabs.test.tsx`
- Modify: `app/app/_layout.tsx`, `app/app/(tabs)/_layout.tsx` and the five tab screens, `app/README.md`, `README.md` (app section), `CLAUDE.md` (Layout: `app/` is no longer a placeholder; drop the matching Gotcha), `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` (Task 10: D1, D3, D6; the file structure loses `babel.config.js`, `metro.config.js` and `eas.json`, and Task 16 gains `eas.json`; Global Constraints wrapper list), `docs/tech/2026-10-22-airtruth-1.0-technology.md` (if it names `metro.config.js` or `babel.config.js`)

**Interfaces:**
- Consumes: `useTheme`, `TOKENS` (Task 2).
- Produces:
  - `src/i18n/index.ts`: the default export is the initialised `i18n` instance (D11).
  - `en.json`, the keys used so far: `tabs.{now,places,map,trend,about}` = `Now`, `Places`, `Map`, `Trend`, `About` (also the `Screen` titles until one diverges); `screens.placeholder` = `"Coming soon."`. Later tasks add keys; there is no other string source.
  - `Screen({ title?: string; subtitle?: string; children?: ReactNode }): JSX.Element`. It is a `SafeAreaView` (`react-native-safe-area-context`, `edges={['top']}`) with `backgroundColor: colors.bg`, `flex: 1` and `paddingHorizontal: 16` (the mockup's 12 px side padding at its 262 px phone width; added after the phone check showed text flush with the edge). The title is `Text` with `accessibilityRole="header"`, colour `colors.text`, font size 22 and weight 700. The subtitle is `Text` in `colors.muted`, size 14. Neither has a fixed height (Review Focus 5).
  - Tabs layout per D10. Each tab screen renders `<Screen title={t('tabs.<tab>')} subtitle={t('screens.placeholder')} />`. The root layout's `StatusBar` takes its style from `useTheme()` (D6).

- [ ] **Step 1: Stub** `en.json` with the keys mapped to `""`, `Screen` rendering an empty `View`, and the tabs layout using `t('tabs.now')` and so on. With empty strings, the labels render empty.

- [ ] **Step 2: Write the failing tests:**
  - `i18n.test.ts`, `'every en.json value is a non-empty string'`: walk the JSON recursively; every leaf satisfies `typeof v === 'string' && v.trim() !== ''` (Review Focus 2).
  - `i18n.test.ts`, `'i18n is ready synchronously in English'`: right after `import i18n from '../src/i18n'`, `i18n.isInitialized` is `true` and `i18n.t('tabs.now')` is `'Now'`.
  - `tabs.test.tsx`, `'tab layout renders five tabs in order'`: `await renderRouter('./app', { initialUrl: '/' })`; then `screen.getAllByRole('button', { name: /, tab, \d of 5$/ })` mapped to `accessibilityLabel` equals `['Now, tab, 1 of 5', 'Places, tab, 2 of 5', 'Map, tab, 3 of 5', 'Trend, tab, 4 of 5', 'About, tab, 5 of 5']`.
  - `tabs.test.tsx`, `'the Now tab shows its title as a header'`: `screen.getByRole('header', { name: 'Now' })`, and `screen.getByText('Coming soon.')`, so a mistyped `screens.placeholder` key fails too (Review Focus 2).
  - `screen.test.tsx`, `'Screen shows title and subtitle on the theme background'`: with `useColorScheme` mocked to `'light'`, `const { root } = await render(<Screen title="T" subtitle="S" />)`. `screen.getByRole('header', { name: 'T' })` has style `color` `TOKENS.light.text`, `screen.getByText('S')` has `TOKENS.light.muted`, and `root` (the `SafeAreaView` host) has `backgroundColor` `TOKENS.light.bg`. Use `toHaveStyle`. RNTL 14 registers its matchers on any import from `@testing-library/react-native`, so no setup is needed.
  - `screen.test.tsx`, `'Screen text scales with the OS font size'`: for both text elements, `el.props.allowFontScaling !== false` and `StyleSheet.flatten(el.props.style).height === undefined` (Review Focus 5). `toHaveStyle` cannot assert that a property is absent.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/app test`. Expected: the label, header and `Screen` tests fail on assertions (empty labels, no header found). The Task 2 tests still pass.

- [ ] **Step 4: Implement** `en.json`, `i18n/index.ts`, `Screen`, the themed tabs layout and the five screens. The root layout's first import is `'../src/i18n'`.

- [ ] **Step 5: Verify.** Run `pnpm format`, then `pnpm check` is green. Re-run both `expo export` commands from Task 1 Step 4; both bundle. Then start Metro in the background with `$env:EXPO_OFFLINE='1'; pnpm --filter @airtruth/app start`, because it is interactive. Expected: Metro starts and prints a QR code. Then stop the process. Online, `expo start` warns that the companions are behind; that is expected under D4, so don't act on it. Deleting `app/.expo` afterwards is only tidying, since `.expo/` and `expo-env.d.ts` are gitignored (D8).

- [ ] **Step 6: Docs.**
  - `app/README.md`: what the app is, the commands (`pnpm --filter @airtruth/app start`, `test` and `typecheck`), Expo Go for a first look, and the platform-wrapper rule.
  - The root `README.md` app line links to it.
  - Then make the remaining edits in the Modify list. `git grep -nE "airtruth-app|metro\.config\.js|babel\.config\.js" -- docs scripts CLAUDE.md README.md CONTRIBUTING.md` should list only dated task plans and `scripts/lint-smoke.mjs`. That script's synthetic `app/babel.config.js` and `app/metro.config.js` cases stay: they prove the CommonJS lint block, and Expo may need either file later.

- [ ] **Step 7: Commit** `feat(app): i18n, Screen and themed tab navigation; sync plan and docs`. Push with `git push -u origin feat/app-scaffold`, and open the PR titled `feat(app): Expo scaffold, theme tokens, i18n, tab navigation` with `Closes #10`. The body lists D1–D13 and P1–P10. It notes that D3 drops issue #10's `metro.config.js` deliverable and D1 renames `airtruth-app` to `@airtruth/app`, so #10's checklist is read against those. Its manual-check item, "Owner: `pnpm --filter @airtruth/app start` (an 'update these packages' warning is expected under D4; do not run `expo install --fix`), scan the QR code with Expo Go (SDK 58) on an Android phone, and see the five tabs in both themes", stays unticked for the owner (D12). Write the body to a file for `gh pr create --body-file`. Tick the `.gitignore` item on issue #31, and comment there that D4 replaces its "add `minimumReleaseAgeExclude` if seen" line: lower the too-new package's floor instead.
