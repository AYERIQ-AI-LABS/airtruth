# Task 19: Alerts Registration in the App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app registers its alerts with the worker (`PUT`/`DELETE /v1/alerts/:installId`, Bearer secret from the keystore), keeps the registration in step with the stores, and opens Now when a push is tapped. Closes #24 and the app half of S1.

**Architecture:** Pure decisions live in `app/src/alerts/` with I/O passed in: `buildRegistration` (stores → `Registration`), `syncAlerts` (decide PUT, DELETE or nothing, then record the result), `api.ts` (two fetches). The OS sits behind `app/src/platform/` (`notifications.ts`, new `secureStore.ts`). A new persisted store, `useAlerts`, holds the sync bookkeeping. The root layout runs a hook that debounces store changes, syncs on launch and foreground, and routes notification taps.

**Tech Stack:** Expo SDK 58, `expo-notifications` (FCM through Expo push), new `expo-secure-store`, `expo-crypto`, Zustand + MMKV, Jest + RNTL, fast-check.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §11 (alerts), §14 (privacy); master plan `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 19 (its Interfaces block is the contract, with Task 21b's binding lines); Task 8 plan D1, D7, D10, D11; Task 18 plan D6, D7, D13; Task 22 step 0 plan D6; `docs/site/privacy-policy.md` "Only if you turn on alerts".

## Probe facts (31 October)

- **P1 FCM.** Firebase project `airtruth-97a08` exists (owner, 31 Oct), Analytics off. `google-services.json` names one Android client, `in.ayeriq.airtruth`; it is outside the repo (owner's Downloads). The FCM V1 service-account key is uploaded to EAS for `@ayeriq-ai-labs/airtruth` / `in.ayeriq.airtruth` (checked through the EAS GraphQL API). No legacy FCM key.
- **P2 Worker routes.** `PUT` answers `204`, `400` (bad body), `401` (bad Bearer), `403` (id owned by another secret), `413`, `429`. `DELETE` answers `204` for an unknown id whatever the secret, `403` for a wrong secret. Bearer is `/^[A-Za-z0-9_-]{43}$/`.
- **P3 Push data.** The scheduler sends `data: { type: 'digest' | 'threshold', placeKey }` on channel `alerts`. A registration with no places would get the "No fresh air quality reading…" digest every day (`digestBody`, `places[0]?.key ?? ''`).
- **P4 Not installed.** `expo-secure-store` is not a dependency yet. It is a native module, so a new development build is needed (with `google-services.json`, the same build).
- **P5 Variants.** `APP_VARIANT=local` (Jest, Metro without the variable) has no `workerUrl`; development and preview use staging (Task 22 step 0, D6). One package id for all, so one Firebase app.

## Decisions

| #   | Topic | Decision |
| --- | ----- | -------- |
| D1  | Firebase | Owner set it up on 31 Oct (P1). `google-services.json` reaches EAS builds as a secret **file** environment variable `GOOGLE_SERVICES_JSON` (development, preview, production environments); `app.config.ts` sets `android.googleServicesFile` from it, and leaves it unset when absent (local, Jest), so the token call fails softly there. Each eas.json profile names its `environment`. |
| D2  | No place saved | **Owner, 31 Oct:** with the digest on and no place, nothing is registered; Settings keeps "Add a place to get it in your digest". The registration starts when the first place is saved. If the last place is removed while registered, the app sends `DELETE`. |
| D3  | When to PUT / DELETE | *Enabled* means the digest is on or some place has alerts on; *deliverable* means enabled with at least one saved place. Deliverable and permission granted → PUT. Not deliverable and `registered` → DELETE. Not deliverable and not registered → nothing. Deliverable but permission refused (revoked in phone settings) → nothing; the server copy idles out after 90 days, and the existing "Notifications are off" line stays the explanation (mine). |
| D4  | Fewer writes, and the heartbeat in one rule | The store keeps the JSON of the last body the worker accepted (`sentBody`) and when (`sentAt`). A sync whose body equals `sentBody` and whose `sentAt` is under 7 days old sends nothing. So launch, foreground and store changes can all call `syncAlerts`, and the 7-day re-PUT (Task 8, D10) falls out of the same check. A new push token changes the body, so a rotated token is sent too. |
| D5  | Where the bookkeeping lives | A new persisted store `useAlerts` (MMKV key `alerts`) in `app/src/store/alerts.ts`: `status`, `registered`, `consentAt`, `sentBody`, `sentAt`. Not in settings: settings holds user choices, and `set` must not reach these (mine; the master plan said "settings `alertsStatus`"). Same field-by-field `catch` validation as the settings store. |
| D6  | Status shown in Settings | `AlertsStatus` is one of off, registered, failed, reset, unavailable, noSecureStore. `syncAlerts` still returns the contract's four results (registered, deleted, skipped, failed). `unavailable` covers no push token (iOS in 1.0, a build without FCM) and no worker URL (local builds). |
| D7  | consentAt | Set to `new Date(now).toISOString()` the first time a sync finds alerts deliverable and `consentAt` is null; cleared on a successful DELETE and on a reset, so turning alerts on again records new consent (mine). |
| D8  | City places | Sent as `point` at the saved centroid, as the master plan recommends (Task 12, D6). The policy's "position rounded to about 110 metres" covers it (mine). |
| D9  | Install secret | `randomId(43)` from `platform/crypto` (43 base64url characters, 258 random bits from `getRandomValues`), which is exactly the worker's Bearer shape. Stored with `expo-secure-store` under `installSecret`, `keychainAccessible: AFTER_FIRST_UNLOCK`, never in MMKV. Any secure-store throw becomes `SecureStoreUnavailable` → status `noSecureStore`, no fallback. |
| D10 | 403 | On PUT or DELETE: delete the secret, `resetInstallId()` on settings (new `randomId(32)`), clear `useAlerts` (`registered` false, `sentBody`/`sentAt`/`consentAt` null), turn the digest and every place alert off, status `reset`. Returns `'failed'`. |
| D11 | Delete my alert registration | Local part as Task 18 built it, then `syncAlerts()` takes the DELETE path (D3). On `204` the push token is deleted (`unregisterForNotificationsAsync`, spec §11 "clears the local token"). Offline or 5xx: `registered` stays true, status `failed`, and the next launch, foreground or store change retries the DELETE. The row's result says "Alerts are off. Your registration will be deleted from the server when the phone is back online." (mine). |
| D12 | "Your alert id" row | Shows while `useAlerts.registered` is true, i.e. while a registration exists on the server (Task 21b binding). |
| D13 | Concurrency | `syncAlerts` calls are serialized: a call made while one runs waits for it, then runs once with the latest stores, so two requests never interleave and the last state wins. |
| D14 | Requests | `fetch` with `SESSION_TIMEOUT_MS` (10 s), no retries inside a call; the next trigger is the retry. `204` → ok; `403` → forbidden; anything else or a throw → failed. Never log the secret, token or body. |
| D15 | FCM auto-init off | A local config plugin adds `<meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false"/>`, so the phone asks Google for an FCM token only when the app first fetches one, i.e. after alerts are turned on (mine; Task 21 deferred minor). An explicit `getToken` still works with auto-init off. |
| D16 | Foreground and taps | `setNotificationHandler` shows a banner and a list entry, no sound or badge. A tap (warm or cold start, `getLastNotificationResponseAsync` then `clearLastNotificationResponseAsync`) selects `data.placeKey` when that place still exists and navigates to Now (`/`); an unknown key just opens Now. |
| D17 | Notification icon | The `expo-notifications` plugin takes `icon: './assets/android-icon-monochrome.png'` (the adaptive icon's monochrome layer, already white on transparent). No `color`: the theme has no brand accent, so Android's default tint is used (mine). Without an icon, Android shows a white square in the status bar. |
| D18 | tz | `Intl.DateTimeFormat().resolvedOptions().timeZone`, passed in; if it fails `RegistrationSchema`'s tz check, `Asia/Kolkata` (mine: the app is India-only). |

## Review amendments (31 October)

A fresh reviewer read the plan against the installed `expo-notifications` 58.1.6 and `expo-secure-store` 58.0.2. These override the rows above where they differ.

| #   | Changes | Amendment |
| --- | ------- | --------- |
| R1  | D4, D6, Task 2, Task 4 | `getExpoPushTokenAsync` is a network call every time. `getExpoPushToken()` returns `{ token }` or `{ error: 'network' }` (code `ERR_NOTIFICATIONS_NETWORK_ERROR`) or `{ error: 'unavailable' }` (anything else, a missing projectId, iOS without APNs, a build without FCM). `useAlerts` caches the last good `pushToken`. A sync builds the body with the cached token; it fetches a new one only when there is none cached or a PUT is due (body changed or heartbeat due). A network error with a cached token sends with the cached one; with none cached it is `failed`, not `unavailable`. The hook also subscribes to the device token listener (`addPushTokenListener`): a rotation clears the cached token and syncs. Test: `token fetch throws while registered → status stays registered`. |
| R2  | D3, D6, Task 5 | Permission revoked while alerts are enabled sets status `permissionOff`; Settings shows the existing `NotificationsOff` line for it, not only after a refused tap. Test: `permission revoked while registered shows the notifications-off line`. |
| R3  | D10, D11 | A 403 on DELETE resets too (the row belongs to another secret). The reset also deletes the FCM token, so the orphaned row's pushes come back `DeviceNotRegistered` and the worker deletes it (receipts). **Device check: wrong once alerts are back on.** Expo push tokens are stable per installation, and turning alerts on again maps the same token to the new FCM token, so the orphan reaches the phone again until it idles out (Task 8, D11). Fixed on the worker after this task (owner, 1 November): a saved registration deletes other installs with the same push token. `unregisterAlerts` returns `'deleted'`, `'pending'` or `'reset'`; `'reset'` shows the reset line. Test: `403 on DELETE resets and reports reset`. |
| R4  | D9 | Only a failed **write** is `SecureStoreUnavailable`. A read that throws (a Keystore key lost after a restore) removes the entry and draws a fresh secret; the worker then answers 403 and R3/D10 reset cleanly. `keychainAccessible` only matters on iOS. Test: `a read that throws draws a new secret; a write that throws is unavailable`. |
| R5  | D7 | `consentAt` is written to `useAlerts` before the body is built, so a PUT retried after a kill or a 5xx carries the same consent time. `sentBody`, `sentAt`, `registered` and `pushToken` are written only after a 204. |
| R6  | D11, Task 4 | The plain DELETE (nothing deliverable) keeps the push token. Only `unregisterAlerts` deletes it, always and best effort, and clears the cached `pushToken`, so a pending server row stops reaching this phone even before the DELETE lands. |
| R7  | Task 6 | The policy recheck also covers "Your rights": the alert id row now shows while a registration exists (D12), which can include a pending DELETE with alerts off. |
| R8  | D16 | Taps are deduplicated by `notification.request.identifier`, because a cold-start response can also reach the listener. Device check (b) watches for a double navigation. |
| R9  | Task 5, Task 1 | The hook watches the stores with `useSettings.subscribe` / `usePlaces.subscribe` over a JSON key of the fields that change a registration (digest on/off, time, threshold, and each place's key, kind, name, alerts and position), so a reorder or selection change does not sync. `appConfigFor` gains a second parameter for the google-services path. |

## Global Constraints

- `@airtruth/aqi`'s `RegistrationSchema` is the only shape the app sends; build with it and test every built body against it.
- `expo-notifications` is imported only by `app/src/platform/notifications.ts`; `expo-secure-store` only by `app/src/platform/secureStore.ts`.
- The install secret never goes to MMKV, logs, or test snapshots.
- No analytics SDKs; Firebase is FCM only (D15).
- `expo install` runs with `EXPO_OFFLINE=1` on the same command line; never commit `minimumReleaseAgeExclude`.
- User-facing strings go in `app/src/i18n/en.json`. Exact copy: "Alerts paused: could not reach the AirTruth server", "Alert registration was reset; turn alerts on again", "Alerts are not available on this build yet", "Alerts need secure storage, which this phone does not provide", and D11's offline line.
- `pnpm check` passes, including `check:licenses` (regenerate `licenses.json` after adding `expo-secure-store`).

## Review Focus

1. **Offline at the moment of "Delete my alert registration".** The server copy must still be deleted later, and the user told so. → Task 4 test `unregister offline keeps registered and the next sync deletes`.
2. **A place removed while registered leaves only the digest with no places.** Must DELETE, not keep pushing "no reading". → Task 4 test `removing the last place deletes the registration`.
3. **Rapid toggling** (switch on, off, on within 2 s, or a sync still in flight). The last state wins; no interleaved PUT/DELETE. → Task 4 test `calls are serialized and the last state wins`; Task 5 debounce test.
4. **Odd place data reaching the wire** (−0, 3-decimal boundaries, 40-character names with emoji, 10 places, city places). Every built body must parse with `RegistrationSchema`. → Task 3 fast-check property.
5. **A lost Keystore secret** (restore, rooted phone) → 403 forever unless reset. → Task 4 test `403 resets id, secret and alerts`; Task 2 test for the unavailable path.

---

### Task 1: Native groundwork and the development build

**Files:**
- Modify: `app/package.json` (`expo-secure-store` via `EXPO_OFFLINE=1 pnpm exec expo install expo-secure-store`), `pnpm-lock.yaml`, `app/app.config.ts`, `app/eas.json`, `app/src/data/licenses.json` (regenerated)
- Create: `app/plugins/withFcmAutoInitOff.js`
- Test: `app/__tests__/appConfig.test.ts`, `app/__tests__/fcmPlugin.test.ts`

**Interfaces:**
- Produces: `android.googleServicesFile` = `process.env.GOOGLE_SERVICES_JSON` when set; plugin entry `'./plugins/withFcmAutoInitOff'`; `expo-notifications` plugin options `{ icon }`; the plugin module exports `setAutoInitOff(manifest)` for the test.

- [ ] **Step 1: Failing tests.** In `appConfig.test.ts`: `googleServicesFile comes from GOOGLE_SERVICES_JSON` (`appConfigFor` with the env set returns it; unset → `android.googleServicesFile` undefined); `the FCM auto-init plugin is listed`; `expo-notifications has the monochrome icon`; `every eas.json profile names its environment` (development → `development`, preview → `preview`, production → `production`). In `fcmPlugin.test.ts`: `setAutoInitOff adds the meta-data once` (applying twice leaves one `firebase_messaging_auto_init_enabled` entry with `android:value` `"false"`).
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/appConfig.test.ts __tests__/fcmPlugin.test.ts` → FAIL on assertions.
- [ ] **Step 3: Implement.** The plugin uses `withAndroidManifest` and `AndroidConfig.Manifest.addMetaDataItemToMainApplication` from `expo/config-plugins`. If `appConfigFor` reads env through a parameter today, take `googleServicesFile` the same way rather than reading `process.env` inside it.
- [ ] **Step 4: Run** the two files → PASS. Install `expo-secure-store`, run `pnpm --filter @airtruth/app licenses:write`, check the native list needs no new entry (secure-store's Android code uses AndroidX, already listed; confirm in its `android/build.gradle`).
- [ ] **Step 5: EAS.** Create the variable from the app folder: `npx eas-cli@25.3.0 env:create --name GOOGLE_SERVICES_JSON --type file --value <path> --environment development --environment preview --environment production --visibility secret --non-interactive`. Start `npx eas-cli@25.3.0 build --profile development --platform android --non-interactive --no-wait`, and note the build id. It runs while Tasks 2–5 are written.
- [ ] **Step 6: Commit** `feat(app): FCM credentials, secure store and auto-init off for alerts`.

### Task 2: Platform wrappers (secure store and notifications)

**Files:**
- Create: `app/src/platform/secureStore.ts`
- Modify: `app/src/platform/notifications.ts`
- Test: `app/__tests__/secureStore.test.ts`, `app/__tests__/platformNotifications.test.ts`

**Interfaces:**
- Produces, `secureStore.ts`: `class SecureStoreUnavailable extends Error`; `getInstallSecret(store = secureStorePlatform): Promise<string>` (reads `installSecret`; when absent, writes `randomId(43)` and returns it; any throw → `SecureStoreUnavailable`); `deleteInstallSecret(store = secureStorePlatform): Promise<void>`; `secureStorePlatform: { get(key): Promise<string|null>; set(key, value): Promise<void>; remove(key): Promise<void> }` with `keychainAccessible: AFTER_FIRST_UNLOCK` on every call.
- Produces, `notifications.ts` (added to `NotificationsPlatform`): `getExpoPushToken(): Promise<string | null>` (`getExpoPushTokenAsync({ projectId: extra.eas.projectId })`, `null` on any throw or missing projectId); `deleteToken(): Promise<void>` (`unregisterForNotificationsAsync`, errors swallowed); `onTap(cb: (data: Record<string, unknown>) => void): () => void` (handles the last response once, clears it, then listens); and a module-level `showForegroundBanners(): void` calling `setNotificationHandler` (D16).

- [ ] **Step 1: Failing tests.** `secureStore.test.ts` with an in-memory fake platform: `the secret is 43 base64url characters and stable across calls`; `a new module instance reads the same secret` (fake persists); `the secret is never written to MMKV` (spy the `storage` KeyValueStore: no `set` call carries the secret); `a throwing store surfaces SecureStoreUnavailable`; `deleteInstallSecret removes it, and the next get draws a new one`. `platformNotifications.test.ts` with `expo-notifications` mocked as in `alertsPermissions.test.ts`: `getExpoPushToken returns the token's data`; `getExpoPushToken returns null when the call throws`; `onTap delivers a cold-start response once and clears it`; `onTap delivers a later response`; `the foreground handler shows a banner without sound`.
- [ ] **Step 2: Run** both files → FAIL.
- [ ] **Step 3: Implement.** Extend the existing `alertsPermissions.test.ts` mock factory only where the new exports need it.
- [ ] **Step 4: Run** both files and `alertsPermissions.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(app): install secret in the keystore and push token wrapper`.

### Task 3: Alert state store, install id reset and buildRegistration

**Files:**
- Create: `app/src/store/alerts.ts`, `app/src/alerts/registration.ts`
- Modify: `app/src/store/settings.ts` (`resetInstallId`)
- Test: `app/__tests__/alertsStore.test.ts`, `app/__tests__/buildRegistration.test.ts`, `app/__tests__/buildRegistration.property.test.ts`, `app/__tests__/store.test.ts` (settings)

**Interfaces:**
- Produces: `type AlertsStatus = 'off'|'registered'|'failed'|'reset'|'unavailable'|'noSecureStore'`; `interface AlertsState { status; registered: boolean; consentAt: string|null; sentBody: string|null; sentAt: number|null; patch(p: Partial<Omit<AlertsState,'patch'>>): void }`; `createAlertsStore(kv)`, `useAlerts`; defaults `status 'off', registered false`, the rest null. Settings: `resetInstallId(): void` on `SettingsState`, drawing with the store's `newId`.
- Produces: `buildRegistration(settings: Pick<Settings,'digestEnabled'|'digestTime'|'thresholdBand'>, places: readonly Place[], tz: string, consentAt: string, pushToken: string): Registration` in `app/src/alerts/registration.ts` (the master plan's signature plus `pushToken`, which a registration needs); `deviceTimeZone(): string` (D18). Import the schema type as `type { Place as AlertPlace }`.

- [ ] **Step 1: Failing tests.** Store: `defaults`, `persists and restores`, `a corrupt field falls back alone`. Settings: `resetInstallId draws a new valid id and persists it`. Registration: `points are rounded to 3 decimals`; `a station place carries provider and stationId, no coordinates`; `a city place becomes a point at its centroid`; `every place is sent with its own alerts flag`; `order follows the places store`; `deviceTimeZone falls back to Asia/Kolkata for an invalid zone`. Property (fast-check, 1–10 places of all three kinds, coordinates across the full range including ±0 and x.xxx5, names from `placeName` of arbitrary strings): `every built registration parses with RegistrationSchema and keeps every key`.
- [ ] **Step 2: Run** the four files → FAIL.
- [ ] **Step 3: Implement.** Mirror `createSettingsStore` for persistence and the field-by-field `catch`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(app): alert sync state and registration builder`.

### Task 4: syncAlerts, the alerts API and unregisterAlerts

**Files:**
- Create: `app/src/alerts/api.ts`, `app/src/alerts/sync.ts`
- Modify: `app/src/alerts/register.ts`
- Test: `app/__tests__/alerts.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces: `putRegistration(deps: AlertsApiDeps, installId: string, secret: string, body: Registration): Promise<'ok'|'forbidden'|'failed'>`; `deleteRegistration(deps, installId, secret): Promise<'ok'|'forbidden'|'failed'>`; `AlertsApiDeps = { fetch: typeof fetch; workerUrl: string }`.
- Produces: `interface SyncDeps { settings: typeof useSettings; places: typeof usePlaces; alerts: typeof useAlerts; notifications: NotificationsPlatform; secret: { get(): Promise<string>; remove(): Promise<void> }; fetch: typeof fetch; workerUrl: string | null; now: () => number; tz: () => string }`, `defaultSyncDeps`; `syncAlerts(deps = defaultSyncDeps): Promise<'registered'|'deleted'|'skipped'|'failed'>` (D3, D4, D6, D7, D10, D13, D14); `HEARTBEAT_MS = 7 * 24 * 3600 * 1000`.
- Produces: `unregisterAlerts(stores?, sync = syncAlerts): Promise<'deleted'|'pending'>` (Task 18's local part, then `sync()`; `'pending'` when the DELETE did not land). The Settings row uses the result for its note.

- [ ] **Step 1: Failing tests** in `alerts.test.ts`, fake fetch recording method, URL, `Authorization` and body; stores created over an in-memory KeyValueStore:
  - `digest on with a place and permission → PUT with Bearer and a schema-valid body; status registered`
  - `digest on with no place → no request; skipped` (D2)
  - `removing the last place deletes the registration` (Review Focus 2)
  - `nothing enabled and never registered → no request`
  - `nothing enabled and registered → DELETE; consentAt cleared; token deleted`
  - `permission refused → no request, server copy left`
  - `unchanged body under 7 days → no request; after 7 days → PUT` (D4)
  - `a new push token → PUT`
  - `network error or 500 → failed; registered unchanged`
  - `403 resets id, secret and alerts` (D10; new installId differs, secret removed, digest and place alerts off, status reset)
  - `no token → unavailable, skipped`; `no worker URL → unavailable, skipped`; `SecureStoreUnavailable → noSecureStore, skipped`
  - `consentAt is set once and kept across syncs`
  - `calls are serialized and the last state wins` (two calls, first fetch held open; toggle off between; expect PUT then DELETE, never overlapping)
  - `unregister offline keeps registered and the next sync deletes` (Review Focus 1; result `'pending'`, then `'deleted'`)
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/alerts.test.ts` → FAIL on assertions.
- [ ] **Step 3: Implement.** `api.ts` URL: `${workerUrl}/v1/alerts/${installId}`, `Content-Type: application/json` on PUT; abort after `SESSION_TIMEOUT_MS`; drain or cancel the body.
- [ ] **Step 4: Run** → PASS, plus `settings.test.tsx` (which calls `unregisterAlerts`).
- [ ] **Step 5: Commit** `feat(app): sync the alert registration with the worker`.

### Task 5: Wiring: sync triggers, taps, Settings line

**Files:**
- Create: `app/src/alerts/useAlertSync.ts`
- Modify: `app/app/_layout.tsx`, `app/app/settings/index.tsx`, `app/src/i18n/en.json`
- Test: `app/__tests__/useAlertSync.test.tsx`, `app/__tests__/settings.test.tsx`, `app/__tests__/layoutGate.test.tsx` (only if the new hook needs a mock there)

**Interfaces:**
- Produces: `useAlertSync(deps?: { sync?: () => Promise<unknown>; onTap?: NotificationsPlatform['onTap']; debounceMs?: number })`, called once in `Root`: syncs on mount, 2 s after a change to `digestEnabled`, `digestTime`, `thresholdBand` or `places`, and on AppState → `active`; installs the tap handler (D16). `showForegroundBanners()` is called at module scope in `_layout.tsx`.
- Produces: `alertsStatusText(status, registered, deliverable): string | undefined` (in `useAlertSync.ts` or the screen) mapping D6 to copy; the Settings Alerts section shows it as a note under the digest switch.

- [ ] **Step 1: Failing tests.** Hook (fake timers): `syncs once on mount`; `three quick changes inside 2 s sync once`; `foreground syncs`; `a tap on a saved place selects it and opens Now`; `a tap on an unknown place opens Now without changing the selection`. Settings: `failed shows the paused line`; `reset shows the reset line`; `unavailable shows the not-available line`; `noSecureStore shows the secure-storage line`; `the alert id row shows while registered and hides otherwise` (D12); `delete while offline shows the pending note`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**, adding the strings under `settings.alertsStatus.*` and `settings.unregister.pending`.
- [ ] **Step 4: Run** the app suite: `pnpm --filter @airtruth/app test` → PASS.
- [ ] **Step 5: Commit** `feat(app): push alert registration and sync` (the master plan's title; also the PR title).

### Task 6: Docs, device check, CPU measurement

**Files:**
- Modify: `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` (§ Task 19 "As built", pointing here; § Task 18 the alert id row condition), `docs/superpowers/specs/2026-10-22-airtruth-design.md` §11 (DELETE when nothing is deliverable, D2/D3; FCM auto-init off), `docs/governance/accepted-risks.md` (S1 row removed as closed; Workers CPU row gets the Task 19 measurement), `docs/tech/2026-10-22-airtruth-production-readiness.md` (S1 closed), `docs/site/privacy-policy.md` and `docs/store/play-listing.md` only if the field-by-field recheck finds a difference, `app/README.md` (`GOOGLE_SERVICES_JSON`), this plan (ticks, device notes)

- [ ] **Step 1: Policy recheck.** Compare `buildRegistration`'s output and the URL/Bearer against the policy list, field by field; record the result here.
- [ ] **Step 2: Device check** on the OnePlus with the Task 1 build, Metro with `APP_VARIANT=development` (staging):
  - a. Turn the digest on with the time at the next quarter hour; `wrangler d1 execute DB --remote --env staging` shows the row with rounded points and the consent time; the push arrives at the tick, with the AirTruth icon.
  - b. Tap it → Now for the worst place.
  - c. App open at the tick → a banner shows.
  - d. Wi-Fi and data off (`svc wifi disable; svc data disable`) → Delete my alert registration → pending note; back on and foreground → the row is gone in D1.
  - e. Set the row's `secret_hash` to zeros in staging D1, change the digest time → reset line, new alert id.
  - f. Largest font: the new Settings lines wrap without clipping.
- [ ] **Step 3: CPU.** With one live registration, read two cron invocations' `cpuTime` from `wrangler tail --env staging --format json`; add them to the accepted-risks CPU row.
- [ ] **Step 4:** `pnpm check` → PASS. Commit `docs(docs): Task 19 as built, S1 closed, device check`.
- [ ] **Step 5:** Push, open the PR `feat(app): push alert registration and sync` (Closes #24), body from a file (`gh pr create --body-file`).

## Device check (31 October)

Run on the owner's OnePlus (Android 13) with development build `ef725227` (FCM, secure store, auto-init off), Metro with `APP_VARIANT=development`, against staging.

- **a. Pass.** Digest on at 13:45: staging held the row with `Asia/Kolkata`, the station place as `cpcb/117`, both city places as points rounded to 3 decimals, the consent time, a real Expo push token and a 64-character secret hash. The 13:45 cron sent it (`cron_run` digests 1), and the phone showed "Today's air quality: Very Poor at ITO, Delhi - CPCB: 302 …" on the `alerts` channel with the app's small icon.
- **b. Pass.** Tapping it opened Now on ITO. Test pushes sent through Expo with the worker's payload shape also opened the named place from the background (Agra) and from a killed process (Delhi), once each. A force-stopped app gets no FCM message at all, which is Android's rule, so cold start was tested with `am kill`.
- **c. Pass, with a phone setting.** With the app open, the push was posted (the foreground handler allowed it), but OnePlus showed no pop-up banner, in the foreground or the background: its per-app banner setting is off by default. Not app code.
- **d. Pass, one fix.** Offline, Delete my alert registration turned alerts off and said the deletion waits for the network; back online, the foreground sync deleted the row. The Delete row kept its "will be deleted" note after the DELETE landed and repeated the status line meanwhile; fixed (`220cd5e`, test RED→GREEN).
- **e. Pass, one limitation.** With the row's `secret_hash` set to zeros, a threshold change got 403: alerts off, the reset line, a new alert id. Turning alerts on registered the new id. The orphaned row had the same Expo push token (Expo keeps it stable per installation), so R3's premise fails once alerts are back on: recorded in accepted-risks, test row deleted by hand.
- **CPU.** With one registration: 85 ms (no digest due) and 64 ms (digest sent), outcome `ok`; added to accepted-risks.
- **f. Pass, one fix.** At the largest font (`font_scale` 1.35, set by the owner) the paused line wraps to two lines, the pending line to three (said once), and the alert id breaks onto a second line; nothing clips. During the check, a sync started while Wi-Fi was reconnecting never settled (FCM's `getToken` waits for a network), and because syncs are serialized no later sync ran until the app was killed, so Settings stayed on "Alerts paused" while online. The token request and the permission read are now bounded at 20 s, and dropping the token is no longer awaited (`a48ccec`, three tests RED→GREEN). Replayed on the phone afterwards: no stuck sync.
