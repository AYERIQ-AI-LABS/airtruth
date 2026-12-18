# app

`@airtruth/app`: the AirTruth Expo Router app (Expo SDK 58). It fetches the
OAQ feeds directly and computes AQI on the device with `@airtruth/aqi`.
Android ships in 1.0; every line of app code must also build for iOS.

## Commands

Run these from the repository root:

```bash
pnpm --filter @airtruth/app start      # Metro for the development build, prints a QR code
pnpm --filter @airtruth/app test       # Jest (jest-expo) + React Native Testing Library
pnpm --filter @airtruth/app typecheck  # tsc --noEmit
```

The app does not run in Expo Go: it uses MMKV, a native module that Expo Go
cannot load. It runs in an EAS development build instead (project
`ayeriq-ai-labs/airtruth`, profiles in `eas.json`). Install the latest
`development` APK from the project's builds page on expo.dev (or with
`adb install`), then run `start` and open the app; `expo-dev-client` makes
`expo start` serve the development build. JavaScript changes reload through
Metro. Only a change to native code (adding or upgrading a native package, or
a config plugin) needs a new build, from `app/`:

```bash
pnpm dlx eas-cli@25 build --profile development --platform android           # dev APK
pnpm dlx eas-cli@25 build --profile development-simulator --platform ios     # iOS compile check
```

`APP_VARIANT` picks the worker and the remote config key (`app.config.ts`).
Each EAS profile sets it: `preview` builds talk to staging and `production`
builds to production. Unset (Metro, Jest, `expo prebuild`) is `local`: no
worker URL and the production key. An unknown value fails the build, and so
does an unset one on an EAS builder. A development build reads its config
from Metro, so start Metro with `APP_VARIANT=development pnpm start`
(PowerShell: `$env:APP_VARIANT='development'; pnpm start`) to reach staging. The `preview` profile builds an installable APK against staging, for
testing a worker or config change on a phone before it reaches production:

```bash
pnpm dlx eas-cli@25 build --profile preview --platform android               # staging APK
```

EAS holds the build number (Android `versionCode`) and raises it on every
`production` build, because Play refuses a number it has already seen. Do not
set `versionCode` in `app.config.ts`: EAS ignores it. The version people see
(`1.0.0`) still comes from `app.config.ts`. `pnpm dlx eas-cli@25 build:version:get`
prints the current number.

The `production` profile builds the Play app bundle. `release.yml` queues it on
every `v*` tag once the `EXPO_TOKEN` repository secret is set; the first one
must be run by hand, so EAS creates the upload key.

The `production` submit profile uploads a finished build to Play's internal
testing track as a draft, to be rolled out in Play Console:

```bash
pnpm dlx eas-cli@25 submit --profile production --platform android           # pick the build
```

EAS holds the Google service-account key it submits with (expo.dev, under the
project's Android credentials). Never commit that key. The service account
should have no production release permission: production is promoted by hand in
Play Console.

Builds need an Expo login (`pnpm dlx eas-cli@25 login`) with access to the
`ayeriq-ai-labs` account; the free tier allows 15 Android and 15 iOS builds a
month.

Push alerts need Firebase Cloud Messaging on Android (Firebase project
`airtruth-97a08`, Analytics off). EAS hands `google-services.json` to every
build as the secret file variable `GOOGLE_SERVICES_JSON` (development, preview
and production environments; each `eas.json` profile names its `environment`),
and `app.config.ts` reads its path. The file is not in the repository. The FCM
V1 service-account key Expo sends with is uploaded under the project's Android
credentials on expo.dev. A build without the file runs, but gets no push token,
and Settings says alerts are not available on this build (Task 19).

When you add or upgrade an Expo package, run `expo install` with
`EXPO_OFFLINE=1` (PowerShell: `$env:EXPO_OFFLINE='1'; pnpm exec expo install …`).
It then picks the versions that match the installed `expo`, and pnpm's
one-day release-age rule does not reject them. Online, `expo start` and
`expo-doctor` may report packages one patch behind; do not answer that with
`expo install --fix`.

The Maestro smoke flow (`.maestro/smoke.yaml` at the repository root) runs a
first launch through to the About tab on a preview APK, with live data from
staging. CI runs it in `smoke.yml`. Locally it needs Java 17, the
[Maestro CLI](https://github.com/mobile-dev-inc/maestro/releases) and an Android
emulator, not a phone that blocks `pm clear` (such as OnePlus), because the flow
clears the app first:

```bash
adb install -r airtruth-preview.apk
maestro test .maestro/smoke.yaml
```

## Rules

- Routes live in `app/` (Expo Router). Everything else lives in `src/`.
- Every `expo-*` module except `expo-router` is imported only through a
  wrapper in `src/platform/` (for example `src/platform/statusBar.ts`).
  ESLint enforces this.
- Every user-visible string comes from `src/i18n/en.json`.
- Colours come from `src/theme/` (`useTheme()`); AQI band colours are
  re-exported from `@airtruth/aqi`, never copied.

More rules are in `.claude/rules/app.md`.
