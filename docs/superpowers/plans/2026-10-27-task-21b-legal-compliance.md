# Task 21b: Legal and compliance pages — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close S9, S10 and S11. That means a DPDP-aligned privacy policy checked against what alerts actually send, Terms of Use, the children's position, and an Open-source licences screen. The screen carries every npm package's licence text and the main native Android libraries. Issue #27.

**Architecture:** A pure collector (`app/scripts/licenses.ts`) walks the app's production dependency tree through an injected file-system interface. A small jiti-run CLI writes `app/src/data/licenses.json` from it. CI reruns the CLI with `--check` and fails if the committed file is stale. A hand-kept `native-licenses.json` covers the Gradle libraries, and a test pins it to the wrapper versions in the generated file. `/licenses` is a searchable list over both files. The policy, the terms and the Play answers are markdown under `docs/` and are published by Task 21's `site.yml`.

**Tech Stack:** Expo SDK 58, Expo Router, Jest (`jest-expo`) and RNTL 14, jiti (already used by `@airtruth/aqi`), Jekyll on Cloudflare Pages (Task 21). There is no new native module. `android.allowBackup` is a native config change, so the next development build picks it up.

**Spec:** master plan `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 21b (its Interfaces block is the contract, as amended below) and its "Carried from Task 21's final review" list; `docs/tech/2026-10-22-airtruth-production-readiness.md` S9, S10, S11; the design spec `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.6 (About), §7.8 (Settings), §14 (Privacy), §15; the Task 21 plan `2026-10-27-task-21-about-privacy.md` (D1–D4, P4, P5). Issue #27.

## Probe findings that shaped this plan

Baseline: `main` at `8f5685d`, re-reviewed against `aeb7bd9` on 29 October (PR #92: docs only, see P9). Branch `feat/legal-compliance`, worktree `.claude/worktrees/task21b`.

1. **P1: `pnpm licenses list --prod --json` can't be trusted here.** For 10 of its 520 entries (`expo`, `react-native-svg`, `@expo/metro` and others) it reports `Unknown` with a store path that doesn't exist on disk. It also returns absolute local paths and Windows-only packages (`lightningcss-win32-x64-msvc`, `@noxcturnal/noxcturnal-win32-x64-msvc`), so a file generated on Windows would never match one generated on CI's Linux.
2. **P2: Licence texts.** 520 package versions carry 229 distinct LICENSE texts, about 0.36 MB once deduplicated. About 60 packages (metro, expo-router, react-native-mmkv and others) ship no LICENSE file in the package.
3. **P3: The licences found** are MIT, ISC, BSD-2/3, Apache-2.0, 0BSD, BlueOak-1.0.0, Unlicense, CC0-1.0, CC-BY-4.0 (caniuse-lite), Python-2.0 (argparse), MPL-2.0 (lightningcss), and the dual licences `(BSD-3-Clause OR GPL-2.0)` (node-forge) and `(MIT OR Apache-2.0)`. Most of the tree is build tooling (babel, metro, the Expo CLI) that `expo`'s production dependencies pull in. Listing more than ships is safe.
4. **P4: The native libraries from Gradle.** `@maplibre/maplibre-react-native` 11.5.0 brings MapLibre Native Android 13.6.1 (`android-sdk-opengl`), plugins 3.0.2, turf 6.0.1 and OkHttp 4.12.0 (its `android/gradle.properties`). `expo-notifications` 58.1.6 brings `firebase-messaging` 25.0.1, AndroidX core and lifecycle, kotlinx-coroutines and ShortcutBadger 1.1.22 (its `android/build.gradle`). `react-native` 0.88.0's `gradle/libs.versions.toml` brings Fresco 3.7.0, SoLoader 0.12.1 and fbjni 0.7.0, plus Yoga and Hermes inside `react-android`. It also asks for OkHttp 4.9.2, but Gradle resolves the higher 4.12.0, so the OkHttp entry names 4.12.0. `react-native-mmkv` brings MMKV's core as `io.github.zhongwuzw:mmkv:2.4.1` on Android (its `android/build.gradle`) and `MMKVCore` 2.4.0 on iOS (its podspec).
5. **P5: Task 19 is not built.** `unregisterAlerts` (`app/src/alerts/register.ts`) only turns alerts off, and nothing calls the worker yet. The fields the policy lists are Task 8's `RegistrationSchema`, which the worker enforces, `consentAt` included. So that schema is the thing to check the policy against, and Task 19 can't send anything else.
6. **P6: Workers Logs** keeps logs for 3 days on Workers Free (Task 9b, D1) and longer on the paid plan, which spec §11 names as the fallback.
7. **P7: The app has no `@types/node`.** Adding it would put Node's timer types into the React Native code. So the file-system code lives in an `.mjs` CLI, and the collector it calls is pure TypeScript.
8. **P8: "Open source" appears** in About (`about.subtitle`, `about.subtitleNoVersion`, `about.madeBody`), in `about.test.tsx` and in `docs/site/_config.yml` `description`. README, SECURITY and the spec say it too, but they are read inside the repository, where the claim is true the day it goes public.
9. **P9: Since the plan was written (PR #92, 29 October), the site is live, and mail is on Zoho.** `https://airtruth.ayeriq.com` serves `/`, `/privacy-policy` and `/licence`, and a push to `main` now deploys. `airtruth@` and `privacy@` are aliases on the Zoho Mail mailbox `hello@ayeriq.com`, not Workspace groups. So an email to either address, including an access request that quotes the alert id, is held by Zoho Mail, and the policy's Third parties section must say so. The policy doesn't yet.
10. **P10: The policy's alert field list misses one field.** Against `RegistrationSchema` (`packages/aqi/src/registration.ts`, `main`): `pushToken`, `tz`, `digestTime`, `digestEnabled`, `thresholdBand`, `consentAt`, and per place `key`, `name`, `alerts`, plus `provider` and `stationId` or rounded `lat` and `lon`. The install id travels in the URL. Every field is listed except the place `key`, a random id the app makes for each place.

## Decisions

Rows marked **(owner)** were the owner's calls on 27 October. Every other row takes its recommended option.

| #   | Question | Decision |
| --- | -------- | -------- |
| D1  | What each npm entry carries **(owner)** | Name, version, licence, repository, and the package's own LICENSE text, deduplicated (P2). A package with no LICENSE file shows its licence id and repository only. |
| D2  | Native libraries **(owner)** | A hand-kept `app/src/data/native-licenses.json` for the libraries in P4, plus Hermes, Yoga, Fresco, SoLoader, fbjni (all via `react-native`) and MMKV's core (via `react-native-mmkv`). Each entry records the npm wrapper it came through, with that wrapper's version, and a test fails when the wrapper's version in `licenses.json` moves (Task 2). |
| D3  | The access right **(owner)** | Settings → Data & privacy gains a "Your alert id" row while alerts are on (the digest or any place). It shows the install id, and a tap copies it. The policy asks you to quote it when you email `privacy@ayeriq.com`. |
| D4  | "Open source" while the repo's public status is undecided **(owner)** | About, the site and the Play listing say "MIT licensed": `AirTruth {version} · MIT licensed`, and "Free. No ads, no tracking. MIT licensed." README, SECURITY and the spec are unchanged (P8). Going public is then a one-line i18n change, which the master plan records under Task 22. |
| D5  | The generator | Our own walker, not `pnpm licenses` (P1) and not `license-checker-rseidelsohn`, which breaks the same way on pnpm's layout. It starts from `app/package.json` `dependencies` and follows `dependencies`, `optionalDependencies` and `peerDependencies` that resolve, resolving each name the way Node does: up the parent's real path to `node_modules/<name>`. It skips `@airtruth/*`, every package whose `package.json` sets `os` or `cpu`, and packages it has already seen (cycles). Its output has no paths, LF line endings only, entries sorted by name and then version, and texts keyed by FNV-1a 32-bit hex. The same tree gives the same file on Windows and Linux. |
| D6  | Where it runs | `pnpm --filter @airtruth/app run licenses:write` writes the file (as built: `licenses` is a pnpm built-in, so the script could not take that name), and `licenses:check` exits 1 with "licenses.json is stale: run pnpm --filter @airtruth/app run licenses:write" when it differs. The root `check` script and `ci.yml` run `check:licenses`. The master plan's `prebuild` hook is dropped. The file is committed and CI keeps it current, and EAS never runs an npm `prebuild` script. |
| D7  | Licence allowlist | The collector reports every licence outside `ALLOWED_LICENCES` (P3's list), and the check fails on it. A copyleft licence or `UNKNOWN` can't enter quietly. A dual licence passes when one side is allowed. |
| D8  | `allowBackup` | Set `android.allowBackup: false` in `app.config.ts` now. The policy's "Uninstalling the app removes everything" then holds from this build, not from Task 22. |
| D9  | The example place label | "Home" or "Office", not "Riya's school", because the Children section sits next to it (carried item). The mockups are left as they are. |
| D10 | Server log retention | The policy says Cloudflare keeps the server's request logs "for up to 7 days" (P6). That covers both plans, so a move to the paid plan doesn't make the policy false. Task 22 Step 0 checks one Workers Logs entry and the retention shown in the dashboard. |
| D11 | Erasure before Task 19 | The policy's erasure sentence holds today, because nothing reaches the server (P5). The master plan's Task 19 gets two binding lines: `unregisterAlerts` calls `DELETE /v1/alerts/:installId`, and the policy's field list is rechecked against what Task 19 sends. If turning every alert off leaves the registration on the server, the "Your alert id" row shows while a registration exists, not only while alerts are on. |
| D12 | Terms | `docs/site/terms.md` covers these points: what AirTruth is; the data is OAQ's under CC BY-NC-SA 4.0, so non-commercial use only, with attribution; readings can be late, missing or wrong, and there is no warranty; the medical disclaimer (general guidance from CPCB and MoHFW 2024, not medical advice; see a doctor, call 112 in an emergency); the app is MIT licensed (link to `/licence`); governing law India; contact. There is no venue clause, because the owner names none, and that is noted on #27. |
| D13 | Play answers | `docs/store/play-listing.md` is created with two sections that Task 22 extends. **Target audience and content**: 18 and over, not designed for children. **Data safety**: Location → *Precise location* (rounded to about 110 m, finer than Play's 3 km² line for "approximate"), collected only with alerts on, optional, for app functionality; Device or other IDs (install id, push token); App activity → Other user-generated content (place labels); nothing shared, since the push providers act on our behalf; encrypted in transit; deletion in-app and by email. The master plan's "approximate location" is corrected. |
| D14 | Where the links go | `TERMS_URL = ${SITE_URL}/terms` in `links.ts`. About's "Made by" card gains "Terms", which opens the site, and "Open-source licences", which pushes `/licenses` in the app. The site's index and footer link Terms. |

## Review Focus

1. **The generated file differs between a Windows checkout and CI's Linux** (platform binaries, CRLF, path separators, absolute paths). CI would then fail every PR, or local paths would ship in the app. *Task 1 tests: an `os`-tagged package is skipped, CRLF texts come out LF, the output holds no `/` or `\` path, and a Windows-style `realpath` resolves.*
2. **A copyleft or unlicensed package enters the tree** through a dependency bump. *Task 1 test: a GPL-only or missing licence is reported, and the CLI's check fails on any report.*
3. **A dependency cycle or a diamond** (two parents, one child; one name at two versions). *Task 1 tests: the walk ends, and each name and version appears once.*
4. **Search on the licences screen with no match, odd case or spaces.** The user sees "No package matches" and not a blank list. *Task 3 test.*
5. **A wrapper bump moves a native library silently.** For example, MapLibre RN 11.6 brings a new MapLibre Native, and the curated list now names the wrong version. *Task 2 test against `licenses.json`.*

---

### Task 1: Licence collector, generated list and the CI check

**Files:**
- Create: `app/scripts/licenses.ts` (pure, no Node imports), `app/scripts/generate-licenses.mjs` (CLI, about 30 lines: the `node:fs` adapter, write or `--check`, exit codes), `app/src/data/licenses.json` (generated)
- Modify: `.prettierignore`, `app/package.json` (devDependency `jiti` at the version `@airtruth/aqi` uses; scripts `licenses:write: "jiti scripts/generate-licenses.mjs"`, `licenses:check: "jiti scripts/generate-licenses.mjs --check"`), root `package.json` (`check:licenses: "pnpm --filter @airtruth/app run licenses:check"`, run in `check` after `check:advice`), `.github/workflows/ci.yml` (step "Licence list is current" after the advice check), `eslint.config.js` (`app/scripts/*.mjs` joins the Node-globals block that `worker/scripts/*.mjs` uses)
- Test: `app/__tests__/licensesCollect.test.ts` (`@jest-environment node`)

**Interfaces:**
- Produces, in `app/scripts/licenses.ts`:
  - `type LicenceEntry = { name: string; version: string; license: string; repository: string | null; text: string | null }` (`text` is a key into `texts`)
  - `type LicenceFile = { texts: Record<string, string>; packages: LicenceEntry[] }`
  - `type LicenceFs = { readFile(path: string): string | null; readdir(dir: string): string[]; realpath(path: string): string | null }` (paths use `/`, and the adapter converts; as built, the parent folder is computed in the collector, so the interface has no `parent`)
  - `ALLOWED_LICENCES: readonly string[]`
  - `collectLicences(appDir: string, fs: LicenceFs): { file: LicenceFile; disallowed: LicenceEntry[] }`
  - `serialise(file: LicenceFile): string` (two-space JSON plus a final newline). `app/src/data/licenses.json` goes in `.prettierignore`, so `pnpm format` can never make the committed file differ from the generator's output.

- [ ] **Step 1: Write the failing tests** over an in-memory `LicenceFs` built from a `{ [path]: content }` map with a pnpm-like layout (`/repo/app/node_modules/a` → realpath `/repo/node_modules/.pnpm/a@1.0.0/node_modules/a`):
  - `walks production dependencies only`: `devDependencies` of the app and of packages are not listed.
  - `resolves the way Node does`: a child found in the parent's `.pnpm/.../node_modules` sibling folder is listed at its own version.
  - `diamond and two versions`: `a` → `c@1`, `b` → `c@2` gives entries `c@1.0.0` and `c@2.0.0`, each once, sorted by name and then version.
  - `ends on a cycle`: `a` → `b` → `a` terminates with two entries.
  - `skips platform binaries`: a package with `"os": ["win32"]` is absent.
  - `skips the workspace`: `@airtruth/aqi` is absent.
  - `licence fields`: `license: "MIT"` → `MIT`; `licenses: [{type:'MIT'},{type:'Apache-2.0'}]` → `MIT OR Apache-2.0`; `license: {type:'ISC'}` → `ISC`; missing → `UNKNOWN`.
  - `repository urls`: `git+https://github.com/x/y.git` → `https://github.com/x/y`; `github:x/y` and `x/y` → `https://github.com/x/y`; `{url:'git://github.com/x/y'}` → `https://github.com/x/y`; none → the `homepage`, or `null`.
  - `texts`: `LICENSE`, `LICENCE.md`, `license.txt` and `COPYING` are found, case-insensitively; two packages with the same text share one key; `\r\n` becomes `\n`, with the text trimmed; no file → `text: null`.
  - `no paths leak`: `serialise(file)` contains neither `/repo` nor `node_modules`.
  - `windows realpath`: the adapter's backslash-to-slash function, exported as `toPosix(p)`, turns `D:\\a\\b` into `D:/a/b`. Put `toPosix` in `licenses.ts`, so the test reaches it.
  - `allowlist`: `GPL-3.0` and `UNKNOWN` are in `disallowed`; `(BSD-3-Clause OR GPL-2.0)` and `MIT OR Apache-2.0` are not.
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/licensesCollect.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement** `licenses.ts` (D5, D7), then the CLI. The CLI builds `LicenceFs` from `node:fs` (`realpathSync.native`, catching errors to `null`) and calls `collectLicences(appDir)`. With `--check` it compares `serialise` with the committed file. It exits 1 on a difference or on any `disallowed` entry, printing each disallowed entry as `name@version: license`.
- [ ] **Step 4: Generate and verify.** Run `pnpm --filter @airtruth/app run licenses:write`. Expected: `licenses.json` has 400 or more packages, includes `react-native` and `expo` with `MIT`, contains no `win32`, and is under 0.6 MB. Then run `licenses:check` (exit 0), the test (PASS), `pnpm lint:smoke` (for the ESLint edit) and `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(app): generated open-source licence list with a CI staleness check`.

### Task 2: Native libraries

**Files:**
- Create: `app/src/data/native-licenses.json` (`LicenceFile`, with `via` on each entry), `app/src/licenses/data.ts`
- Test: `app/__tests__/nativeLicenses.test.ts`

**Interfaces:**
- Consumes: `LicenceEntry`, `LicenceFile` (Task 1). Import them with `import type` from `../../scripts/licenses`.
- Produces, in `app/src/licenses/data.ts`: `type NativeEntry = LicenceEntry & { via: { package: string; version: string } }`, and `LICENCE_SECTIONS: { key: 'native' | 'npm'; entries: LicenceEntry[] }[]` (native first), and `licenceText(entry: LicenceEntry): string | null`, which looks the key up in the right file's `texts`.

- [ ] **Step 1: Write the failing tests.**
  - `every native entry names a wrapper at its installed version`: for each entry, `licenses.json` has a package named `via.package` with version `via.version`.
  - `covers the libraries that need notices`: names include `MapLibre Native for Android`, `OkHttp`, `Firebase Cloud Messaging`, `AndroidX` and `MMKV`.
  - `every text key resolves`, in both files: `licenceText` is non-null for each entry with a `text`.
  - `the real list is whole`: `LICENCE_SECTIONS` has `native` first, and its `npm` section has 400 or more entries.
- [ ] **Step 2: Run** the test. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Write the JSON.** Take the versions from P4. Read Hermes, Fresco and SoLoader from `react-native`'s `ReactAndroid/gradle.properties` or its version catalogue, and the MMKV core version from `react-native-mmkv`'s podspec or gradle file. Copy the texts from each project's LICENSE at that tag. Apache-2.0 is stored once.
- [ ] **Step 4: Run** the test. Expected: PASS. Then bump a `via.version` by hand and check that the first test fails. Revert.
- [ ] **Step 5: Commit** `feat(app): native library licences`.

### Task 3: Open-source licences screen

**Files:**
- Create: `app/app/licenses.tsx`
- Modify: `app/app/_layout.tsx` (a bare `<Stack.Screen name="licenses" />` next to `explainer`), `app/src/i18n/en.json` (`licenses.*`)
- Test: `app/__tests__/licenses.test.tsx`

**Interfaces:**
- Consumes: `LICENCE_SECTIONS`, `licenceText` (Task 2), `openLink` (Task 21's `LinkChip`).
- Produces: route `/licenses`.

- [ ] **Step 1: Write the failing tests.** Mock `../src/licenses/data` with a fixture of 2 native and 60 npm entries (`pkg-00` … `pkg-59`, two sharing one text).
  - `counts every entry`: the text "62 libraries" is shown.
  - `sections`: the headers "Android libraries" and "JavaScript packages" are shown, in that order.
  - `search filters by name`: typing ` PKG-55 ` (padded, upper case) leaves `pkg-55` and hides `pkg-00`.
  - `no match`: typing `zzz` shows "No package matches "zzz"."
  - `opens the text`: pressing `pkg-01 1.0.0` shows its licence text, and pressing it again hides it. The row is a button with `accessibilityState.expanded`.
  - `no text`: an entry with `text: null` expands to "No licence file is included in this package. Licence: MIT." and its "Source ›" chip.
  - `source link`: "Source ›" calls `Linking.openURL` with the repository.
- [ ] **Step 2: Run** the test. Expected: FAIL on the missing route.
- [ ] **Step 3: Implement.** The screen sets its own header the way `explainer.tsx` does: `<Stack.Screen options={{ headerShown: true, title: t('licenses.title') }} />`, an ordinary push, not a modal. Then a `SectionList` under a search `TextInput` (`accessibilityLabel` "Search packages"), filtering on `name.toLowerCase().includes(query.trim().toLowerCase())`. Rows show `name version` and the licence id. The expanded text is selectable. Use the theme's colours and `Card`'s border tokens.
- [ ] **Step 4: Run** the test, `i18n.test.ts` and `tabs.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): open-source licences screen`.

### Task 4: About links and the "MIT licensed" wording

**Files:**
- Modify: `app/src/links.ts` (`TERMS_URL`), `app/app/(tabs)/about.tsx`, `app/src/i18n/en.json` (`about.subtitle` and `about.subtitleNoVersion` say `MIT licensed`, `about.madeBody` becomes "Free. No ads, no tracking. MIT licensed.", plus `about.terms` "Terms" and `about.licences` "Open-source licences"), `docs/site/_config.yml` `description` ("Free air quality for India. No ads, no tracking.")
- Test: `app/__tests__/about.test.tsx`, `app/__tests__/links.test.ts`

- [ ] **Step 1: Change the tests first.** The version tests expect `AirTruth 1.0.0 · MIT licensed` and `AirTruth · MIT licensed`; this is a wording change the owner decided (D4), not a weakened test. Add a `links` assertion that "Terms" opens `TERMS_URL`, and a `navigation` assertion that "Open-source licences" pushes `/licenses`. In `links.test.ts`, `TERMS_URL` is `https://airtruth.ayeriq.com/terms`.
- [ ] **Step 2: Run** both tests. Expected: FAIL on the subtitle text and the missing chips.
- [ ] **Step 3: Implement.** The two chips go after "Privacy" in the "Made by" card. "Terms" uses `open('made', TERMS_URL)`.
- [ ] **Step 4: Run** both tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): terms and licences links on About, MIT licensed wording`.

### Task 5: "Your alert id" in Settings, and no backup

**Files:**
- Modify: `app/app/settings/index.tsx`, `app/src/i18n/en.json` (`settings.alertId.label` "Your alert id", `.note` "Quote it if you email us about your data. Tap to copy.", `.copied` "Copied."), `app/app.config.ts` (`android.allowBackup: false`, with a comment citing D8)
- Test: `app/__tests__/settings.test.tsx`, `app/__tests__/appConfig.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - `the alert id is hidden while alerts are off`: with the digest off and no place alerts, "Your alert id" is absent.
  - `shown while any alert is on`: with the digest on, and separately with one place alert on, the row shows `useSettings.getState().installId` as its value.
  - `tap copies it`: pressing the row calls the mocked `copyText` (`../src/platform/share`) with the id, and the note becomes "Copied.".
  - `appConfig`: `appConfig.android.allowBackup` is `false`.
- [ ] **Step 2: Run** both tests. Expected: FAIL.
- [ ] **Step 3: Implement.** The row is the last one in Data & privacy, before "Delete my alert registration". Then the config line.
- [ ] **Step 4: Run** both tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): show the alert id for access requests; turn off Android backup`.

### Task 6: Policy, terms and Play answers

**Files:**
- Create: `docs/site/terms.md`, `docs/store/play-listing.md`
- Modify: `docs/site/privacy-policy.md`, `docs/site/index.md` and `docs/site/_layouts/default.html` (Terms link)

- [ ] **Step 1: Revise `privacy-policy.md`.** Keep its sections and order, and change only these:
  - Check the list under "Only if you turn on alerts" against `RegistrationSchema` in `packages/aqi/src/registration.ts`, field by field. It must name each field, `consentAt` included, and nothing the schema lacks. Add the missing place `key` as "a random id the app gives the place" (P10). Record the check in the implementation notes.
  - Under Third parties, add **Email**: messages to `airtruth@ayeriq.com` or `privacy@ayeriq.com` are received and stored by [Zoho Mail](https://www.zoho.com/privacy.html) (P9).
  - The place-name example becomes "Home" or "Office" (D9).
  - "a few days" becomes "for up to 7 days" (D10).
  - Under Your rights → Access, Settings → Data & privacy shows "Your alert id" while alerts are on. Quote it in an email to `privacy@ayeriq.com`, and we send a copy of what the server holds for it. This replaces the sentence saying an email cannot be matched.
  - "Uninstalling the app removes everything on this list" stays, now true by D8. Add: "Android does not back up the app's data."
  - Set "Last updated" to the merge date.
- [ ] **Step 2: Write `terms.md`** (D12), in the policy's plain style, with front matter `title: Terms of use`.
- [ ] **Step 3: Write `docs/store/play-listing.md`** (D13), with a note at the top that Task 22 Step 3 adds the listing text and screenshots. The data-safety answers must match the policy line for line.
- [ ] **Step 4: Verify the site build.** Push. Expected: the `site / build` check is green, and the artifact has `terms.html` with the footer link. After the merge, the `site` deploy runs on `main` (P9), so check that `https://airtruth.ayeriq.com/terms` returns 200 and that `/privacy-policy` shows the new date.
- [ ] **Step 5: Commit** `docs(docs): DPDP policy revisions, terms of use, Play data safety answers`.

### Task 7: Docs in sync, verification and PR

**Files:**
- Modify:
  - master plan: § Task 21b ("As built", pointing to this plan); § Task 19 (D11's two binding lines); § Task 16b (the policy gains Google Maps under Third parties before that engine ships); § Task 22 (`allowBackup` already set; Step 3 takes the Play answers from `play-listing.md` and says "MIT licensed" until the repository is public; Step 0 checks log retention; the checklist gains "flip `about.subtitle` to open source if the repository is public")
  - spec §7.6 (Terms and licences links, MIT licensed), §7.8 (the alert id row), §14 (the Terms page, the access route)
  - `docs/governance/accepted-risks.md`: no row if S9–S11 all close. The only things left are Task 19's own contract lines.

- [ ] **Step 1: Make the edits.** Run `pnpm format`.
- [ ] **Step 2: Run** `pnpm check`. Expected: green, `check:licenses` included.
- [ ] **Step 3: Device check** through Metro on the installed development build (`allowBackup` waits for the next build). About's new chips work. `/licenses` scrolls, searches and expands, in light and dark and at the largest font. The Settings alert id row shows and copies.
- [ ] **Step 4: Final review.** One fresh reviewer reads the whole branch. Fix each Critical or Important finding test-first, and record the outcomes here.
- [ ] **Step 5: Open the PR** `feat: terms, DPDP-aligned privacy policy, open-source licence screen` (closes #27). The body lists D11's Task 19 lines and the venue-clause note.

## Implementation notes (29 October)

Built natively and test-first in this worktree. Where the build differed from the text above:

- **The scripts are `licenses:write` and `licenses:check`.** `pnpm licenses` is a pnpm built-in.
- **Optional peers are not followed.** `expo-router`'s optional testing peer pulled in 174 dev-only packages (Jest and its tree). Required peers are still followed.
- **The native list has 16 entries.** Hermes and Yoga are labelled "in React Native 0.88.0", AndroidX is split into Core 1.17.0 and Lifecycle 2.9.3, and the Kotlin standard library 2.2.0 is added (RN's `libs.versions.toml`).
- **The policy and terms are dated 29 October 2026.** Change the date if the merge slips.
- **CI's Linux job reported `licenses.json` current** against the file generated on Windows, so Review Focus 1 holds on the real tree.

## Final review (29 October)

A fresh reviewer read the whole branch. It found no Critical issues. Each fix below was test-first where it touched code:

| Item | Finding | Outcome |
| ---- | ------- | ------- |
| I1 | The allowlist dropped parentheses, so `GPL-3.0 AND (MIT OR Apache-2.0)` passed | `isAllowed` parses SPDX expressions (test RED→GREEN) |
| I2 | The Play IP-address ruling called rate limiting and 7-day logs "ephemeral" | An open owner item in `play-listing.md`: declare it, or turn off the invocation logs |
| M5 → Important | `UNLICENSE` was missed, and a dual-licensed package kept only its first file, so the MIT notice was lost | Both are found, and the files are joined (test RED→GREEN) |
| M3, M12 → Important | The policy said Settings shows every field held; the terms said every library has its text | Both reworded |
| M10 → Important | The plan's Interfaces named `parent` and the `licenses` script | Amended |

Deferred minors:

- Source links open any scheme from a manifest.
- A text-key collision would be silent.
- An unresolved required dependency is dropped without a warning.
- The via-version test checks only the first installed copy.
- The alert id copy has no catch.
- The device check is pending on the owner's phone.

## Device check (29 October)

Run on the owner's OnePlus (Android 13) with the current development build, reloaded through Metro:

- About shows "AirTruth 1.0.0 · MIT licensed" and "Free. No ads, no tracking. MIT licensed.", and the Terms and Open-source licences chips wrap cleanly.
- MIT licence opens the live site's licence page in Chrome.
- The licences screen lists 568 libraries, Android libraries first. A row expands to its full licence text, readable in light and dark. Search for "SVG" finds `react-native-svg` (MIT). Source opens the browser.
- Settings hides "Your alert id" while every alert is off and shows it with the digest on. A tap copies it.
- One finding: as the row's value, the 32-character id squeezed the label into a one-letter column. It now goes under the label (test RED→GREEN, 1159 app tests).
- Largest font (1.35, set by the owner): About's chips wrap. On the licences screen, the search box, headers and licence text scale without clipping. The alert id wraps under its label.
- Not checked: `allowBackup`, which needs the next development build.
- Metro logged React Navigation's dev-only "linking configured in multiple places" when the dev client relaunched through an intent. This branch changes no navigation linking.
