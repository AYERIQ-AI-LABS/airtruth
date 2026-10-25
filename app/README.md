# app

`@airtruth/app`: the AirTruth Expo Router app (Expo SDK 58). It fetches the
OAQ feeds directly and computes AQI on the device with `@airtruth/aqi`.
Android ships in 1.0; every line of app code must also build for iOS.

## Commands

Run these from the repository root:

```bash
pnpm --filter @airtruth/app start      # Metro dev server, prints a QR code
pnpm --filter @airtruth/app test       # Jest (jest-expo) + React Native Testing Library
pnpm --filter @airtruth/app typecheck  # tsc --noEmit
```

For a first look, install Expo Go (SDK 58) on an Android phone and scan the
QR code that `start` prints. Later tasks add native modules (MapLibre, MMKV)
that Expo Go cannot load; from then on the app runs in an EAS development
build.

When you add or upgrade an Expo package, run `expo install` with
`EXPO_OFFLINE=1` (PowerShell: `$env:EXPO_OFFLINE='1'; pnpm exec expo install …`).
It then picks the versions that match the installed `expo`, and pnpm's
one-day release-age rule does not reject them. Online, `expo start` and
`expo-doctor` may report packages one patch behind; do not answer that with
`expo install --fix`.

## Rules

- Routes live in `app/` (Expo Router). Everything else lives in `src/`.
- Every `expo-*` module except `expo-router` is imported only through a
  wrapper in `src/platform/` (for example `src/platform/statusBar.ts`).
  ESLint enforces this.
- Every user-visible string comes from `src/i18n/en.json`.
- Colours come from `src/theme/` (`useTheme()`); AQI band colours are
  re-exported from `@airtruth/aqi`, never copied.

More rules are in `.claude/rules/app.md`.
