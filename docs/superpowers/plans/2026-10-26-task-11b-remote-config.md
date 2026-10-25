# Task 11b: Remote config, kill switches, minimum version, data path — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app half of remote config. The app fetches `GET /v1/config`, checks its Ed25519 signature and validates it with `RemoteConfigSchema`. It keeps the last good config in MMKV, and falls back to the bundled default when it has none. It blocks itself with a "Please update AirTruth" screen when it is older than `minAppVersion`. It shows the maintenance message on every screen. It switches `useAllStations` between the five direct OAQ feeds and the worker's `/v1/feeds/latest`. The app keeps working from a cached config, or the bundled default, when the worker is unreachable or not yet deployed.

**Architecture:** The shared, pure parts go in `@airtruth/aqi`, so the app and the worker cannot drift: the bundled default config (`DEFAULT_REMOTE_CONFIG`), the version compare (`compareVersions`, `isUpdateRequired`) and the proxy feed parser (`ProxyFeedSchema`, `parseProxyFeed`). In the app, `app/src/config/verify.ts` checks the signature with `@noble/ed25519`. `remote.ts` holds `loadRemoteConfig(deps)`, which never throws, and the MMKV cache under key `remoteConfig`. `useRemoteConfig.tsx` holds a React context whose provider starts synchronously from the cache. It refreshes on mount and on every return to the foreground, at most once an hour (every 5 minutes while the app is blocked). The root layout renders the update screen in place of the whole navigator when the app is too old. `Screen` renders the maintenance banner. `useAllStations` keeps its signature, return shape and query key, and only its `queryFn` reads `dataPath`.

**Tech Stack:** Expo SDK 58 (RN 0.88, React 19.3, Hermes), TypeScript 5.9, zod 4, TanStack Query 5, MMKV 4. Two new app dependencies, both pure JavaScript, so the existing development build keeps working and no `eas build` is needed:

- `@noble/ed25519` 3.2.0, exact (MIT, zero dependencies, ESM only, published 27 August 2026);
- `@noble/hashes` 2.4.0, exact (MIT, ESM only, published 27 August 2026), for the synchronous SHA-512 that noble needs on Hermes.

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
8. **P8: HTTP caching.** `/v1/config` sends `Cache-Control: public, max-age=3600`. iOS's `NSURLCache` honours that by default, so an hourly check could get an hour-old cached copy. A blocked user would then wait up to two hours after a fix. The app fetches with `cache: 'no-store'` (D5); its own throttle is the cache.
9. **P9: no staging worker exists.** Task 22 step 0 has not run, `wrangler` is not logged in, and `app.json` has no `extra.workerUrl`. So the master plan's manual step ("set `minAppVersion` to 9.0.0 on the staging worker") cannot run in this PR (D18).

## Decisions

The owner delegated every decision for this task on 26 October 2026. Each row below took the recommended option.

| #   | Question | Decision |
| --- | -------- | -------- |
| D1  | Ed25519 library | D1 — recommended option taken; owner delegated decisions on 26 October 2026. `@noble/ed25519` 3.2.0 and `@noble/hashes` 2.4.0, both pinned exactly, because they sit on the trust path. Both are MIT, pure JS and audited in earlier major versions. Setup, done once in `verify.ts`: `ed.hashes.sha512 = sha512`, then the synchronous `ed.verify(sig, msg, key, { zip215: false })`. `zip215: false` selects strict RFC 8032 rules, which is what WebCrypto in workerd uses to sign, so nothing the worker could not have produced is accepted. No `react-native-get-random-values`: verification draws no randomness (P5). Dependabot proposes updates as usual. |
| D2  | One verification path | D2 — recommended option taken; owner delegated decisions on 26 October 2026. noble only, on every platform and in tests. There is no `crypto.subtle` branch, because it would run only under Jest (P4). This changes the master plan's "`crypto.subtle.verify` where available and `@noble/ed25519` otherwise" (docs sync, Task 7). The tests sign with Node's WebCrypto (`node:crypto` `webcrypto.subtle.sign('Ed25519', …)`), so they prove the real pairing of a WebCrypto signer and a noble verifier. They also check RFC 8032 §7.1 TEST 1 as a fixed known-answer vector. |
| D3  | Jest transform | D3 — recommended option taken; owner delegated decisions on 26 October 2026. `app/jest.config.js` reads `require('jest-expo/jest-preset').transformIgnorePatterns`, adds `@noble` to the first entry's allowlist and keeps the other entries (P1). A comment cites P1. A `jestSetup` test pins it: `@noble/ed25519` imports under Jest. |
| D4  | What bytes are verified | D4 — recommended option taken; owner delegated decisions on 26 October 2026. The worker signs `new TextEncoder().encode(body)` and serves `body` byte for byte. The app reads `await res.text()` and verifies `new TextEncoder().encode(text)` (Hermes has `TextEncoder`). That is the exact response when it is valid UTF-8. If it were not, decoding would change the bytes and the check would fail, so it fails closed. It verifies exactly the string that is then parsed. Limits checked before verifying: the body is at most 8 KB (`CONFIG_MAX_BYTES = 8192`; the largest valid config is about 1.5 KB); the header matches `^[A-Za-z0-9_-]{86}$` (64 bytes, unpadded base64url); the public key matches `^[A-Za-z0-9_-]{43}$` (32 bytes). Decoding uses `atob` after mapping `-_` to `+/` (Hermes has `atob`). `verifyConfigSignature(body, signature, publicKey): boolean` never throws (P3). |
| D5  | `loadRemoteConfig` contract | D5 — recommended option taken; owner delegated decisions on 26 October 2026. `loadRemoteConfig(deps: ConfigDeps): Promise<RemoteConfig>`, where `ConfigDeps = Pick<ApiDeps, 'fetch' \| 'store' \| 'now' \| 'workerUrl'> & { publicKey: string \| null }`. The deps are a parameter, unlike the master plan's no-argument form (CLAUDE.md: I/O passed in).<br>• `workerUrl === null`: no network at all. It returns the cached config, else `DEFAULT_REMOTE_CONFIG`, and writes nothing. This is the state until Task 22 adds a URL.<br>• Otherwise one `GET ${workerUrl}/v1/config` with `{ cache: 'no-store', signal }` (P8) and a 10 s timeout (`CONFIG_TIMEOUT_MS`), with no retries and outside the `RetryBudget`. The next due check is the retry.<br>• A config is accepted only when all of these hold: status 200; an `X-Config-Signature` header; a body within the D4 limits; a signature that verifies against `publicKey` (null or malformed never verifies); JSON that parses; and a body that passes `RemoteConfigSchema`. Then the cache is written (D6) and the parsed config returned.<br>• Anything else, including a thrown fetch, an abort or a storage error, returns the cached config, else the default, and records the attempt time (D8). The whole body sits in one `try`, and the function never rejects. |
| D6  | Cache blob | D6 — recommended option taken; owner delegated decisions on 26 October 2026. MMKV key `remoteConfig` holds `{"body": <verified body text> \| null, "checkedAt": <epoch ms of the last attempt>}`, validated on read with an app-local zod schema. `readCachedConfig(store): { config: RemoteConfig \| null; checkedAt: number } \| null` parses `body` with `RemoteConfigSchema`. A body the current schema rejects (from an older app) gives `config: null`, so the default applies. A blob that is not JSON or has the wrong shape is removed and reads as `null`. The cache is not re-verified on read: MMKV is app-private, and a rooted device is outside the threat model. Only a verified body is ever written. A failed attempt writes `{ body: <previous body>, checkedAt }`, so it never drops the last good config. |
| D7  | Bundled default | D7 — recommended option taken; owner delegated decisions on 26 October 2026. `DEFAULT_REMOTE_CONFIG: RemoteConfig` (frozen) lives in `@airtruth/aqi` `config.ts`, equal to the `0001_init.sql` seed. The app imports it from `@airtruth/aqi`, so there is no `app/src/config/defaults.ts` (a re-export file with one line would add nothing). Proof: a worker test asserts that `JSON.parse` of the migrated `meta.config` row `toEqual(DEFAULT_REMOTE_CONFIG)`, and an aqi test asserts that the default parses unchanged. The existing aqi test's local `DEFAULT` constant is replaced by the export. |
| D8  | Refresh cadence | D8 — recommended option taken; owner delegated decisions on 26 October 2026. `isRefreshDue(checkedAt: number \| null, now: number, blocked: boolean): boolean`. It is true when there is no record, when `now - checkedAt >= CONFIG_REFRESH_MS` (1 h), when `checkedAt > now` (the clock moved back; Task 11 #73 shows how a wrong clock otherwise wedges things), or when `blocked` and `now - checkedAt >= BLOCKED_REFRESH_MS` (5 min). The provider checks on mount and on every `AppState` change to `active`, with one fetch at a time (a ref holds the in-flight promise). Failed attempts count, so a worker answering 503 is asked at most hourly per phone, not on every open (#70's log-volume note). The faster blocked rate lets users recover within minutes if the owner sets `minAppVersion` too high by mistake. A cold start inside the hour makes no request. |
| D9  | Where the config state lives | D9 — recommended option taken; owner delegated decisions on 26 October 2026. A React context. `RemoteConfigProvider({ children, publicKey?, appVersion? })` sits inside `ApiProviders`, because it needs `useApiDeps()` and `useQueryClient()`. Its state starts synchronously as `readCachedConfig(store)?.config ?? DEFAULT_REMOTE_CONFIG`, so the gate is decided on the first frame with no flash of the tabs. `useRemoteConfig(): RemoteConfig` reads the context. The context's default value is `DEFAULT_REMOTE_CONFIG`, so `Screen`, `useAllStations` and every existing test work without the provider. Not TanStack Query, because the query cache is persisted under `queryCache`, which would store the config twice under a 24-hour buster, and its staleness uses its own clock. Not Zustand: this is one value with one writer. The props default to `CONFIG_PUBLIC_KEY` and `APP_VERSION`, and tests pass their own. |
| D10 | Version compare | D10 — recommended option taken; owner delegated decisions on 26 October 2026. In `@airtruth/aqi` `config.ts`, beside the schema whose `minAppVersion` format it reads, so Vitest and fast-check cover it. `compareVersions(a, b): -1 \| 0 \| 1 \| null` takes strict `x.y.z` decimal strings and returns `null` when either is not one. It compares each part as a digit string, leading zeros stripped, by length and then lexically. So `1.10.0 > 1.9.0`, and 20-digit parts lose no precision (no `Number`). `isUpdateRequired(current: string \| null, min: string): boolean` is `compareVersions(current, min) === -1`. A null or unparsable `current` (for example a `1.0.0-beta` dev build) never blocks, because blocking is the one harmful action. The master plan placed this function in the app; it moves to the shared package (docs sync). |
| D11 | App version source | D11 — recommended option taken; owner delegated decisions on 26 October 2026. `APP_VERSION: string \| null = Constants.expoConfig?.version ?? null`, exported from `app/src/platform/constants.ts`. There is no `expo-application`, which is a native module and would need a new build. Task 22 sets `runtimeVersion: { policy: 'appVersion' }`, so an EAS Update only reaches a binary with the same version, and the manifest's version is the native one. |
| D12 | The gate | D12 — recommended option taken; owner delegated decisions on 26 October 2026. When `isUpdateRequired(appVersion, config.minAppVersion)`, the root layout renders `<UpdateRequiredScreen />` in place of `<Stack />`, inside the same `ThemeProvider` and status bar. So no deep link, no back gesture and no route that a later task adds can get past it. There is no `/update-required` route file. A route would still need every other route guarded (`Stack.Protected` covers only the screens declared inside it, and Tasks 15 and 18 add routes). The component is `app/src/components/UpdateRequired.tsx`. The provider stays mounted above the gate and keeps refreshing (D8), so a lowered `minAppVersion` unblocks the app on the next foreground. |
| D13 | Store link | D13 — recommended option taken; owner delegated decisions on 26 October 2026. `storeUrl(os: string): string \| null` returns `https://play.google.com/store/apps/details?id=in.ayeriq.airtruth` for `android` and `null` otherwise (iOS has no App Store id until the Apple account exists). The screen takes `Platform.OS`. With a URL it shows an "Open Google Play" button that calls React Native's `Linking.openURL`, with errors caught; not `expo-linking`, which would need a platform wrapper. Without one it shows "Update AirTruth from the store you installed it from." Both paths ship in this PR (app rule on `Platform.OS`). Task 22 or 1.1 fills in the iOS URL. |
| D14 | Maintenance banner | D14 — recommended option taken; owner delegated decisions on 26 October 2026. `MaintenanceBanner` renders nothing when `maintenanceMessage` is null. Otherwise it shows the label "Service notice" (i18n) and the message as plain `Text`, with no markup and no links. It has `accessibilityRole="alert"` and `accessibilityLabel` `"Service notice: <message>"`, and it uses neutral tokens (`surface2`, `border`, `text`), never band colours. It has no fixed height, so it wraps with large fonts. `Screen` renders it first, inside the safe area and above the title. Every tab and every later screen uses `Screen` (Task 10), so "shown on every tab" holds without each screen opting in. The message comes from the server in English and is not translated; the label is. |
| D15 | Data path in `useAllStations` | D15 — recommended option taken; owner delegated decisions on 26 October 2026. The signature, the return type `UseQueryResult<StationsResult>`, the key `['stations']`, the stale time and the gc time are all unchanged, so Task 13 is unaffected. The `queryFn` reads `useRemoteConfig().dataPath`:<br>• `'proxy'` with a worker URL → `fetchProxyStations(deps, previous)`;<br>• otherwise → `fetchAllStations(deps, previous)`.<br>A proxy failure is thrown, and TanStack keeps the old data. It does **not** fall back to direct, because the switch exists for the day OAQ asks the app to stop direct fetches, and a kill switch that undoes itself on a worker outage is no switch. `'proxy'` with `workerUrl === null` goes direct: a build without a worker cannot proxy, and it can hold a proxy config only from a cache. When `dataPath` changes, the provider calls `invalidateQueries({ queryKey: ['stations'] })`, so the next read uses the new path. The key stays the same, so the persisted stations survive the switch. |
| D16 | Proxy parsing | D16 — recommended option taken; owner delegated decisions on 26 October 2026. In `@airtruth/aqi` `station.ts`: `ProxyFeedSchema = z.looseObject({ generatedAt: z.string(), stations: z.array(z.unknown()) })` and `parseProxyFeed(json): { generatedAt; stations: Station[]; rejected: number }`. Like `parseFeed`, it checks each record with `StationSchema` and drops and counts bad ones; a bad envelope throws. `fetchProxyStations(deps, previous?)` calls `fetchJson(deps, 'feeds/latest', ProxyFeedSchema, { base: 'proxy' })` and then `parseProxyFeed`. The response has no per-provider failure list (the worker keeps a failed provider's old row, P7). So `failed` lists the providers with no station in the response, and those keep their stations from `previous`, as on the direct path. `fetchedAt` is `deps.now()`. A worker feeds test pins the contract: the `/v1/feeds/latest` body parses with `parseProxyFeed`, with `rejected: 0`. |
| D17 | #73 worker URL item | D17 — recommended option taken; owner delegated decisions on 26 October 2026. Taken here, because the config URL is built from `workerUrl`. `workerUrlFrom` returns `new URL(raw).origin` for an `https:` URL, so `https://w.example/v1/` gives `https://w.example`, not `…/v1/v1/config`. The other #73 items stay on #73. This one is ticked there when the PR merges. |
| D18 | The manual staging check | D18 — recommended option taken; owner delegated decisions on 26 October 2026. It is deferred to Task 22 step 0, the first moment a staging worker exists (P9). It is added there as a checklist line, and the PR body says so. In its place, this PR has:<br>• an integration test that renders the real root layout with a cached signed-shaped config whose `minAppVersion` is `9.0.0` and sees the block screen and no tabs;<br>• a device check on the existing development build, with an uncommitted probe that runs `verifyConfigSignature` on the RFC 8032 vector and on a fresh signature under Hermes and logs the time it took. |
| D19 | Accepted risks | D19 — recommended option taken; owner delegated decisions on 26 October 2026. Remove the A3 "app half" row from `docs/governance/accepted-risks.md`, which this PR closes. Add one row: a replayed older signed config is accepted. There is no signed timestamp (Task 9b D5); a replay needs a TLS man-in-the-middle or a hostile worker; and the worst case is an old `dataPath`, maintenance message or lower `minAppVersion`, never an unsigned value. Revisit at 1.1 together with the admin route (an `issuedAt` field, with the app rejecting anything older than its cache). The compromised-worker risk stays with Task 24's threat model, as the master plan says. |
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
- Commit types and scopes come from `commitlint.config.js`. Each commit leaves `pnpm check` green and ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (or the model of the session that writes it). On Windows, write the message to a file and use `git commit -F`.
- PR title: `feat(app): remote config with kill switches, minimum version gate, proxy data path`. The body says `Closes #18`.

## Review Focus

1. A config that is not exactly what the key signed is never applied and never cached. Test in Task 2 and Task 3: a missing header, a signature by another key, a body with one byte changed, a signature truncated or padded, a null or malformed public key, and a valid signature over a body that fails the schema. Each one gives the cached config (or the default), and `remoteConfig.body` is unchanged.
2. `loadRemoteConfig` never rejects. Test in Task 3: a fast-check property over fetch outcomes (throw, hang until the timeout, any status, any header, any body up to 20 KB) and over stored blobs (none, `'not json'`, wrong shape, valid). The promise always resolves to a value that passes `RemoteConfigSchema`.
3. A mistaken block can be undone. Test in Task 4: blocked by a cached `minAppVersion: '9.0.0'`, a foreground 5 minutes later fetches. A signed config with `1.0.0` unblocks without a restart. Inside 5 minutes, nothing is fetched.
4. The version compare is numeric and fails open. Test in Task 1: `1.10.0` is above `1.9.0`; 20-digit parts work; properties for antisymmetry, transitivity, reflexivity and "a bump of any part is required". A null or malformed `current` is never blocked.
5. The proxy switch is honoured. Test in Task 5: with `dataPath: 'proxy'`, no OAQ URL and no handshake URL is fetched, even when the worker fails. With a null `workerUrl`, the direct path is used. Existing `useAllStations` tests pass untouched.
6. The bundled default is the worker's seed. Test in Task 1 (worker): the migrated row parses `toEqual(DEFAULT_REMOTE_CONFIG)`.

## File structure

```text
packages/aqi/src/config.ts         + DEFAULT_REMOTE_CONFIG, compareVersions, isUpdateRequired
packages/aqi/src/station.ts        + ProxyFeedSchema, parseProxyFeed
packages/aqi/src/index.ts          + exports
packages/aqi/test/config.test.ts   default + version tests (fast-check)
packages/aqi/test/station.test.ts  + parseProxyFeed tests
worker/test/config.test.ts         + seed equals DEFAULT_REMOTE_CONFIG
worker/test/feeds.test.ts          + /v1/feeds/latest body parses with parseProxyFeed
app/package.json  pnpm-lock.yaml   + @noble/ed25519 3.2.0, @noble/hashes 2.4.0 (exact)
app/jest.config.js                 + @noble in transformIgnorePatterns (P1, D3)
app/src/platform/constants.ts      + APP_VERSION
app/src/api/config.ts              workerUrlFrom returns the origin (D17)
app/src/api/stations.ts            + fetchProxyStations
app/src/api/queries.ts             useAllStations picks the path (D15)
app/src/config/verify.ts           verifyConfigSignature, base64UrlBytes
app/src/config/remote.ts           CONFIG_PUBLIC_KEY, REMOTE_CONFIG_KEY, timings, ConfigDeps,
                                   readCachedConfig, isRefreshDue, loadRemoteConfig
app/src/config/useRemoteConfig.tsx RemoteConfigContext, RemoteConfigProvider, useRemoteConfig
app/src/components/UpdateRequired.tsx   UpdateRequiredScreen, storeUrl, PLAY_STORE_URL
app/src/components/MaintenanceBanner.tsx
app/src/components/Screen.tsx      renders MaintenanceBanner
app/app/_layout.tsx                RemoteConfigProvider + gate
app/src/i18n/en.json               updateRequired.*, maintenance.label
app/__tests__/{jestSetup,configVerify,remoteConfig,remoteConfigProvider,apiConfig,api,updateRequired,screen,layoutGate}.test.*
docs (Task 7)
```

---

### Task 1: Shared default, version compare and proxy parser in `@airtruth/aqi`

**Files:**

- Modify: `packages/aqi/src/config.ts`, `packages/aqi/src/station.ts`, `packages/aqi/src/index.ts`
- Test: `packages/aqi/test/config.test.ts`, `packages/aqi/test/station.test.ts`, `worker/test/config.test.ts`, `worker/test/feeds.test.ts`

**Interfaces:**

- Produces:
  - `DEFAULT_REMOTE_CONFIG: RemoteConfig`, deep-frozen: `{ version: 1, minAppVersion: '1.0.0', dataPath: 'direct', defaultMapEngine: 'google', maintenanceMessage: null, flags: {} }`;
  - `compareVersions(a: string, b: string): -1 | 0 | 1 | null` (D10);
  - `isUpdateRequired(current: string | null, min: string): boolean` (D10);
  - `ProxyFeedSchema`; `interface ParsedProxyFeed { generatedAt: string; stations: Station[]; rejected: number }`; `parseProxyFeed(json: unknown): ParsedProxyFeed` (D16).

- [ ] **Step 1: Stub** the exports: the default as `{}` cast, `compareVersions` → `0`, `isUpdateRequired` → `false`, `ProxyFeedSchema` as the real envelope, and `parseProxyFeed` → `{ generatedAt: '', stations: [], rejected: 0 }`. This way the tests fail on assertions.
- [ ] **Step 2: Write the failing tests.**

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

// station.test.ts
test('parseProxyFeed keeps valid stations of any provider and counts bad ones', ...); // cpcb + aurassure + {id: 1}
test('parseProxyFeed throws on an envelope without stations or generatedAt', ...);
test('a /v1/feeds/latest-shaped body with no stations parses to an empty list', ...);

// worker/test/config.test.ts
test('the migration seed equals DEFAULT_REMOTE_CONFIG', () =>
  expect(JSON.parse(seeded!)).toEqual(DEFAULT_REMOTE_CONFIG));
// worker/test/feeds.test.ts
test('the /v1/feeds/latest body parses with parseProxyFeed and loses no station', ...); // rejected 0, ids match the rows
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/aqi test` and `pnpm --filter @airtruth/worker exec vitest run test/config.test.ts test/feeds.test.ts`. Expected: the new tests FAIL on assertions.
- [ ] **Step 4: Implement** per D7, D10 and D16. `compareVersions` matches `/^(\d+)\.(\d+)\.(\d+)$/`, strips leading zeros (keeping one `0`), and compares by length, then lexically. Deep-freeze the default (`Object.freeze` on `flags`, then on the object).
- [ ] **Step 5: Run** both workspaces' tests → PASS, old tests too.
- [ ] **Step 6: Commit** `feat(aqi): default remote config, version gate and proxy feed parser`.

### Task 2: noble, the Jest transform and `verifyConfigSignature`

**Files:**

- Modify: `app/package.json`, `pnpm-lock.yaml`, `app/jest.config.js`
- Create: `app/src/config/verify.ts`
- Test: `app/__tests__/jestSetup.test.ts` (extend), `app/__tests__/configVerify.test.ts`

**Interfaces:**

- Produces: `verifyConfigSignature(body: string, signature: string, publicKey: string | null): boolean`; `base64UrlBytes(text: string, bytes: number): Uint8Array | null` (null unless the text is exactly the unpadded base64url form of that many bytes).

- [ ] **Step 1: Install** from `app/`: `pnpm add @noble/ed25519@3.2.0 @noble/hashes@2.4.0`, then pin both exactly (no caret). Check that `git diff` shows no `minimumReleaseAgeExclude`. Update `app/jest.config.js` per D3.
- [ ] **Step 2: Stub** `verifyConfigSignature` → `true` and `base64UrlBytes` → `new Uint8Array(bytes)`, so the rejection tests fail on assertions.
- [ ] **Step 3: Write the failing tests.** Keys come from `webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])` in `beforeAll`. Export the raw public key as base64url, and sign as `signConfig` in `worker/src/config.ts` does. No key material is committed except the public RFC 8032 vector.

```ts
test('jest transforms @noble/ed25519 (D3)', () => expect(typeof ed.verify).toBe('function')); // jestSetup.test.ts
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

- [ ] **Step 4: Run** `pnpm --filter @airtruth/app exec jest __tests__/jestSetup.test.ts __tests__/configVerify.test.ts` → FAIL on assertions.
- [ ] **Step 5: Implement** per D1, D2 and D4. `ed.hashes.sha512 = sha512` runs once, at module load. `verify(sig, new TextEncoder().encode(body), key, { zip215: false })` sits in a `try`, and a throw gives `false` (P3).
- [ ] **Step 6: Run** the same command, then `pnpm check` → green.
- [ ] **Step 7: Commit** `feat(app): Ed25519 check of the remote config signature`.

### Task 3: `loadRemoteConfig`, the cache, the refresh rule and the worker URL origin

**Files:**

- Create: `app/src/config/remote.ts`
- Modify: `app/src/api/config.ts` (D17)
- Test: `app/__tests__/remoteConfig.test.ts`, `app/__tests__/apiConfig.test.ts` (extend)

**Interfaces:**

- Consumes: `ApiDeps` and `KeyValueStore` (Task 11/12), `extra` (platform constants), `RemoteConfigSchema` and `DEFAULT_REMOTE_CONFIG`, `verifyConfigSignature`.
- Produces: `CONFIG_PUBLIC_KEY: string | null` (from `extra.configPublicKey`, a string or `null`); `REMOTE_CONFIG_KEY = 'remoteConfig'`; `CONFIG_TIMEOUT_MS = 10_000`; `CONFIG_REFRESH_MS = 3_600_000`; `BLOCKED_REFRESH_MS = 300_000`; `CONFIG_MAX_BYTES = 8192`; `type ConfigDeps`; `readCachedConfig(store)`; `isRefreshDue(checkedAt, now, blocked)`; `loadRemoteConfig(deps)` (D5, D6, D8).

- [ ] **Step 1: Stub** `loadRemoteConfig` → `DEFAULT_REMOTE_CONFIG`, `readCachedConfig` → `null`, `isRefreshDue` → `false`, and leave `workerUrlFrom` unchanged.
- [ ] **Step 2: Write the failing tests.** Use `makeDeps` from `app/test/apiFakes.ts` with `publicKey` added. A helper `signed(body, key)` returns a `Response` with the signature header, made as in Task 2.

```ts
test('workerUrl null → bundled default, no fetch, nothing written', ...);
test('workerUrl null with a cached config → the cached config, no fetch', ...);
test('a signed valid config is returned and cached with checkedAt = now', ...); // GET `${WORKER}/v1/config`, init.cache 'no-store'
test('bad signature → cached config used; cache body unchanged, checkedAt updated', ...); // Review Focus 1
test('worker down with no cache → bundled default', ...); // 'network'
test.each([503, 404, 429])('HTTP %i → cached or default', ...);
test('a hang is aborted at 10 s and falls back', ...); // fake timers, 'hang'
test('a body over 8 KB is rejected before verifying', ...);
test('signed but off-schema (dataPath "cdn") → fallback, not cached', ...);
test('signed but not JSON → fallback', ...);
test('unknown keys in a signed config are stripped, and the cache keeps the signed text', ...);
test('a stored blob that is not JSON or has the wrong shape is removed and reads as null', ...);
test('a stored body the schema rejects reads as config null (default applies), checkedAt kept', ...);
test('a store whose set throws still resolves', ...);
test('fast-check: any fetch outcome × any stored blob → resolves to a RemoteConfigSchema-valid value', ...); // Review Focus 2
test.each([
  [null, NOW, false, true], [NOW - HOUR + 1, NOW, false, false], [NOW - HOUR, NOW, false, true],
  [NOW + 1, NOW, false, true], [NOW - 5 * MIN, NOW, true, true], [NOW - 5 * MIN + 1, NOW, true, false],
])('isRefreshDue(%p, %p, blocked %p) is %p', ...);
// apiConfig.test.ts
test.each([['https://w.example/v1/', 'https://w.example'], ['https://w.example:8443/x?y#z', 'https://w.example:8443']])(
  'workerUrlFrom keeps only the origin of %s', ...); // D17
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/remoteConfig.test.ts __tests__/apiConfig.test.ts` → FAIL on assertions.
- [ ] **Step 4: Implement** per D5, D6, D8 and D17. The timeout clears in `finally`, as `attempt` in `client.ts` does. The body is cancelled on a non-200. Nothing is logged: the app has no logging, and a URL never goes into an error.
- [ ] **Step 5: Run** → PASS, then `pnpm check` → green.
- [ ] **Step 6: Commit** `feat(app): load, verify and cache the remote config`.

### Task 4: `RemoteConfigProvider`, `useRemoteConfig` and the foreground refresh

**Files:**

- Create: `app/src/config/useRemoteConfig.tsx`
- Modify: `app/src/platform/constants.ts` (`APP_VERSION`), `app/app/_layout.tsx` (provider only; the gate comes in Task 6)
- Test: `app/__tests__/remoteConfigProvider.test.tsx`

**Interfaces:**

- Consumes: `useApiDeps`, `useQueryClient`, `readCachedConfig`, `isRefreshDue`, `loadRemoteConfig`, `isUpdateRequired`.
- Produces: `RemoteConfigContext` (default `DEFAULT_REMOTE_CONFIG`); `RemoteConfigProvider({ children, publicKey = CONFIG_PUBLIC_KEY, appVersion = APP_VERSION })`; `useRemoteConfig(): RemoteConfig`; `APP_VERSION: string | null`.

- [ ] **Step 1: Stub** a provider that always supplies `DEFAULT_REMOTE_CONFIG` and never fetches.
- [ ] **Step 2: Write the failing tests.** Wrap the hook in `QueryClientProvider`, `ApiDepsContext.Provider` with `makeDeps` (a mutable `now`) and the provider. Drive `AppState` with the `jest.spyOn(AppState, 'addEventListener')` pattern from `api.test.ts`.

```ts
test('outside any provider, useRemoteConfig is the bundled default', ...);
test('the first render already has the cached config (no flash), before any fetch resolves', ...);
test('mount with no record fetches once; a second mount inside the hour does not', ...);
test('a foreground after an hour fetches, and a new signed config reaches the hook', ...);
test('two foregrounds at once make one fetch', ...); // single flight
test('blocked: a foreground 5 min later fetches, a signed 1.0.0 config unblocks; inside 5 min nothing is fetched', ...); // Review Focus 3
test('a dataPath change invalidates ["stations"]; an identical config does not', ...); // spy on invalidateQueries
test('the listener is removed on unmount', ...);
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/remoteConfigProvider.test.tsx` → FAIL on assertions.
- [ ] **Step 4: Implement** per D8 and D9. Keep the config in `useState`, and replace it only when the new config's `JSON.stringify` differs, so consumers do not re-render on every check. The deps are `{ ...useApiDeps(), publicKey }`, built in a `useMemo`. In `_layout.tsx`, wrap the existing tree in `RemoteConfigProvider` inside `ApiProviders`.
- [ ] **Step 5: Run** → PASS; `pnpm check` → green (the `tabs` test renders the real layout with `workerUrl` null, so it makes no request).
- [ ] **Step 6: Commit** `feat(app): remote config provider with hourly foreground refresh`.

### Task 5: The data path in `useAllStations`

**Files:**

- Modify: `app/src/api/stations.ts`, `app/src/api/queries.ts`
- Test: `app/__tests__/api.test.ts` (extend; existing tests untouched)

**Interfaces:**

- Produces: `fetchProxyStations(deps: ApiDeps, previous?: StationsResult): Promise<StationsResult>` (D16). `useAllStations()` is unchanged in signature, return type, key, stale time and gc time (D15).

- [ ] **Step 1: Stub** `fetchProxyStations` → throws `new Error('not implemented')`. `useAllStations` does not yet read the config.
- [ ] **Step 2: Write the failing tests.**

```ts
test('fetchProxyStations reads `${WORKER}/v1/feeds/latest` unsigned and returns its stations', ...);
test('a provider missing from the proxy response is in failed and keeps its previous stations', ...);
test('fetchProxyStations with a bad envelope throws ApiError 0 "invalid feed"', ...);
test("dataPath 'proxy' makes useAllStations call the worker URL and no OAQ or handshake URL", ...); // Review Focus 5
test("dataPath 'proxy' with the worker down: the query errors, no OAQ URL is fetched, cached data stays", ...);
test("dataPath 'proxy' with workerUrl null uses the five direct feeds", ...);
test("dataPath 'direct' (the default) is unchanged", ...); // the five feeds, as before
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/api.test.ts` → the new tests FAIL on assertions, and the old ones pass.
- [ ] **Step 4: Implement** per D15 and D16.
- [ ] **Step 5: Run** → PASS; `pnpm check` → green.
- [ ] **Step 6: Commit** `feat(app): proxy data path from remote config`.

### Task 6: The update gate and the maintenance banner

**Files:**

- Create: `app/src/components/UpdateRequired.tsx`, `app/src/components/MaintenanceBanner.tsx`
- Modify: `app/src/components/Screen.tsx`, `app/app/_layout.tsx`, `app/src/i18n/en.json`
- Test: `app/__tests__/updateRequired.test.tsx`, `app/__tests__/screen.test.tsx` (extend), `app/__tests__/layoutGate.test.tsx`

**Interfaces:**

- Produces: `PLAY_STORE_URL`; `storeUrl(os: string): string | null` (D13); `UpdateRequiredScreen()`; `MaintenanceBanner()` (D14). New `en.json` keys:
  - `updateRequired.title`: "Please update AirTruth";
  - `updateRequired.body`: "This version of AirTruth is no longer supported. Update it to keep getting air quality readings.";
  - `updateRequired.openStore`: "Open Google Play";
  - `updateRequired.noStore`: "Update AirTruth from the store you installed it from.";
  - `maintenance.label`: "Service notice".

- [ ] **Step 1: Stub** both components → `null`, and `storeUrl` → `null`.
- [ ] **Step 2: Write the failing tests.**

```ts
test("storeUrl('android') is the Play listing for in.ayeriq.airtruth; storeUrl('ios') is null", ...);
test('the update screen shows the title as a header, the body, and a button that opens the Play URL', ...); // Linking.openURL spied
test('a rejected openURL does not throw', ...);
test('with no store URL the button is absent and the noStore line shows', ...); // Platform.OS mocked to 'ios'
test('Screen shows the maintenance message with its label and an alert role', ...); // RemoteConfigContext value
test('Screen shows no banner when maintenanceMessage is null', ...);
// layoutGate.test.tsx: storage.set('remoteConfig', JSON.stringify({ body: JSON.stringify({ ...DEFAULT_REMOTE_CONFIG, minAppVersion: '9.0.0' }), checkedAt: Date.now() }))
test('the real root layout with a cached minAppVersion 9.0.0 shows only the update screen', ...); // renderRouter('./app'); no tab buttons
test('a deep link to /places still shows the update screen', ...); // initialUrl '/places'
test('minAppVersion 1.0.0 shows the tabs', ...);
// afterEach: storage.remove('remoteConfig')
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/updateRequired.test.tsx __tests__/screen.test.tsx __tests__/layoutGate.test.tsx` → FAIL on assertions.
- [ ] **Step 4: Implement** per D12–D14. The root layout splits into `RootLayout` (providers) and an inner `Root`, which reads `useRemoteConfig()` and `useTheme()` and renders either `UpdateRequiredScreen` or `Stack`, both inside `ThemeProvider` with the status bar. The update screen uses `Screen` without the banner (`Screen` takes `banner?: boolean`, default `true`). It has no fixed heights, and its button has `accessibilityRole="button"` and a label.
- [ ] **Step 5: Run** → PASS; `pnpm check` → green.
- [ ] **Step 6: Commit** `feat(app): minimum version gate and maintenance banner`.

### Task 7: Device check, iOS bundle, docs sync, PR

**Files:**

- Modify: `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`, `docs/superpowers/plans/2026-10-25-task-9b-worker-hardening.md` (one dated note on D7), `docs/superpowers/specs/2026-10-22-airtruth-design.md` (only if a sentence there is now wrong), `docs/api/worker-v1.md`, `docs/governance/accepted-risks.md`, `docs/tech/2026-10-22-airtruth-production-readiness.md` (only if its A1/A3/A4 text is now wrong), this plan (ticks)

- [ ] **Step 1: iOS and Android bundles.** Run `EXPO_OFFLINE=1 pnpm exec expo export --platform ios` and `--platform android` into a scratch directory → both succeed (P2 covered Android only). Do not commit the output.
- [ ] **Step 2: Device check (D18)** on the existing development build. No rebuild is needed, because noble is JavaScript. Use adb, `expo start --dev-client` and `REACT_NATIVE_PACKAGER_HOSTNAME` (device-testing notes). Check:
  - the tabs render, and no maintenance banner shows (bundled default, `workerUrl` null);
  - an **uncommitted** probe, called once from the root layout, runs `verifyConfigSignature` on the RFC 8032 vector, on a fresh signature and on a tampered one, and logs the results and the time in milliseconds. Expected: `true`, `true`, `false`, and the time is recorded in the PR body. Over 200 ms per check would be worth an issue, not a blocker, since it runs at most hourly. Remove the probe and confirm `git status` is clean.

  Post the outcome to the PR.
- [ ] **Step 3: Docs sync.**
  - Master plan § Task 11b: the Files list (no `defaults.ts`, no `update-required.tsx` route; `useRemoteConfig.tsx`, `verify.ts`, `UpdateRequired.tsx`); the Interfaces `loadRemoteConfig(deps)`, D2 (noble only), D5–D9, `isUpdateRequired` and `compareVersions` in `@airtruth/aqi` (D10), D12, D13, D15 (no fallback to direct), D16 (`parseProxyFeed`); the "Consumes `fetchJson`" line limited to the proxy feed (P6); Step 4's manual staging check moved to Task 22 (D18).
  - Master plan § Task 16: `resolveEngine(settings.mapEngine ?? config.defaultMapEngine)` (D20), and `app.config.ts` keeps `extra.configPublicKey`.
  - Master plan § Task 22 step 0: add "with the staging URL in `extra.workerUrl` of the `preview` profile, set `minAppVersion` to `9.0.0`, confirm the block screen within 5 minutes of a foreground, set it back, and confirm the tabs return (Task 11b D18)".
  - Master plan § Task 24 `threat-model.md`: the replay row (D19) next to the compromised-worker risk.
  - The Task 9b plan, D7: a dated note that the proxy body is parsed with `parseProxyFeed`, not `FeedSchema` (P7).
  - `docs/api/worker-v1.md` § Updating the remote config: phones check at most hourly when they come to the foreground, every 5 minutes while blocked, and fetch with `no-store`. So `max-age` no longer sets the delay.
  - `docs/governance/accepted-risks.md` per D19.
  - #73: tick the `workerUrlFrom` item, citing this PR.
- [ ] **Step 4: Run** `pnpm format`, then `pnpm check` → green.
- [ ] **Step 5: Commit** `docs(docs): sync plan and docs for remote config`. Push, and open the PR titled `feat(app): remote config with kill switches, minimum version gate, proxy data path`, with `Closes #18` and the A1, A3 and A4 closure noted. Write the body to a file and pass it with `gh pr create --body-file`. Then run the final Fable review.
