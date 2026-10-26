# Task 11b: Remote config, kill switches, minimum version, data path — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app half of remote config. The app fetches `GET /v1/config`, checks its Ed25519 signature and validates it with `RemoteConfigSchema`. It keeps the last good config in MMKV, and falls back to the bundled default when it has none. It blocks itself with a "Please update AirTruth" screen when it is older than `minAppVersion`. It shows the maintenance message on every screen. It switches `useAllStations` between the five direct OAQ feeds and the worker's `/v1/feeds/latest`. The app keeps working from a cached config, or the bundled default, when the worker is unreachable or not yet deployed.

**Architecture:** The shared, pure parts go in `@airtruth/aqi`, so the app and the worker cannot drift: the bundled default config (`DEFAULT_REMOTE_CONFIG`), the version compare (`compareVersions`, `isUpdateRequired`) and the proxy feed parser (`ProxyFeedSchema`, `parseProxyFeed`). In the app, `app/src/config/verify.ts` checks the signature with `@noble/ed25519`. `remote.ts` holds `loadRemoteConfig(deps)`, which never throws, and the MMKV cache under key `remoteConfig`. `useRemoteConfig.tsx` holds a React context whose provider starts synchronously from the cache. It refreshes on mount and on every return to the foreground, at most once an hour (every 5 minutes while the app is blocked). The root layout renders the update screen in place of the whole navigator when the app is too old. `Screen` renders the maintenance banner. `useAllStations` keeps its signature, return shape and query key, and only its `queryFn` reads `dataPath`.

**Tech Stack:** Expo SDK 58 (RN 0.88, React 19.3, Hermes), TypeScript 5.9, zod 4, TanStack Query 5, MMKV 4. Two new app dependencies, both pure JavaScript, so the existing development build keeps working and no `eas build` is needed:

- `@noble/ed25519` 3.2.0, exact (MIT, zero dependencies, ESM only, published 27 August 2026);
- `@noble/hashes` 2.4.0, exact (MIT, ESM only, published 27 August 2026), for the synchronous SHA-512 that noble needs on Hermes.

One new app devDependency: `fast-check` 4.10.2, exact. It is the same pin that parallel Task 13 adds, so the two branches agree (P11; see "Merge points with Task 13").

Jest with `jest-expo` and RNTL 14 in `app/`. Vitest and fast-check in `packages/aqi` and Vitest with `@cloudflare/vitest-plugin` in `worker/`.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §11 (Remote config, Feed proxy); `docs/tech/2026-10-22-airtruth-production-readiness.md` A1, A3, A4; `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Global Constraints (data path and min version come from remote config; the app works with a cached config), § Task 9b, § Task 11, § Task 11b, § Task 16, § Task 22, § Task 24; `docs/superpowers/plans/2026-10-25-task-9b-worker-hardening.md` D5, D6, D7; `docs/superpowers/plans/2026-10-25-task-11-api-client.md` D5, D7; `docs/api/worker-v1.md`; issues #18 (this task), #73 (the `workerUrlFrom` item), #70 (config 503 log volume). Readiness ids: **A1, A3, A4** (closed by this PR, app half; Task 9b closed the worker half).

## Probe findings that shaped this plan

Baseline: `main` at `0087722`. Branch `feat/app-remote-config`, worktree `.claude/worktrees/app-remote-config`. The probes ran on 26 October in that worktree, and nothing from them is committed: `package.json`, the lockfile and `jest.config.js` were restored and `pnpm install --frozen-lockfile` re-run.

1. **P1: noble under Jest.** `import * as ed from '@noble/ed25519'` fails with "Must use import to load ES Module". Jest resolves the real path `node_modules/.pnpm/@noble+ed25519@3.2.0/node_modules/@noble/ed25519/index.js`, and jest-expo's first `transformIgnorePatterns` entry matches the inner `/node_modules/@noble/`. Adding `@noble` to that entry's allowlist (`(?!(.pnpm|@noble|react-native|…))`) fixes it. With that change, a signature made by Node's WebCrypto (`subtle.sign('Ed25519', …)`, the same API the worker uses) verified with `ed.verify(sig, msg, rawKey, { zip215: false })`, and the same signature over a message with one byte changed did not.
2. **P2: Metro and Hermes.** With noble imported from the root layout, `EXPO_OFFLINE=1 expo export --platform android` produced a 3.8 MB `.hbc` that contains noble's code. So Metro resolves the `@noble/hashes/sha2.js` subpath export, and `hermesc` compiles noble's BigInt literals. The iOS export was not probed. It uses the same Hermes compiler, and Task 7 runs it.
3. **P3: malformed input throws.** `ed.verify` with a 10-byte signature throws instead of returning `false`. The wrapper must catch.
4. **P4: Jest has WebCrypto, Hermes does not.** Under Jest on Node 22, `globalThis.crypto.subtle` exists and supports Ed25519. Hermes ships no `crypto.subtle` (Task 9b D6). A "use `crypto.subtle` where available" branch would therefore run only in tests, and the noble path that ships would go untested (D2).
5. **P5: versions and release age.** `@noble/ed25519` 3.2.0 and `@noble/hashes` 2.4.0 are both two months old, far past pnpm's one-day `minimumReleaseAge`. `pnpm add` wrote no `minimumReleaseAgeExclude`. Neither package was in the lockfile before. noble's README says that React Native needs `ed.hashes.sha512 = sha512` from `@noble/hashes` for the synchronous API, plus a `getRandomValues` polyfill for key generation and signing only. Verification draws no randomness.
6. **P6: `fetchJson` cannot fetch the config.** It returns only the parsed, schema-checked value, with no headers and no raw body. The signature is in a header and covers the exact bytes. So `loadRemoteConfig` makes its own single fetch (D5). The master plan's Task 11b "Consumes `fetchJson`" applies only to the proxy feed.
7. **P7: the proxy feed is not a `FeedSchema` envelope.** `/v1/feeds/latest` answers `{"generatedAt":"…","stations":[…]}`, with no `provider` and no `generated_at`. The Task 9b plan (D7) says "Task 11b's proxy path parses them with `FeedSchema`, exactly like the direct path", but `FeedSchema` would reject every response. It needs its own envelope schema with per-record station checks (D16).
8. **P8: HTTP caching.** `/v1/config` sends `Cache-Control: public, max-age=3600`. iOS's `NSURLCache` honours that by default, so an hourly check could get an hour-old cached copy. A blocked user would then wait up to two hours after a fix. The plan first said React Native's `fetch` is whatwg-fetch 3.6, which does not pass `cache` to the native layer and, for a GET with `cache: 'no-store'`, only appends `?_=<timestamp>` (Fable review R5). **Corrected by the second code review (M9):** Expo SDK 58's winter runtime replaces the global `fetch` with `expo/fetch` (`expo/src/winter/runtime.native.ts`, unless `EXPO_PUBLIC_USE_RN_FETCH` is set). How that fetch maps `cache` onto each platform's HTTP cache is not something to rely on. So the app appends its own cache-busting query, `?t=<now>`, and sets no `cache` option (D5); that works whatever the fetch is. The URL a test sees is then the URL the device sends. The worker ignores the query. Its own hourly throttle is the app's cache.
9. **P9: no staging worker exists.** Task 22 step 0 has not run, `wrangler` is not logged in, and `app.json` has no `extra.workerUrl`. So the master plan's manual step ("set `minAppVersion` to 9.0.0 on the staging worker") cannot run in this PR (D18).
10. **P10: `expo-constants` is empty under Jest** (Fable review R1). jest-expo mocks the native module with `manifest: { type: 'object' }`, so `Constants.expoConfig` is `{}`: there is no `version` and no `extra`. Two things follow: `APP_VERSION` would be `null`, so the gate could never block in a test, and `CONFIG_PUBLIC_KEY` would be `null` in every Jest render. Fix: `app/jest.setup.js` mocks `expo-constants` with the real `expoConfig` from `app/app.json`. That gives version `1.0.0` and the real `configPublicKey`. `workerUrl` stays absent, so `WORKER_URL` stays `null`. A `jestSetup` test pins all three.
11. **P11: `fast-check` is not an app dependency.** `require.resolve('fast-check')` from `app/` fails, so it is added as a devDependency (Tech Stack).
12. **P12: `InteractionManager` is gone.** In RN 0.88, `InteractionManager` is removed from core. In development, accessing it throws an invariant that says to use `requestIdleCallback` (`react-native/index.js`). D9 defers the first check with `requestIdleCallback`, and falls back to `setTimeout(…, 0)` when the global is missing.

## Decisions

The owner delegated every decision for this task on 26 October 2026. Each row below took the recommended option.

| #   | Question | Decision |
| --- | -------- | -------- |
| D1  | Ed25519 library | D1 — recommended option taken; owner delegated decisions on 26 October 2026. `@noble/ed25519` 3.2.0 and `@noble/hashes` 2.4.0, both pinned exactly, because they sit on the trust path. Both are MIT, pure JS and audited in earlier major versions. Setup, done once in `verify.ts`: `ed.hashes.sha512 = sha512`, then the synchronous `ed.verify(sig, msg, key, { zip215: false })`. `zip215: false` selects strict RFC 8032 rules, which is what WebCrypto in workerd uses to sign, so nothing the worker could not have produced is accepted. No `react-native-get-random-values`: verification draws no randomness (P5). Dependabot proposes updates as usual. |
| D2  | One verification path | D2 — recommended option taken; owner delegated decisions on 26 October 2026. noble only, on every platform and in tests. There is no `crypto.subtle` branch, because it would run only under Jest (P4). This changes the master plan's "`crypto.subtle.verify` where available and `@noble/ed25519` otherwise" (docs sync, Task 7). The tests sign with Node's WebCrypto (`node:crypto` `webcrypto.subtle.sign('Ed25519', …)`), so they prove the real pairing of a WebCrypto signer and a noble verifier. They also check RFC 8032 §7.1 TEST 1 as a fixed known-answer vector. |
| D3  | Jest transform | D3 — recommended option taken; owner delegated decisions on 26 October 2026. `app/jest.config.js` reads `require('jest-expo/jest-preset').transformIgnorePatterns`, adds `@noble` to the first entry's allowlist and keeps the other entries (P1). A comment cites P1. A `jestSetup` test pins it: `@noble/ed25519` imports under Jest. |
| D4  | What bytes are verified | D4 — recommended option taken; owner delegated decisions on 26 October 2026. The worker signs `new TextEncoder().encode(body)` and serves `body` byte for byte. The app reads `await res.text()` and verifies `new TextEncoder().encode(text)` (Hermes has `TextEncoder`). That is the exact response when it is valid UTF-8. If it were not, decoding would change the bytes and the check would fail, so it fails closed. It verifies exactly the string that is then parsed.<br>• **Size.** `CONFIG_MAX_BYTES = 8192` is a constant in `@airtruth/aqi`, shared by both sides (Fable review R3). The worker's `readConfigBody` refuses a stored body whose UTF-8 encoding is longer (503, `config_invalid` with reason `size`), so it never signs a config the app would reject. `RemoteConfigSchema` caps `flags` at 32 entries. An aqi test proves that the largest valid config, serialised, fits under the limit with room to spare: 20-digit version parts, a 280-character message of characters that JSON escapes to 6 bytes each, and 32 flags with 40-character names. On the app side, `res.text()` buffers the whole body before its length is checked. So the limit bounds what is verified and parsed, not what is downloaded; the 10 s timeout bounds the download.<br>• **Formats.** The header must match `^[A-Za-z0-9_-]{86}$` and the public key `^[A-Za-z0-9_-]{43}$`. Decoding maps `-_` to `+/`, pads with `=` to a multiple of 4 before `atob` (Fable review R6: the unpadded forms are 86 and 43 characters, and Hermes' `atob` is not known to forgive missing padding), and requires exactly 64 and 32 decoded bytes. The encoding is not canonical: a forgiving decoder ignores non-zero trailing bits, so two strings can decode to the same signature. That is harmless, because the decoded bytes are what get verified.<br>• **Duplicate headers.** `Headers.get` joins two `X-Config-Signature` headers with `", "`, and the regex rejects the result. That is intended: two signatures mean something is wrong in between (Fable review R15).<br>`verifyConfigSignature(body, signature, publicKey): boolean` never throws (P3). |
| D5  | `loadRemoteConfig` contract | D5 — recommended option taken; owner delegated decisions on 26 October 2026. `loadRemoteConfig(deps: ConfigDeps): Promise<RemoteConfig>`, where `ConfigDeps = Pick<ApiDeps, 'fetch' \| 'store' \| 'now' \| 'workerUrl'> & { publicKey: string \| null }`. The deps are a parameter, unlike the master plan's no-argument form (CLAUDE.md: I/O passed in).<br>• **`workerUrl === null`:** no network, and the cache is treated as absent. It returns `DEFAULT_REMOTE_CONFIG` and writes nothing. This is the state until Task 22 adds a URL. Ignoring the cache means a cached block can never stick: with no worker, no fetch can ever clear it (Fable review R11). The provider's synchronous first value follows the same rule (D9).<br>• **Otherwise:** one `GET ${workerUrl}/v1/config?t=${now}` with a `signal`, no `cache` option (P8), and a 10 s timeout (`CONFIG_TIMEOUT_MS`). No retries, and it is outside the `RetryBudget`; the next due check is the retry.<br>• **Accepted** only when all of these hold: status 200; an `X-Config-Signature` header; a body within the D4 limits; a signature that verifies against `publicKey` (null or malformed never verifies); JSON that parses; and a body that passes `RemoteConfigSchema`. Then the cache is written (D6) and the parsed config returned.<br>• **Anything else**, including a thrown fetch, an abort or a storage error, returns the cached config, else the default. It records the attempt time and the kind of failure (D6, D8). A thrown fetch or an abort is `network`. A response that arrived but was refused (any status other than 200, a missing or bad signature, oversize, bad JSON, off-schema) is `response`. The whole body sits in one `try`, and the function never rejects. |
| D6  | Cache blob | D6 — recommended option taken; owner delegated decisions on 26 October 2026. MMKV key `remoteConfig` holds `{"body": <verified body text> \| null, "checkedAt": <epoch ms of the last attempt>, "failure": "network" \| "response" \| null}`, validated on read with an app-local zod schema. `failure` is `null` after a success (Fable review R7). `readCachedConfig(store): { config: RemoteConfig \| null; checkedAt: number; failure: ConfigFailure \| null } \| null` parses `body` with `RemoteConfigSchema`. A body the current schema rejects (from an older app) gives `config: null`, so the default applies. A blob that is not JSON or has the wrong shape is removed and reads as `null`. The cache is not re-verified on read: MMKV is app-private, and a rooted device is outside the threat model. Only a verified body is ever written. A failed attempt writes `{ body: <previous body>, checkedAt, failure }`, so it never drops the last good config. |
| D7  | Bundled default | D7 — recommended option taken; owner delegated decisions on 26 October 2026. `DEFAULT_REMOTE_CONFIG: RemoteConfig` (frozen) lives in `@airtruth/aqi` `config.ts`, equal to the `0001_init.sql` seed. The app imports it from `@airtruth/aqi`, so there is no `app/src/config/defaults.ts` (a re-export file with one line would add nothing). Proof: a worker test asserts that `JSON.parse` of the migrated `meta.config` row `toEqual(DEFAULT_REMOTE_CONFIG)`, and an aqi test asserts that the default parses unchanged. The existing aqi test's local `DEFAULT` constant is replaced by the export. |
| D8  | Refresh cadence | D8 — recommended option taken; owner delegated decisions on 26 October 2026. `isRefreshDue(record: { checkedAt: number; failure: ConfigFailure \| null } \| null, now: number, blocked: boolean): boolean`. It is true when:<br>• there is no record;<br>• `checkedAt > now` (the clock moved back; Task 11 #73 shows how a wrong clock otherwise wedges things);<br>• `now - checkedAt >= CONFIG_REFRESH_MS` (1 h);<br>• `now - checkedAt >= SHORT_REFRESH_MS` (5 min), when `blocked` or when the last attempt failed with `network`.<br>The provider checks on mount and on every `AppState` change to `active`, with one fetch at a time (a ref holds the in-flight promise).<br>• A `response` failure counts as a full attempt, so a worker answering 503 is asked at most hourly per phone, not on every open (#70's log-volume note).<br>• A `network` failure is retried after 5 minutes, so a first launch in airplane mode does not leave the phone on the bundled default for an hour (Fable review R7).<br>• The 5-minute rate while blocked lets users recover within minutes if the owner sets `minAppVersion` too high by mistake.<br>• A cold start inside the hour, after a success, makes no request. |
| D9  | Where the config state lives | D9 — recommended option taken; owner delegated decisions on 26 October 2026. A React context. `RemoteConfigProvider({ children, publicKey?, appVersion? })` sits inside `ApiProviders`, because it needs `useApiDeps()` and `useQueryClient()`. Its state starts synchronously as `initialConfig(deps)`: `DEFAULT_REMOTE_CONFIG` when `workerUrl` is null (D5), else `readCachedConfig(store)?.config ?? DEFAULT_REMOTE_CONFIG`. So the gate is decided on the first frame, with no flash of the tabs. The check on mount is not started in the render or effect pass. It is scheduled with `requestIdleCallback`, falling back to `setTimeout(…, 0)` (P12; `InteractionManager` is removed in RN 0.88), so the network round trip and the BigInt-heavy `ed.verify` stay off the startup render path (Fable review R13). The cost of `ed.verify` on Hermes is **not measured yet**: no phone was attached on 26 October (D18), and the PR says so. Foreground checks run as soon as `AppState` reports `active`. `useRemoteConfig(): RemoteConfig` reads the context. The context's default value is `DEFAULT_REMOTE_CONFIG`, so `Screen`, `useAllStations` and every existing test work without the provider. Not TanStack Query, because the query cache is persisted under `queryCache`, which would store the config twice under a 24-hour buster, and its staleness uses its own clock. Not Zustand: this is one value with one writer. The props default to `CONFIG_PUBLIC_KEY` and `APP_VERSION`, and tests pass their own.<br>**Amended after the first code review (26 October):** the context value is `{ config, updateRequired }`. `updateRequired` is computed once in the provider from its `appVersion`, and the root layout reads `useUpdateRequired()`, so the gate and the refresh rate cannot use different versions (I2). The refresh check reads `readCachedRecord` (only `checkedAt` and `failure`, no body parse; M5). `requestIdleCallback` gets `{ timeout: 5000 }`, and a missing `cancelIdleCallback` is tolerated (M6). |
| D10 | Version compare | D10 — recommended option taken; owner delegated decisions on 26 October 2026. In `@airtruth/aqi` `config.ts`, beside the schema whose `minAppVersion` format it reads, so Vitest and fast-check cover it. `compareVersions(a, b): -1 \| 0 \| 1 \| null` takes strict `x.y.z` decimal strings and returns `null` when either is not one. It compares each part as a digit string, leading zeros stripped, by length and then lexically. So `1.10.0 > 1.9.0`, and 20-digit parts lose no precision (no `Number`). `isUpdateRequired(current: string \| null, min: string): boolean` is `compareVersions(current, min) === -1`. A null or unparsable `current` (for example a `1.0.0-beta` dev build) never blocks, because blocking is the one harmful action. The master plan placed this function in the app; it moves to the shared package (docs sync). |
| D11 | App version source | D11 — recommended option taken; owner delegated decisions on 26 October 2026. `APP_VERSION: string \| null = Constants.expoConfig?.version ?? null`, exported from `app/src/platform/constants.ts`. There is no `expo-application`, which is a native module and would need a new build. Task 22 sets `runtimeVersion: { policy: 'appVersion' }`, so an EAS Update only reaches a binary with the same version, and the manifest's version is the native one. Under Jest, `Constants.expoConfig` is empty (P10). `jest.setup.js` therefore mocks `expo-constants` with `app.json`'s `expo` object, so `APP_VERSION` is `'1.0.0'` and `CONFIG_PUBLIC_KEY` is the real key in tests, as on a device. |
| D12 | The gate | D12 — recommended option taken; owner delegated decisions on 26 October 2026. When `isUpdateRequired(appVersion, config.minAppVersion)`, the root layout renders `<UpdateRequiredScreen />` in place of `<Stack />`, inside the same `ThemeProvider` and status bar. So no deep link, no back gesture and no route that a later task adds can get past it. There is no `/update-required` route file. A route would still need every other route guarded (`Stack.Protected` covers only the screens declared inside it, and Tasks 15 and 18 add routes). The component is `app/src/components/UpdateRequired.tsx`. The provider stays mounted above the gate and keeps refreshing (D8), so a lowered `minAppVersion` unblocks the app on the next foreground. |
| D13 | Store link | D13 — recommended option taken; owner delegated decisions on 26 October 2026. `storeUrl(os: string): string \| null` returns `https://play.google.com/store/apps/details?id=in.ayeriq.airtruth` for `android` and `null` otherwise (iOS has no App Store id until the Apple account exists). The screen takes `Platform.OS`. With a URL it shows an "Open Google Play" button that calls React Native's `Linking.openURL`, with errors caught; not `expo-linking`, which would need a platform wrapper. Without one it shows "Update AirTruth from the store you installed it from." Both paths ship in this PR (app rule on `Platform.OS`). Task 22 or 1.1 fills in the iOS URL.<br>**Amended after the first code review (26 October, M7):** `storeLinks(os: typeof Platform.OS): readonly string[]` replaces `storeUrl`. On Android it is `market://details?id=in.ayeriq.airtruth` (the Play Store app), then the https listing, tried in that order; iOS gets an empty list (no button). |
| D14 | Maintenance banner | D14 — recommended option taken; owner delegated decisions on 26 October 2026. `MaintenanceBanner` renders nothing when `maintenanceMessage` is null. Otherwise it shows the label "Service notice" (i18n) and the message as plain `Text`, with no markup and no links. It has `accessibilityRole="alert"` and `accessibilityLabel` `"Service notice: <message>"`, and it uses neutral tokens (`surface2`, `border`, `text`), never band colours. It has no fixed height, so it wraps with large fonts. `Screen` renders it first, inside the safe area and above the title. Every tab and every later screen uses `Screen` (Task 10), so "shown on every tab" holds without each screen opting in. The message comes from the server in English and is not translated; the label is. |
| D15 | Data path in `useAllStations` | D15 — recommended option taken; owner delegated decisions on 26 October 2026. The signature, the return type `UseQueryResult<StationsResult>`, the key `['stations']`, the stale time and the gc time are all unchanged, so Task 13 is unaffected. The `queryFn` reads `useRemoteConfig().dataPath`:<br>• `'proxy'` with a worker URL → `fetchProxyStations(deps, previous)`;<br>• otherwise → `fetchAllStations(deps, previous)`.<br>A proxy failure is thrown, and TanStack keeps the old data. It does **not** fall back to direct, because the switch exists for the day OAQ asks the app to stop direct fetches, and a kill switch that undoes itself on a worker outage is no switch. `'proxy'` with `workerUrl === null` goes direct: a build without a worker cannot proxy, and it can hold a proxy config only from a cache. When `dataPath` changes, the provider invalidates `['stations']` from an effect keyed on `config.dataPath`, after the commit. By then `useAllStations`' observer, a child whose effects run first, holds the `queryFn` for the new path, so the refetch goes to the new path. (The first version invalidated straight after `setConfig`. TanStack then refetched with the old `queryFn`, and a switch to proxy fetched OAQ again; first code review, I1, now pinned by an end-to-end test.) The key stays the same, so the persisted stations survive the switch.<br>**Scope (Fable review R4):** `'proxy'` reroutes only `useAllStations`, which serves Now, Places and the map. `useLast24h` (Trend, Task 17) and `useProviders` (attribution, which already has a bundled fallback) still fetch OAQ directly with a signed session, because the worker has no proxy route for them. So on the proxy path the app still makes direct OAQ calls for Trend and attribution. A1 is therefore **partly closed**. The remainder is recorded in `docs/governance/accepted-risks.md` and tracked in #74 (worker routes for last24h and providers, plus the app switch). This PR does not build those routes. The master plan's Task 11b and Task 17 text and the PR body say the same. |
| D16 | Proxy parsing | D16 — recommended option taken; owner delegated decisions on 26 October 2026. In `@airtruth/aqi` `station.ts`: `ProxyFeedSchema = z.looseObject({ generatedAt: z.string(), stations: z.array(z.unknown()) })` and `parseProxyFeed(json): { generatedAt; stations: Station[]; rejected: number }`. Like `parseFeed`, it checks each record with `StationSchema` and drops and counts bad ones; a bad envelope throws. `fetchProxyStations(deps, previous?)` calls `fetchJson(deps, 'feeds/latest', ProxyFeedSchema, { base: 'proxy' })` and then `parseProxyFeed`. The response has no per-provider failure list (the worker keeps a failed provider's old row, P7). So on this path `failed` means "absent from the response": the providers with no station in it, which keep their stations from `previous`, as on the direct path. Task 13 and Task 14 must word it as "no data from X", not "X failed" (Fable review R8). When every provider is absent (`stations: []`), `fetchProxyStations` throws `ApiError(0, 'invalid feed')`, as `fetchAllStations` throws when all five fail, so TanStack keeps the old data (Fable review R12). `fetchedAt` is `deps.now()`. A worker feeds test pins the contract: the `/v1/feeds/latest` body parses with `parseProxyFeed`, with `rejected: 0`. |
| D17 | #73 worker URL item | D17 — recommended option taken; owner delegated decisions on 26 October 2026. Taken here, because the config URL is built from `workerUrl`. `workerUrlFrom` returns `new URL(raw).origin` for an `https:` URL, so `https://w.example/v1/` gives `https://w.example`, not `…/v1/v1/config`. The other #73 items stay on #73. This one is ticked there when the PR merges. |
| D18 | The manual staging check | D18 — recommended option taken; owner delegated decisions on 26 October 2026. It is deferred to Task 22 step 0, the first moment a staging worker exists (P9). It is added there as a checklist line, and the PR body says so. In its place, this PR has:<br>• an integration test that renders the real root layout with a cached signed-shaped config whose `minAppVersion` is `9.0.0` and sees the block screen and no tabs;<br>• a device check on the existing development build, with an uncommitted probe that runs, under Hermes, the base64url decode with padding (D4), `verifyConfigSignature` on the RFC 8032 vector and on a fresh signature, and a `fetch` whose URL carries `?t=` (D5), and logs the time each took.<br>**Status, 26 October:** no phone was attached, so the device probe is a **pending owner check**. The second code review (M8, coordinator ruling) adds a rule for the deferred staging check: staging signs with **its own key pair**, and the `preview` build carries the staging public key (which needs `app.config.ts` from Task 16). So the `minAppVersion` `9.0.0` check never produces a blocking body that production apps would accept; master plan Task 22 step 0 says so, recorded in Task 7 and the PR body. What can be checked without a device is checked: `expo export --platform android` and `--platform ios` bundle noble through Hermes. |
| D19 | Accepted risks | D19 — recommended option taken; owner delegated decisions on 26 October 2026. Remove the A3 "app half" row from `docs/governance/accepted-risks.md`, which this PR closes. Add one row: a replayed older signed config is accepted. There is no signed timestamp (Task 9b D5); a replay needs a TLS man-in-the-middle or a hostile worker; and the worst case is any body ever signed, including one with a higher `minAppVersion` (a block screen), for as long as the man-in-the-middle holds the connection, never an unsigned value (worst case corrected by the second code review, M8). Revisit at 1.1 together with the admin route (an `issuedAt` field, with the app rejecting anything older than its cache). The compromised-worker risk stays with Task 24's threat model, as the master plan says.<br>Recorded in the same table:<br>• **A1 partly open (R4, D15).** Trend and attribution stay direct on the proxy path; tracked in #74.<br>• **Key rotation (Fable review R10).** Apps that hold only the old public key never verify again after a rotation, so they stay on their last good config for good. The procedure goes in Task 24's `secret-rotation.md` line: ship the new public key in an app release first, and keep signing with the old key until `minAppVersion` has passed that release. An additive alternative inside `/v1` is a second signature header.<br>• **Config version (Fable review R9).** If `/v1/config` ever served `version: 2`, every 1.0 app would fall back to its default and could never be gated again. `docs/api/worker-v1.md` gains: `/v1/config` keeps `version: 1` for the life of `/v1`, and a new shape goes to `/v2/config`. |
| D20 | `flags` and `defaultMapEngine` | D20 — recommended option taken; owner delegated decisions on 26 October 2026. Nothing reads either one in this PR. Task 16's text gains: the map tab calls `resolveEngine(settings.mapEngine ?? config.defaultMapEngine)`, so the config can move users off Google Maps, for example over Maps billing, without a release. A flag consumer adds its own `useRemoteConfig().flags.<name> === true` check when one exists. Adding a helper now would be speculative. |

## Global Constraints

- `RemoteConfigSchema`, `DEFAULT_REMOTE_CONFIG`, `isUpdateRequired`, `compareVersions`, `ProxyFeedSchema` and `parseProxyFeed` exist only in `@airtruth/aqi`. The app and the worker import them from the barrel and never redeclare them.
- `fetch`, `now`, storage, `workerUrl`, the public key and the app version are parameters or props with production defaults (CLAUDE.md). No test touches the network or the real clock.
- `expo-*` modules only through `app/src/platform/` (ESLint). `@noble/*`, `react-native` `Linking` and `AppState` are not `expo-*`.
- Cross-platform: the one `Platform.OS` use (D13) ships both paths. No native dependency is added, so the iOS check is `expo export --platform ios` in Task 7.
- Every user-visible string goes in `app/src/i18n/en.json`. The maintenance message itself is server text (D14).
- `useAllStations`'s signature, return shape and query key do not change (parallel Task 13).
- Never commit `minimumReleaseAgeExclude`. After each `pnpm add`, check `git diff`.
- TDD per CLAUDE.md. Stubs come first, so new tests fail on assertions, not imports. Use fast-check where an input range matters (the version compare, `loadRemoteConfig` over any fetch outcome). RNTL 14's `render`, `renderHook` and `act` are async: await them.
- Commit types and scopes come from `commitlint.config.js`. Each commit leaves `pnpm check` green and ends with a `Co-Authored-By:` trailer naming the model of the session that writes it, never one copied from an earlier commit (Fable review R16). On Windows, write the message to a file and use `git commit -F`.
- PR title: `feat(app): remote config with kill switches, minimum version gate, proxy data path`. The body says `Closes #18`, notes that A1 is partly closed (#74), lists the merge points with Task 13 and the pending owner device check (D18).

## Merge points with Task 13

Task 13 (`feat/app-location`) runs in parallel and touches four files this PR also changes (Fable review R8):

- `packages/aqi/src/station.ts` (Task 13: `NOW_STALE_MINUTES`; here: `ProxyFeedSchema`, `parseProxyFeed`);
- `packages/aqi/src/index.ts` (both add exports);
- `app/package.json` (both add `fast-check` 4.10.2 exact as a devDependency; here also the two noble packages);
- `pnpm-lock.yaml`.

Whichever PR merges second rebases on `main`, keeps both sides' additions, re-runs `pnpm install` (so the lockfile is regenerated, not hand-merged), checks the diff for `minimumReleaseAgeExclude`, and re-runs `pnpm check`. `useAllStations` is not a merge point: its signature, return shape and key do not change.

## Review Focus

1. A config that is not exactly what the key signed is never applied and never cached. Test in Task 2 and Task 3: a missing header, a signature by another key, a body with one byte changed, a signature truncated or padded, a null or malformed public key, and a valid signature over a body that fails the schema. Each one gives the cached config (or the default), and `remoteConfig.body` is unchanged.
2. `loadRemoteConfig` never rejects. Test in Task 3: a fast-check property over fetch outcomes (throw, hang until the timeout, any status, any header, any body up to 20 KB) and over stored blobs (none, `'not json'`, wrong shape, valid). The promise always resolves to a value that passes `RemoteConfigSchema`.
3. A mistaken block can be undone. Test in Task 4: blocked by a cached `minAppVersion: '9.0.0'`, a foreground 5 minutes later fetches. A signed config with `1.0.0` unblocks without a restart. Inside 5 minutes, nothing is fetched.
4. The version compare is numeric and fails open. Test in Task 1: `1.10.0` is above `1.9.0`; 20-digit parts work; properties for antisymmetry, transitivity, reflexivity and "a bump of any part is required". A null or malformed `current` is never blocked.
5. The proxy switch is honoured by `useAllStations`. Test in Task 5: with `dataPath: 'proxy'`, rendering `useAllStations` fetches no OAQ URL and no handshake URL, even when the worker fails. With a null `workerUrl`, the direct path is used. Existing `useAllStations` tests pass untouched. `useLast24h` and `useProviders` are out of scope and stay direct (D15, #74).
6. The bundled default is the worker's seed. Test in Task 1 (worker): the migrated row parses `toEqual(DEFAULT_REMOTE_CONFIG)`.
7. A network failure does not park the app on the default for an hour, and a cached block cannot stick without a worker. Test in Task 3: after a `network` failure a check is due 5 minutes later; after a `response` failure it is not due until the hour; with `workerUrl` null a cached `minAppVersion: '9.0.0'` is ignored.

## File structure

```text
packages/aqi/src/config.ts         + DEFAULT_REMOTE_CONFIG, CONFIG_MAX_BYTES, flags cap, compareVersions, isUpdateRequired
worker/src/config.ts               readConfigBody refuses a body over CONFIG_MAX_BYTES (reason 'size')
packages/aqi/src/station.ts        + ProxyFeedSchema, parseProxyFeed
packages/aqi/src/index.ts          + exports
packages/aqi/test/config.test.ts   default + version tests (fast-check)
packages/aqi/test/station.test.ts  + parseProxyFeed tests
worker/test/config.test.ts         + seed equals DEFAULT_REMOTE_CONFIG
worker/test/feeds.test.ts          + /v1/feeds/latest body parses with parseProxyFeed
app/package.json  pnpm-lock.yaml   + @noble/ed25519 3.2.0, @noble/hashes 2.4.0, devDependency fast-check 4.10.2 (all exact)
app/jest.config.js                 + @noble in transformIgnorePatterns (P1, D3)
app/jest.setup.js                  + expo-constants mock with app.json's expoConfig (P10)
app/src/platform/constants.ts      + APP_VERSION
app/src/api/config.ts              workerUrlFrom returns the origin (D17)
app/src/api/stations.ts            + fetchProxyStations
app/src/api/queries.ts             useAllStations picks the path (D15)
app/src/config/verify.ts           verifyConfigSignature, base64UrlBytes
app/src/config/remote.ts           CONFIG_PUBLIC_KEY, REMOTE_CONFIG_KEY, timings, ConfigDeps,
                                   readCachedConfig, isRefreshDue, loadRemoteConfig
app/src/config/useRemoteConfig.tsx RemoteConfigContext, RemoteConfigProvider, useRemoteConfig
app/src/components/UpdateRequired.tsx   UpdateRequiredScreen, storeLinks, PLAY_MARKET_URL, PLAY_STORE_URL
app/src/components/MaintenanceBanner.tsx
app/src/components/Screen.tsx      renders MaintenanceBanner
app/app/_layout.tsx                RemoteConfigProvider + gate
app/src/i18n/en.json               updateRequired.*, maintenance.label, maintenance.a11y
app/__tests__/{jestSetup,configVerify,remoteConfig,remoteConfigProvider,remoteConfigSwitch,apiConfig,apiProxy,updateRequired,screen,layoutGate}.test.*
app/test/configFakes.ts             signing helpers, TestRemoteConfigProvider, fakeIdleCallbacks
docs (Task 7)
```

---

### Task 1: Shared default, version compare and proxy parser in `@airtruth/aqi`

**Files:**

- Modify: `packages/aqi/src/config.ts`, `packages/aqi/src/station.ts`, `packages/aqi/src/index.ts`, `worker/src/config.ts`
- Test: `packages/aqi/test/config.test.ts`, `packages/aqi/test/station.test.ts`, `worker/test/config.test.ts`, `worker/test/feeds.test.ts`

**Interfaces:**

- Produces:
  - `DEFAULT_REMOTE_CONFIG: RemoteConfig`, deep-frozen: `{ version: 1, minAppVersion: '1.0.0', dataPath: 'direct', defaultMapEngine: 'google', maintenanceMessage: null, flags: {} }`;
  - `CONFIG_MAX_BYTES = 8192` and `MAX_FLAGS = 32`; `RemoteConfigSchema.flags` refuses more than `MAX_FLAGS` entries (D4);
  - worker `readConfigBody` returns `null` (logged `config_invalid`, reason `size`) for a body over `CONFIG_MAX_BYTES` UTF-8 bytes;
  - `compareVersions(a: string, b: string): -1 | 0 | 1 | null` (D10);
  - `isUpdateRequired(current: string | null, min: string): boolean` (D10);
  - `ProxyFeedSchema`; `interface ParsedProxyFeed { generatedAt: string; stations: Station[]; rejected: number }`; `parseProxyFeed(json: unknown): ParsedProxyFeed` (D16).

- [x] **Step 1: Stub** the exports: the default as `{}` cast, `compareVersions` → `0`, `isUpdateRequired` → `false`, `ProxyFeedSchema` as the real envelope, and `parseProxyFeed` → `{ generatedAt: '', stations: [], rejected: 0 }`. This way the tests fail on assertions.
- [x] **Step 2: Write the failing tests.**

```ts
// config.test.ts
test('DEFAULT_REMOTE_CONFIG is the seeded default and parses unchanged', () => {
  expect(RemoteConfigSchema.parse(DEFAULT_REMOTE_CONFIG)).toEqual(DEFAULT_REMOTE_CONFIG);
  expect(Object.isFrozen(DEFAULT_REMOTE_CONFIG) && Object.isFrozen(DEFAULT_REMOTE_CONFIG.flags)).toBe(true);
});
test.each([
  ['1.0.0', '1.0.1', true], ['1.0.1', '1.0.0', false], ['1.0.0', '1.0.0', false],
  ['1.9.0', '1.10.0', true], ['2.0.0', '1.99.99', false], ['01.0.0', '1.0.0', false],
  ['1.0.0', '99999999999999999999.0.0', true],
  [null, '9.0.0', false], ['1.0.0-beta', '9.0.0', false], ['1.0', '9.0.0', false], ['', '9.0.0', false],
])('isUpdateRequired(%p, %p) is %p', (current, min, want) => expect(isUpdateRequired(current, min)).toBe(want));
// fast-check, with versions built from fc.tuple(fc.bigInt({ min: 0n, max: 10n ** 20n }) ×3) joined by '.':
// reflexive: compareVersions(v, v) === 0
// antisymmetric: compareVersions(a, b) === -compareVersions(b, a)
// transitive: compare(a, b) <= 0 && compare(b, c) <= 0 ⇒ compare(a, c) <= 0
// agrees with the BigInt tuple order
// any bump (patch, minor with patch reset, major with both reset) is required: isUpdateRequired(v, bump(v))
// any string that does not match /^\d+\.\d+\.\d+$/ as current → false; as min → compareVersions is null
test('flags: 32 entries pass, 33 fail', ...); // R3
test('the largest valid config serialises under CONFIG_MAX_BYTES', ...); // 20-digit parts, 280 × "\u0001" (6 bytes each in JSON), 32 × 40-char names

// station.test.ts
test('parseProxyFeed keeps valid stations of any provider and counts bad ones', ...); // cpcb + aurassure + {id: 1}
test('parseProxyFeed throws on an envelope without stations or generatedAt', ...);
test('a /v1/feeds/latest-shaped body with no stations parses to an empty list', ...);

// worker/test/config.test.ts
test('the migration seed equals DEFAULT_REMOTE_CONFIG', () =>
  expect(JSON.parse(seeded!)).toEqual(DEFAULT_REMOTE_CONFIG));
test('a stored body over CONFIG_MAX_BYTES is 503 no-store, logged config_invalid reason size', ...); // valid JSON padded with spaces
// worker/test/feeds.test.ts
test('the /v1/feeds/latest body parses with parseProxyFeed and loses no station', ...); // rejected 0, ids match the rows
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/aqi test` and `pnpm --filter @airtruth/worker exec vitest run test/config.test.ts test/feeds.test.ts`. Expected: the new tests FAIL on assertions.
- [x] **Step 4: Implement** per D7, D10 and D16. `compareVersions` matches `/^(\d+)\.(\d+)\.(\d+)$/`, strips leading zeros (keeping one `0`), and compares by length, then lexically. Deep-freeze the default (`Object.freeze` on `flags`, then on the object).
- [x] **Step 5: Run** both workspaces' tests → PASS, old tests too.
- [x] **Step 6: Commit** `feat(aqi): default remote config, version gate and proxy feed parser`. The commit also carries the worker size check; it is the aqi limit's other half.

### Task 2: noble, the Jest transform and `verifyConfigSignature`

**Files:**

- Modify: `app/package.json`, `pnpm-lock.yaml`, `app/jest.config.js`, `app/jest.setup.js`, `app/src/platform/constants.ts`
- Create: `app/src/config/verify.ts`
- Test: `app/__tests__/jestSetup.test.ts` (extend), `app/__tests__/configVerify.test.ts`

**Interfaces:**

- Produces: `verifyConfigSignature(body: string, signature: string, publicKey: string | null): boolean`; `base64UrlBytes(text: string, bytes: number): Uint8Array | null` (null unless the text is in the unpadded base64url alphabet, of the right length, and decodes to that many bytes; it pads before `atob`, D4); `APP_VERSION: string | null` (D11).

- [x] **Step 1: Install** from `app/`: `pnpm add @noble/ed25519@3.2.0 @noble/hashes@2.4.0` and `pnpm add -D fast-check@4.10.2`, then pin all three exactly (no caret). Check that `git diff` shows no `minimumReleaseAgeExclude`. Update `app/jest.config.js` per D3, and `app/jest.setup.js` with the `expo-constants` mock (P10): `jest.mock('expo-constants', () => { const actual = jest.requireActual('expo-constants'); return { __esModule: true, ...actual, default: { ...actual.default, expoConfig: require('./app.json').expo } }; })`.
- [x] **Step 2: Stub** `verifyConfigSignature` → `true` and `base64UrlBytes` → `new Uint8Array(bytes)`, so the rejection tests fail on assertions. The positive tests (the RFC vector, a WebCrypto signature, the non-ASCII body, the app key decoding) pass against this stub before any implementation. They are not counted as seen failing; they guard the implementation from rejecting everything (Fable review R14). The `jestSetup` rows for `APP_VERSION` and the key fail first, until the mock lands.
- [x] **Step 3: Write the failing tests.** Keys come from `webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])` in `beforeAll`. Export the raw public key as base64url, and sign as `signConfig` in `worker/src/config.ts` does. No key material is committed except the public RFC 8032 vector.

```ts
test('jest transforms @noble/ed25519 (D3)', () => expect(typeof ed.verify).toBe('function')); // jestSetup.test.ts
test('expoConfig under Jest is app.json: APP_VERSION 1.0.0, the real configPublicKey, no workerUrl', ...); // jestSetup.test.ts, P10
test('RFC 8032 §7.1 TEST 1 verifies', ...); // empty message; public key d75a9801…511a, signature e5564300…7a100b, from the RFC text
test('a WebCrypto signature over the seeded body verifies', ...);
test.each([
  ['one byte changed in the body', ...],
  ['signed by another key', ...],
  ['signature with one character changed', ...],
  ['signature padded with =', ...], ['signature 85 characters', ...], ['standard base64 (+/)', ...],
  ['public key null', ...], ['public key 42 characters', ...], ['public key standard base64', ...],
])('%s → false, never throws', ...);
test('a non-ASCII body (a maintenance message with "é" and "₹") signed as UTF-8 verifies', ...); // D4: TextEncoder bytes
test('fast-check: any body, signature or key string never throws', ...);
test('app.json configPublicKey decodes to 32 bytes', () => expect(base64UrlBytes(appJson.expo.extra.configPublicKey, 32)).not.toBeNull());
```

- [x] **Step 4: Run** `pnpm --filter @airtruth/app exec jest __tests__/jestSetup.test.ts __tests__/configVerify.test.ts` → FAIL on assertions.
- [x] **Step 5: Implement** per D1, D2 and D4. `ed.hashes.sha512 = sha512` runs once, at module load. `verify(sig, new TextEncoder().encode(body), key, { zip215: false })` sits in a `try`, and a throw gives `false` (P3).
- [x] **Step 6: Run** the same command, then `pnpm check` → green.
- [x] **Step 7: Commit** `feat(app): Ed25519 check of the remote config signature`.

### Task 3: `loadRemoteConfig`, the cache, the refresh rule and the worker URL origin

**Files:**

- Create: `app/src/config/remote.ts`
- Modify: `app/src/api/config.ts` (D17)
- Test: `app/__tests__/remoteConfig.test.ts`, `app/__tests__/apiConfig.test.ts` (extend)

**Interfaces:**

- Consumes: `ApiDeps` and `KeyValueStore` (Task 11/12), `extra` (platform constants), `RemoteConfigSchema` and `DEFAULT_REMOTE_CONFIG`, `verifyConfigSignature`.
- Produces: `CONFIG_PUBLIC_KEY: string | null` (from `extra.configPublicKey`, a string or `null`); `REMOTE_CONFIG_KEY = 'remoteConfig'`; `CONFIG_TIMEOUT_MS = 10_000`; `CONFIG_REFRESH_MS = 3_600_000`; `SHORT_REFRESH_MS = 300_000`; `type ConfigFailure = 'network' | 'response'`; `type ConfigDeps`; `readCachedConfig(store)`; `initialConfig(deps)`; `isRefreshDue(record, now, blocked)`; `loadRemoteConfig(deps)` (D5, D6, D8). `CONFIG_MAX_BYTES` comes from `@airtruth/aqi`.

- [x] **Step 1: Stub** `loadRemoteConfig` → `DEFAULT_REMOTE_CONFIG`, `readCachedConfig` → `null`, `isRefreshDue` → `false`, and leave `workerUrlFrom` unchanged.
- [x] **Step 2: Write the failing tests.** Use `makeDeps` from `app/test/apiFakes.ts` with `publicKey` added. A helper `signed(body, key)` returns a `Response` with the signature header, made as in Task 2.

```ts
test('workerUrl null → bundled default, no fetch, nothing written', ...);
test('workerUrl null with a cached minAppVersion 9.0.0 → the bundled default, no fetch (R11)', ...); // initialConfig too
test('a signed valid config is returned and cached with checkedAt = now, failure null', ...); // URL exactly `${WORKER}/v1/config?t=${NOW}`, no init.cache
test('bad signature → cached config used; cache body unchanged, checkedAt updated, failure response', ...); // Review Focus 1
test('worker down with no cache → bundled default, failure network', ...); // 'network'
test.each([503, 404, 429])('HTTP %i → cached or default, failure response', ...);
test('two X-Config-Signature headers (joined ", ") → rejected (R15)', ...);
test('a hang is aborted at 10 s and falls back, failure network', ...); // fake timers, 'hang'
test('a body over CONFIG_MAX_BYTES is rejected before verifying', ...);
test('signed but off-schema (dataPath "cdn") → fallback, not cached', ...);
test('signed but not JSON → fallback', ...);
test('unknown keys in a signed config are stripped, and the cache keeps the signed text', ...);
test('a stored blob that is not JSON or has the wrong shape is removed and reads as null', ...);
test('a stored body the schema rejects reads as config null (default applies), checkedAt kept', ...);
test('a store whose set throws still resolves', ...);
test('fast-check: any fetch outcome × any stored blob → resolves to a RemoteConfigSchema-valid value', ...); // Review Focus 2
// rec(t, f) = { checkedAt: t, failure: f }
test.each([
  [null, false, true],
  [rec(NOW - HOUR + 1, null), false, false], [rec(NOW - HOUR, null), false, true],
  [rec(NOW + 1, null), false, true], // clock moved back
  [rec(NOW - 5 * MIN, null), true, true], [rec(NOW - 5 * MIN + 1, null), true, false], // blocked
  [rec(NOW - 5 * MIN, 'network'), false, true], [rec(NOW - 5 * MIN + 1, 'network'), false, false], // R7
  [rec(NOW - 5 * MIN, 'response'), false, false], [rec(NOW - HOUR, 'response'), false, true],
])('isRefreshDue(%j, blocked %p) at NOW is %p', ...);
// apiConfig.test.ts
test.each([['https://w.example/v1/', 'https://w.example'], ['https://w.example:8443/x?y#z', 'https://w.example:8443']])(
  'workerUrlFrom keeps only the origin of %s', ...); // D17
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/remoteConfig.test.ts __tests__/apiConfig.test.ts` → FAIL on assertions.
- [x] **Step 4: Implement** per D5, D6, D8 and D17. The timeout clears in `finally`, as `attempt` in `client.ts` does. The body is cancelled on a non-200. Nothing is logged: the app has no logging, and a URL never goes into an error.
- [x] **Step 5: Run** → PASS, then `pnpm check` → green.
- [x] **Step 6: Commit** `feat(app): load, verify and cache the remote config`.

### Task 4: `RemoteConfigProvider`, `useRemoteConfig` and the foreground refresh

**Files:**

- Create: `app/src/config/useRemoteConfig.tsx`
- Modify: `app/app/_layout.tsx` (provider only; the gate comes in Task 6)
- Test: `app/__tests__/remoteConfigProvider.test.tsx`

**Interfaces:**

- Consumes: `useApiDeps`, `useQueryClient`, `readCachedConfig`, `isRefreshDue`, `loadRemoteConfig`, `isUpdateRequired`.
- Produces: `RemoteConfigContext` (default `DEFAULT_REMOTE_CONFIG`); `RemoteConfigProvider({ children, publicKey = CONFIG_PUBLIC_KEY, appVersion = APP_VERSION })`; `useRemoteConfig(): RemoteConfig`.

- [x] **Step 1: Stub** a provider that always supplies `DEFAULT_REMOTE_CONFIG` and never fetches.
- [x] **Step 2: Write the failing tests.** Wrap the hook in `QueryClientProvider`, `ApiDepsContext.Provider` with `makeDeps` (a mutable `now`) and the provider. Drive `AppState` with the `jest.spyOn(AppState, 'addEventListener')` pattern from `api.test.ts`.

```ts
test('outside any provider, useRemoteConfig is the bundled default', ...);
test('the first render already has the cached config (no flash), before any fetch resolves', ...);
test('the mount check is not started during render: no fetch until the idle callback runs (R13)', ...); // requestIdleCallback mocked
test('mount with no record fetches once; a second mount inside the hour does not', ...);
test('after a network failure, a foreground 5 min later fetches again (R7)', ...);
test('a foreground after an hour fetches, and a new signed config reaches the hook', ...);
test('two foregrounds at once make one fetch', ...); // single flight
test('blocked: a foreground 5 min later fetches, a signed 1.0.0 config unblocks; inside 5 min nothing is fetched', ...); // Review Focus 3
test('a dataPath change invalidates ["stations"]; an identical config does not', ...); // spy on invalidateQueries
test('the listener is removed on unmount', ...);
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/remoteConfigProvider.test.tsx` → FAIL on assertions.
- [x] **Step 4: Implement** per D8 and D9. Keep the config in `useState`, and replace it only when the new config's `JSON.stringify` differs, so consumers do not re-render on every check. The deps are `{ ...useApiDeps(), publicKey }`, built in a `useMemo`. In `_layout.tsx`, wrap the existing tree in `RemoteConfigProvider` inside `ApiProviders`.
- [x] **Step 5: Run** → PASS; `pnpm check` → green (the `tabs` test renders the real layout with `workerUrl` null, so it makes no request).
- [x] **Step 6: Commit** `feat(app): remote config provider with hourly foreground refresh`.

### Task 5: The data path in `useAllStations`

**Files:**

- Modify: `app/src/api/stations.ts`, `app/src/api/queries.ts`
- Test: `app/__tests__/api.test.ts` (extend; existing tests untouched)

**Interfaces:**

- Produces: `fetchProxyStations(deps: ApiDeps, previous?: StationsResult): Promise<StationsResult>` (D16). `useAllStations()` is unchanged in signature, return type, key, stale time and gc time (D15).

- [x] **Step 1: Stub** `fetchProxyStations` → throws `new Error('not implemented')`. `useAllStations` does not yet read the config.
- [x] **Step 2: Write the failing tests.**

```ts
test('fetchProxyStations reads `${WORKER}/v1/feeds/latest` unsigned and returns its stations', ...);
test('a provider missing from the proxy response is in failed and keeps its previous stations', ...);
test('a proxy response with no station from any provider throws ApiError 0 "invalid feed" (R12)', ...);
test('fetchProxyStations with a bad envelope throws ApiError 0 "invalid feed"', ...);
test("dataPath 'proxy' makes useAllStations call the worker URL and no OAQ or handshake URL", ...); // Review Focus 5
test("dataPath 'proxy' with the worker down: the query errors, no OAQ URL is fetched, cached data stays", ...);
test("dataPath 'proxy' with workerUrl null uses the five direct feeds", ...);
test("dataPath 'direct' (the default) is unchanged", ...); // the five feeds, as before
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/api.test.ts` → the new tests FAIL on assertions, and the old ones pass.
- [x] **Step 4: Implement** per D15 and D16.
- [x] **Step 5: Run** → PASS; `pnpm check` → green.
- [x] **Step 6: Commit** `feat(app): proxy data path from remote config`.

### Task 6: The update gate and the maintenance banner

**Files:**

- Create: `app/src/components/UpdateRequired.tsx`, `app/src/components/MaintenanceBanner.tsx`
- Modify: `app/src/components/Screen.tsx`, `app/app/_layout.tsx`, `app/src/i18n/en.json`
- Test: `app/__tests__/updateRequired.test.tsx`, `app/__tests__/screen.test.tsx` (extend), `app/__tests__/layoutGate.test.tsx`

**Interfaces:**

- Produces: `PLAY_MARKET_URL`, `PLAY_STORE_URL`; `storeLinks(os: typeof Platform.OS): readonly string[]` (D13, as amended by the first code review; it replaced `storeUrl`); `UpdateRequiredScreen()`; `MaintenanceBanner()` (D14). New `en.json` keys:
  - `updateRequired.title`: "Please update AirTruth";
  - `updateRequired.body`: "This version of AirTruth is no longer supported. Update it to keep getting air quality readings.";
  - `updateRequired.openStore`: "Open Google Play";
  - `updateRequired.noStore`: "Update AirTruth from the store you installed it from.";
  - `maintenance.label`: "Service notice";
  - `maintenance.a11y`: "Service notice: {{message}}" (the banner's accessibility label).

- [x] **Step 1: Stub** both components → `null`, and `storeUrl` → `null`.
- [x] **Step 2: Write the failing tests.**

```ts
test("storeUrl('android') is the Play listing for in.ayeriq.airtruth; storeUrl('ios') is null", ...);
test('the update screen shows the title as a header, the body, and a button that opens the Play URL', ...); // Linking.openURL spied
test('a rejected openURL does not throw', ...);
test('with no store URL the button is absent and the noStore line shows', ...); // Platform.OS mocked to 'ios'
test('Screen shows the maintenance message with its label and an alert role', ...); // RemoteConfigContext value
test('Screen shows no banner when maintenanceMessage is null', ...);
// layoutGate.test.tsx: jest.mock('../src/api/config', …) sets WORKER_URL to 'https://w.example', because a null worker
// URL ignores the cache (D5, R11); global fetch is mocked to reject, and the blob's fresh checkedAt means no check is due anyway.
// storage.set('remoteConfig', JSON.stringify({ body: JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, minAppVersion: '9.0.0' }), checkedAt: Date.now(), failure: null }))
test('the real root layout with a cached minAppVersion 9.0.0 shows only the update screen', ...); // renderRouter('./app'); no tab buttons
test('a deep link to /places still shows the update screen', ...); // initialUrl '/places'
test('minAppVersion 1.0.0 shows the tabs', ...);
// afterEach: storage.remove('remoteConfig')
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/updateRequired.test.tsx __tests__/screen.test.tsx __tests__/layoutGate.test.tsx` → FAIL on assertions.
- [x] **Step 4: Implement** per D12–D14. The root layout splits into `RootLayout` (providers) and an inner `Root`, which reads `useRemoteConfig()` and `useTheme()` and renders either `UpdateRequiredScreen` or `Stack`, both inside `ThemeProvider` with the status bar. The update screen uses `Screen` without the banner (`Screen` takes `banner?: boolean`, default `true`). It has no fixed heights, and its button has `accessibilityRole="button"` and a label.
- [x] **Step 5: Run** → PASS; `pnpm check` → green.
- [x] **Step 6: Commit** `feat(app): minimum version gate and maintenance banner`.

### Task 7: Device check, iOS bundle, docs sync, PR

**Files:**

- Modify: `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`, `docs/superpowers/plans/2026-10-25-task-9b-worker-hardening.md` (one dated note on D7), `docs/superpowers/specs/2026-10-22-airtruth-design.md` (only if a sentence there is now wrong), `docs/api/worker-v1.md`, `docs/governance/accepted-risks.md`, `docs/tech/2026-10-22-airtruth-production-readiness.md` (only if its A1/A3/A4 text is now wrong), this plan (ticks)

- [x] **Step 1: iOS and Android bundles.** Run `EXPO_OFFLINE=1 pnpm exec expo export --platform ios` and `--platform android` into a scratch directory → both succeed (P2 covered Android only). Do not commit the output.
- [x] **Step 2: Device check (D18).** No phone was attached when the PR opened; the check ran later on 26 October (results below). Run it on the existing development build. No rebuild is needed, because noble is JavaScript. Use adb, `expo start --dev-client` and `REACT_NATIVE_PACKAGER_HOSTNAME` (device-testing notes). Check:
  - the tabs render, and no maintenance banner shows (bundled default, `workerUrl` null);
  - an **uncommitted** probe, called once from the root layout, runs:
    - `base64UrlBytes` on an 86-character signature and the 43-character app key (Hermes' `atob` with padding, R6);
    - `verifyConfigSignature` on the RFC 8032 vector, on a fresh signature and on a tampered one;
    - one `fetch` of a URL that carries `?t=` (R5);
    - under `expo/fetch`, which Expo SDK 58 installs as the global fetch: a refused response's `body.cancel()` resolving, and a body aborted mid-download reading as a network failure (second code review, M9).

    It logs the results and the time in milliseconds. Expected: both decodes non-null, then `true`, `true`, `false`. Record the time on the PR or on #18. Over 200 ms per check would be worth an issue, not a blocker, since the check runs at most hourly and off the startup path (D9). Remove the probe and confirm `git status` is clean.

  **Done 26 October 2026** on the OnePlus EB2101 (Android 13) dev build, at `8008d4c`, with Metro over USB tethering. Nothing from the run is committed: `git status` was clean afterwards.
  - Bundled default (no `workerUrl`): the tabs render, no banner.
  - Probe: both decodes non-null (64 and 32 bytes); RFC 8032 vector `true`, fresh `true`, tampered `false`. The first check takes about 141 ms (noble's first-use setup), later ones 13 to 14 ms. The `?t=` fetch returns 200.
  - `expo/fetch` on Android behaves differently from the plan's expectation. `fetch()` resolves only once the whole body has arrived (a body that ends at 3000 ms resolved at 3078 ms). So the `Content-Length` pre-check and `body.cancel()` save no download on Android; `body.cancel()` resolves at once, and the 10 s timeout is what bounds the download (D4). An abort while the body is still arriving rejects `fetch()` itself ("Fetch request has been canceled"), which `fetchVerified` already reads as `network`. A connection cut mid-body resolves with status 200 and the truncated text, with no error. That reaches the signature check and is refused as `response` (hourly retry), not `network` (5-minute retry). It is safe, since nothing unverified applies, but the comment on `res.text()` ("aborted or cut off mid-body") does not hold on Android.
  - End to end, against a local `wrangler dev` (keyless OAQ handshake, a throwaway key pair in an ignored `.dev.vars`), with uncommitted edits: `extra.workerUrl` set to the PC's address over `http` (so `workerUrlFrom` temporarily accepted `http:`), the throwaway public key in `extra.configPublicKey`, and refresh intervals cut to 20 s and 10 s. Each change in D1 was picked up on the next foreground once due, with one `/v1/config` request per check:
    - a maintenance message shows the "Service notice" banner above the title;
    - `minAppVersion` 9.0.0 replaces the navigator with the update screen; a deep link to `airtruth://about` stays on it; "Open Google Play" opens the Play Store; a cold start with the worker down stays blocked from the cache, and MMKV records `failure: "network"` with the 9.0.0 body kept;
    - `minAppVersion` back to 1.0.0 brings the tabs back on the short blocked interval;
    - `dataPath: "proxy"` refetches the stations from `/v1/feeds/latest` (1508 stations, `failed` empty), and `direct` refetches from OAQ with no worker request (D13, D15);
    - a blocking config signed with a different key is refused: the config stays at 1.0.0 with no banner, and MMKV records `failure: "response"` with the last good body kept.
  - Not run on the device: the proxy path failing with no fallback to direct (D15), which the Jest tests cover.
- [x] **Step 3: Docs sync.**
  - Master plan § Task 11b: the Files list (no `defaults.ts`, no `update-required.tsx` route; `useRemoteConfig.tsx`, `verify.ts`, `UpdateRequired.tsx`); the Interfaces `loadRemoteConfig(deps)`, D2 (noble only), D5–D9, `isUpdateRequired` and `compareVersions` in `@airtruth/aqi` (D10), D12, D13, D15 (no fallback to direct), D16 (`parseProxyFeed`); the "Consumes `fetchJson`" line limited to the proxy feed (P6); Step 4's manual staging check moved to Task 22 (D18).
  - Master plan § Task 11b: also the D15 scope (only `useAllStations`; Trend and attribution stay direct, #74).
  - Master plan § Task 13: on the proxy path, `failed` means "absent from the response", so `failedProviders` (Task 13's name for `partial`) reads "no data from X" (D16, R17).
  - Master plan § Task 17: `useLast24h` stays direct on the proxy path until #74.
  - Master plan § Task 16: `resolveEngine(settings.mapEngine ?? config.defaultMapEngine)` (D20), and `app.config.ts` keeps `extra.configPublicKey`.
  - Master plan § Task 22 step 0: add "with the staging URL in `extra.workerUrl` of the `preview` profile, set `minAppVersion` to `9.0.0`, confirm the block screen within 5 minutes of a foreground, set it back, and confirm the tabs return (Task 11b D18); and run the Task 11b D18 device probe if it is still pending".
  - Master plan § Task 24: in `threat-model.md`, the replay row (D19) next to the compromised-worker risk; in `secret-rotation.md`, the config key rule (R10: ship the new public key in a release first, keep signing with the old key until `minAppVersion` passes that release).
  - The Task 9b plan, D7: a dated note that the proxy body is parsed with `parseProxyFeed`, not `FeedSchema` (P7).
  - `docs/api/worker-v1.md`:
    - § Updating the remote config: phones check at most hourly when they come to the foreground, every 5 minutes while blocked or after a network failure, with a `?t=` cache-busting query. So `max-age` no longer sets the delay.
    - § `/v1/config`: the body is at most `CONFIG_MAX_BYTES` (8,192 bytes; larger is 503) with at most 32 flags; it keeps `version: 1` for the life of `/v1`, and a new shape goes to `/v2/config` (R9).
    - § `/v1/feeds/latest`: the app parses it with `parseProxyFeed` and treats an absent provider as "no data from it" (R17).
  - `docs/governance/accepted-risks.md` per D19: remove the A3 row; add the replay, A1-partial (#74) and key-rotation rows.
  - The spec §11 Remote config and Feed proxy bullets, and the readiness doc's A1 row, only where a sentence is now wrong (A1: the proxy covers the station feeds; #74 covers the rest).
  - #73: tick the `workerUrlFrom` item, citing this PR.
- [x] **Step 4: Run** `pnpm format`, then `pnpm check` → green.
- [x] **Step 5: Commit** `docs(docs): sync plan and docs for remote config`, and push. Opening the PR is a separate, later step. The PR is opened only after two code-review passes (coordinator, 26 October). Title: `feat(app): remote config with kill switches, minimum version gate, proxy data path`. The body has `Closes #18`; A3 and A4 closed; A1 partly closed (#74); the merge points with Task 13; and the pending D18 device check, with the note that the verify timing on Hermes is not yet measured. Write the body to a file and pass it with `gh pr create --body-file`.

## Fable review of this plan (26 October 2026)

Every finding, R1 to R17, was applied. Where each landed:

- **R1:** P10, D11, Task 2.
- **R2:** P11 and the Tech Stack.
- **R3:** D4 and Task 1.
- **R4:** D15, D19, #74 and Task 7.
- **R5:** P8, D5 and Task 3.
- **R6:** D4 and the Task 7 probe.
- **R7:** D6, D8, Task 3 and Task 4.
- **R8:** "Merge points with Task 13" and D16.
- **R9, R10:** D19 and Task 7.
- **R11:** D5, D9, Task 3 and Task 6.
- **R12:** D16 and Task 5.
- **R13:** D9 and P12. The coordinator ruled to keep the verify off the startup path. `InteractionManager` is removed in RN 0.88, so the deferral uses `requestIdleCallback`. The timing is unmeasured.
- **R14:** Task 2 Step 2.
- **R15:** D4 and Task 3.
- **R16:** Global Constraints. The coordinator ruled that the trailer for this session's commits stays `Claude Opus 5.5`.
- **R17:** Task 7.

## Execution notes (26 October 2026)

Built test-first in this worktree, one commit per task. Each new test was seen failing on an assertion before its code was written. The positive signature tests in Task 2 were the exception: they pass against the stub, as Task 2 Step 2 says. The differences from the text above:

- **Task 1.** The aqi test keeps its literal `DEFAULT` object and asserts `DEFAULT_REMOTE_CONFIG` equals it, instead of replacing the literal with the export. An independent literal is the stronger check.
- **Task 2.**
  - `app/test/configFakes.ts` signs with Jest's global `crypto.subtle`, not `node:crypto`: the app has no Node types, and the Jest environment provides WebCrypto.
  - The `expo-constants` mock builds its default export with `Object.create` over the real prototype, so the module's getters survive.
- **Task 3.** `readCachedConfig` also returns `body`, so that a failed attempt can write the last good body back unchanged. A `test.each` callback with a third named parameter makes Jest pass a `done` callback, so that table destructures rest arguments instead.
- **Task 4.** RNTL 14's `unmount` is async. Not awaiting it left overlapping `act` scopes that broke later tests in the file.
- **Task 5.** The proxy tests live in a new `app/__tests__/apiProxy.test.ts`, which leaves `api.test.ts` untouched.
- **Task 7 step 1.** `EXPO_OFFLINE=1 expo export` for iOS and Android each produced a 3.9 MB Hermes bundle that contains noble and the new strings.
- **Task 7 step 2.** The device check ran on 26 October; see that step for the results and the `expo/fetch` findings.

## First code review (Fable, 26 October 2026)

Every finding was applied. For bugs and test gaps, the test came first and was seen failing on the old code, unless the outcome below says otherwise.

- **I1:** the dataPath switch refetched on the old path. An end-to-end test renders `RemoteConfigProvider` and `useAllStations` over one fake network, then switches to a signed proxy config. It failed on the old code, still getting `direct-cpcb`. The invalidation now runs in an effect keyed on `config.dataPath` (coordinator ruling; D15 amended).
- **I2:** the context value is `{ config, updateRequired }`, and `Root` reads `useUpdateRequired()` (D9 amended).
- **M3:** the signature header is checked before the body is read, and the body is cancelled on refusal.
- **M4:** the body is encoded once; `verifyConfigSignature` takes bytes or a string.
- **M5:** `readCachedRecord` serves the refresh rule without parsing the body. A provider test spies on `RemoteConfigSchema.safeParse`.
- **M6:** `requestIdleCallback` gets `{ timeout: 5000 }`, and the cancel is guarded.
- **M7:** coordinator ruling, Android only: `market://details?id=in.ayeriq.airtruth`, then https (D13 amended).
- **M8:** the mid-stream body error test passed on the existing code, because that path was already `network`. A mutation of that line to `refused` made the test fail, so it does guard the behaviour.
- **M9:** the reviewer's `Object.defineProperty` on the real object is not possible: expo-constants defines `expoConfig` as a non-configurable getter, and the redefine throws `Cannot redefine property`. The mock is now an object whose prototype is the real one, with only `expoConfig` of its own. So the real getters stay lazy, which was the point of the finding. A `jestSetup` pin of this failed on the old `Object.assign` mock.
  - The coordinator's guard is in place: provider tests use `TestRemoteConfigProvider`, which makes the test key a required prop. A `jestSetup` test pins that a test-signed config fails under the default key.
- **M10:** D15, D9 and D13 are amended here, along with the master plan's Task 11b text. Task 7 Step 5 is ticked. The master plan now says that this plan carries the ticks.
- **N11:** `compareVersions` loops over a tuple. **N12:** a shared `collectStations`. **N13:** one grouping pass. **N14:** the type is `CacheRecord`. **N15:** one `safeParse` per read. **N16:** `typeof Platform.OS`. **N17:** a shared `fakeIdleCallbacks` with `restore`. **N18:** a comment on `accessibilityLiveRegion`.

Gotchas found on the way:

- RNTL 14's `fireEvent` is async and must be awaited.
- jest-expo already mocks `Linking.openURL`, so `jest.spyOn` returns that mock, and its calls carry over between tests unless they are cleared.

## Second code review (Opus, 26 October 2026)

Fable's usage limit was reached, so a fresh Opus reviewer did this pass. It found nothing Critical or Important; every Minor and Nit was fixed. For each test gap, the new test was run with the reviewer's mutation applied (it failed) and with the mutation reverted (it passed).

- **M1:** `remoteConfigSwitch` leaked a 24-hour gc timer, because `client.clear()` ran before the hook unmounted. It now unmounts first, and the file exits cleanly when run alone.
- **M2:** a cold start with a cached proxy config and the same signed config makes no invalidation. Mutation: `useRef('direct')`.
- **M3:** a change to the maintenance message or flags alone makes no invalidation. Mutation: the effect keyed on the whole config.
- **M4:** the switch test goes proxy → direct as well, and sees the five OAQ feeds and no worker URL. Mutation: an early return for `direct`.
- **M5:** a signed body served with 500 or 206 is refused. Mutation: the status check removed.
- **M6:** a signed body of fewer than 8,192 UTF-16 units but more than 8,192 UTF-8 bytes (`'é'` padding) is refused. Mutation: the byte check removed.
- **M7:** the identity-point key with signature R = identity, S = 0 never verifies. Mutation: `zip215: true`.
- **M8:** coordinator ruling, no key changes.
  - The accepted-risks replay row now states the true worst case: any body ever signed, including a higher `minAppVersion`, for as long as the man-in-the-middle holds the connection.
  - D18, D19 and master plan Task 22 step 0 now say: staging signs with its own key pair, and `preview` builds carry the staging public key (which needs `app.config.ts`, Task 16). So the `9.0.0` check never produces a production-valid blocking body.
- **M9:** the premise "React Native's fetch passes no cache option" was wrong. Expo SDK 58 replaces the global fetch with `expo/fetch`. The comment in `remote.ts`, P8 and the master plan text are corrected. The `?t=` buster stands. The D18 probe list gains `body.cancel()` and a mid-body abort under `expo/fetch`.
- **N10:** the parseFeed and fetchProxyStations doc comments are back above their own functions.
- **N11:** the mounted ref is removed; `setConfig` after unmount is a no-op.
- **N12:** Task 6's interfaces name `storeLinks`, and the file structure and the en.json list include `maintenance.a11y`. The master plan's test list includes `remoteConfigSwitch`.
- **N13:** `jest.setup.js` says why it reads app.json. A `jestSetup` test fails as soon as an `app.config` file exists; it was checked with a temporary `app.config.ts`.
- **N14:** a `Content-Length` over `CONFIG_MAX_BYTES` is refused, and the body cancelled, before `res.text()`. A missing or malformed header falls back to the check after reading.

## CI on PR #78

The first CI run failed twice, and both were fixed in `71f101e`:

- **The `ci` job.** One provider test failed on the runner, because `settle()` waited only a single tick and a WebCrypto signature can resolve later than that. `settle()` now waits for every fetch answer, then for the verify and setState turns. With a 30 ms delay injected into the signer, the suite still passes.
- **The `codeql` gate.** It flagged `js/incomplete-sanitization` on six test lines that padded a JSON body with `.replace('{', …)`. An `afterBrace` helper builds those bodies with `slice` instead.

The second run was green.
