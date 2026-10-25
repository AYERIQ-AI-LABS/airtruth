# Task 13: Location and nearest-monitor resolution — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The hooks that turn the device location, the saved places and the station feed into the `NowState` union that every Now-screen state renders from (Task 14), plus the pure `resolvePlaceReading` that Places and Search reuse per row (Task 15). It also covers the app half of R6: the failure modes worker down, OAQ 403, OAQ 500, one feed down and offline are tested end to end through the real API client. Folded in: #65 (reuse a location fix under 10 minutes old), the Task 13 part of #67 (memoise whole-list work per data update and a one-minute clock) and the iOS full-accuracy text left open on #13.

**Architecture:** Four layers, each with its I/O passed in.

- `@airtruth/aqi` gains two pure rules: `NOW_STALE_MINUTES` (90, the Now banner, kept apart from `STALE_MINUTES`) and `nearestCity(groups, at)`.
- `app/src/platform/location.ts` is the only importer of `expo-location`. It maps Expo's types to the app's own `Fix` and `Permission`.
- `app/src/store/location.ts` is one shared, non-persisted Zustand store: permission status, the last fix and the fix-reuse rule. `app/src/hooks/useLocation.ts` reads it. `app/src/hooks/useNow.ts` is one shared minute clock that stops in the background.
- `app/src/hooks/useNearest.ts` builds a `StationsSnapshot` (stations, `asOf`, city groups) once per stations result and holds the stale-alternative lookup. `app/src/hooks/useNowReading.ts` holds the pure resolver (`selectReading`, `readingAt`, `resolvePlaceReading`, `deriveNowState`) and the hook.

Which monitor a place gets is decided as of the snapshot's fetch time, once per data update. How old that reading is, and whether it is stale, is measured against the live minute clock (D2). So offline still shows the cached reading, and no `nearestStation` pass runs on a clock tick (#67).

**Tech Stack:** Expo SDK 58 (RN 0.88, React 19.3), TypeScript 5.9, TanStack Query 5.104, Zustand 5, `expo-location` ~58.0.18 (already a dependency, already in the Task 12 development build), Jest with `jest-expo` and RNTL 14 (async `renderHook`, `render` and `act`). New: `fast-check` 4.10.2 as an app devDependency (the version already in the lockfile). Vitest and fast-check in `packages/aqi`.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.1 (Now and its states), §7.2 (pinned current location), §7.3 (city places), §8 (validity, nearest within 25 km, caching), §14 (location stays on the phone); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 13 and its consumers § Task 14 (Now), § Task 15 (`resolvePlaceReading`), § Task 16 (user dot, `useNow` for the map), § Task 17 (station for Trend), § Task 18 (onboarding asks for location), § Task 20 (share); `docs/superpowers/plans/2026-10-25-task-11-api-client.md` D11 (offline detection); `docs/superpowers/plans/2026-10-25-task-12-stores.md` D6 (the `Place` union); `docs/tech/2026-10-22-airtruth-production-readiness.md` R6 (app half; the worker and chaos suites stay in Task 23); issues #13, #65, #67, #73, #20.

## Probe findings that shaped this plan

Baseline: `main` at `0087722` (Task 11, PR #71, merged on top of Task 12, PR #72). Branch `feat/app-location`, worktree `.claude/worktrees/app-location`. The probes read code and type definitions on 26 October; nothing from them is committed.

1. **P1: `expo-location` 58.0.18 API.** `getCurrentPositionAsync(options)` has no timeout option, so the 10 s limit must be a race against a timer, and the native call cannot be cancelled: a late result must be ignored. `getLastKnownPositionAsync({ maxAge })` returns `null` for a fix older than `maxAge`, measured natively. `LocationOptions.mayShowUserSettingsDialog` (Android, default `true`) can pop a system dialog on an automatic fix. `LocationPermissionResponse` has `granted`, `canAskAgain`, `ios.accuracy: 'full' | 'reduced'` and `android.accuracy: 'fine' | 'coarse' | 'none'`. `hasServicesEnabledAsync()` exists on both platforms. Nothing here needs a `Platform.OS` branch.
2. **P2: the `expo-location` config plugin** (`plugin/build/withLocation.js`) writes `NSLocationTemporaryUsageDescriptionDictionary` unless `locationFullAccuracyPermission` is exactly `false`. That option changes only the iOS `Info.plist`. Android's manifest permissions (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`) do not depend on it.
3. **P3: no wrapper yet.** `app/src/platform/` has `constants.ts`, `crypto.ts` and `statusBar.ts`. `location.ts` is new. ESLint's `no-restricted-imports` already blocks `expo-location` outside `app/src/platform/`.
4. **P4: the persisted cache can be 24 hours old.** Task 11 restores the `['stations']` query from MMKV (`PERSIST_MAX_AGE_MS` 24 h). Measured against the live clock, every station in a cache older than 2 hours is stale, so `nearestStation` (default `accept: isReporting`) finds nothing, and an offline phone would show "No monitor within 25 km" instead of spec §7.1's "last cached reading, greyed". That is why selection runs as of the snapshot (D2).
5. **P5: TanStack Query error states.** A refetch that fails keeps the old `data` and sets `status: 'error'`. TanStack's `onlineManager` treats React Native as always online (Task 11, D11), so with no network the refetch runs, fails as `ApiError(0, 'network')`, and the query ends in `error` beside its cached `data`. All five feeds returning 500 ends the same way, so `offline` really means "could not refresh". Task 14 words it that way until NetInfo is wired.
6. **P6: `StationsResult`** is `{ stations, failed, fetchedAt }`. A failed provider keeps its stations from the previous result, so `failed` (not an empty provider) is how a partial result shows. `fetchedAt` is the device clock at fetch time (#73 notes that it is "now" even for carried stations; each station's own `last_seen` still drives its age).
7. **P7: the app has about 1,600 stations.** `nearestStation` checks distance before `accept`, but `cityGroups` runs `computeAqi` on every station. Both must run once per stations result, not per render (#67).
8. **P8: Zustand placement.** Task 12's constraints say only `app/src/store/` imports `zustand` and MMKV. The location store therefore lives in `app/src/store/location.ts`, with no persistence.
9. **P9: no native change.** `expo-location` and its plugin entry are in `app/app.json` since Task 10 and were compiled into the Task 12 development build. This task adds no native module. The only config edit (D11) touches iOS `Info.plist`, so the Android development build is reused unchanged and no new EAS build is needed. The iOS simulator compile check reruns at Task 16 as planned.
10. **P10: parallel work.** Task 11b (branch `feat/app-remote-config`) edits `app/src/api/queries.ts`, `app/app/_layout.tsx` and `app/src/i18n/en.json`, and keeps `useAllStations`' signature. This plan edits none of the three: `useLocation` starts its store lazily from the hook, so no provider goes into `_layout.tsx`, and `NowState` carries an i18n key (`errors.noData`) that Task 14 adds to `en.json` with the rest of the Now copy. The one shared file is `app/app.json` (D11), which Task 11b does not list; a conflict there would be one line.

## Decisions

The owner delegated every decision for this task on 26 October 2026. Each row lists the options, the recommendation, and the note that the recommendation was taken.

| #   | Question | Options and recommendation |
| --- | -------- | -------------------------- |
| D1  | Where the rules live | (a) Everything in the app. (b) The whole resolver in `@airtruth/aqi`. (c) The pure, reusable rules in `@airtruth/aqi` and the Now state machine in the app. **Recommended (c).** `NOW_STALE_MINUTES = 90` goes in `station.ts` beside `STALE_MINUTES` (the two stay separate, `.claude/rules/aqi.md`), and `nearestCity(groups, at)` goes in `geo.ts`. The resolver composes `nearestStation`, `cityGroups`, `findCity`, `cityAverage`, `computeAqi`, `concentrationsOf`, `ageMinutes`, `isStale`, `isReporting` and `kindOf`, and re-derives none of them. It also depends on the app's `Place` (with `key`, `name`, `city`), on query state (`offline`) and on location state, none of which the worker has; the worker's `resolvePlace` (Task 9) is a push rule (fresh only, no banner), not the Now screen's. D1 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D2  | Which clock picks the monitor | (a) The live clock for everything. (b) Pick as of the snapshot's `fetchedAt` (`asOf`), and measure `ageMinutes` and `stale` against the live minute clock. **Recommended (b).** With (a), a restored cache older than 2 hours resolves to `no_monitor` while offline (P4), and every minute tick re-runs `nearestStation` over 1,600 stations. With (b), the monitor shown is the one that was nearest and reporting when the data arrived, its true age shows (so the 90-minute banner and the offline banner both stay honest), and selection reruns only when the data, the place or the coordinates change. When the data is fresh, `asOf` is within 15 minutes of now and nothing visible changes. The stale alternative (D15) uses the live clock, since it offers a monitor that is live now. D2 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D3  | `resolvePlaceReading`'s signature | (a) The master plan's `(place, stations, coords, now)`, rebuilding `cityGroups` on every call. (b) The same with an optional fifth `groups`. (c) `(place, snapshot, coords, now)` with `StationsSnapshot = { stations, asOf, groups, failed, fetchedAt }`, built once per stations result by `snapshotOf`. **Recommended (c).** Task 15 calls it once per Places row and Search result, and (a) would rebuild every city group for each row (#67). It is split into `selectReading(place, snapshot, coords)` (the heavy pass, as of `asOf`) and `readingAt(selection, now)` (ages only), so a row can memoise the first per data update. Task 15's text is updated. D3 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D4  | The "partial feeds" flag | (a) The master plan's `partial: true`. (b) `failedProviders: readonly ProviderId[]`, empty when all five loaded. **Recommended (b).** "Partial" already means `complete: false` on an AQI (`.claude/rules/app.md`: label it partial), and a second meaning on the same screen would confuse Task 14. The list also names the network, so Task 14 can say which one did not refresh, and Task 21 can attribute it. It sits on every data state, including `no_monitor`, where a failed network can be the reason nothing is nearby. D4 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D5  | `NowState` additions | The master plan's union, plus: `place` on `no_reading` and `no_monitor` (the header shows the place name in every state, spec §7.1); `at: LatLon \| null` on `reading` and `no_reading` (the position the distance was measured from, which `useStaleAlternative` needs); `group` on `city` (Task 17 picks the city's worst station from it) and `ageMinutes: number \| null` there (`null` with no group); `group` on `nearestCity` (Task 14's "open that city" saves its centroid); and `offline`, `failedProviders` and `fetchedAt` on every data state (Task 14's "updated at" line). Options: (a) keep the master plan's shape and make Task 14 re-derive these; (b) add them. **Recommended (b).** D5 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D6  | A saved station missing from the feed | A station place whose `provider`/`stationId` is no longer in any feed (removed or renamed by OAQ). Options: (a) `error`; (b) `no_monitor`; (c) `no_reading` with `station: null`. **Recommended (c):** the place still exists and has a name, nothing is wrong with the app, and "No reading" is the honest copy. `no_monitor` would wrongly say nothing is within 25 km. A found station with no usable value, at any age, is also `no_reading` (with the station). A found station with a value is `reading`, even when older than 2 hours, with `stale: true`: the user chose that monitor, and spec §7.1 keeps the number visible under the banner. D6 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D7  | State precedence | `deriveNowState` checks in this order: (1) a selected place resolves with or without location; (2) with no place, location `idle` or `asking`, or `granted` while the first fix is in flight, is `loading`; `denied` is `{ kind: 'denied', reason: 'denied', canAskAgain }`; `unavailable` (services off, no fix within 10 s and no earlier one) is `{ kind: 'denied', reason: 'unavailable', canAskAgain }`; (3) no data yet is `loading` while pending and `{ kind: 'error', message: 'errors.noData' }` once the query has failed; (4) otherwise the resolved state with `offline: query.status === 'error'`. Options: (a) data first, then location; (b) this order. **Recommended (b):** the denied banner and its place picker need no data, so they never wait behind a failing feed. A `selectedKey` that names no place counts as no place. D7 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D8  | Location state | (a) Per-hook React state: each of Now, Places, Map and onboarding would take its own fix. (b) One shared store. **Recommended (b):** `createLocationStore(deps)` in `app/src/store/location.ts` (P8), singleton `useLocationStore`, read by `useLocation()`. Statuses are the master plan's `idle \| asking \| granted \| denied \| unavailable`. A never-asked permission is `denied` with `canAskAgain: true`, so Now offers "Use my location"; a permanent denial is `denied` with `canAskAgain: false`, so Task 14 offers "Open settings" (`Linking.openSettings()`, both platforms; iOS never shows the prompt twice). The store never prompts by itself: only `request()` does, which a user tap calls (Now's banner, Task 18's "Allow location"). `request()` and `refresh()` resolve to the resulting `LocationSnapshot`, so Task 18 can save "Home" from the returned coordinates. Coordinates live in memory only and are never written to MMKV (spec §14). D8 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D9  | Taking a fix (#65) | On an automatic locate (first use, app foreground): reuse the store's own fix when `isFixFresh` (0 ≤ now − `fix.at` ≤ 10 minutes); else ask the platform for the last known fix with `maxAge: 600_000` and use it when `isFixFresh` with the injected clock; else take a current fix. `request()` and `refresh()` (pull to refresh) always take a current fix. A current fix uses `Accuracy.Balanced` and `mayShowUserSettingsDialog: false`, and is raced against a 10 s timer (P1); a fix that arrives after the timer, or after a newer locate began, is dropped (generation counter). On a timeout or error the store keeps its previous coordinates, if any, with status `granted`; otherwise status `unavailable`. Location services off is checked first (`servicesEnabled`) and gives the same outcome without waiting 10 s or popping a system dialog. A fix dated in the future (clock moved back) is not fresh. Concurrent locates share one in-flight promise. Options: (a) as the master plan says (last known, then always a current fix); (b) this. **Recommended (b)**, which is #65's fix. D9 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D10 | Foreground | The store listens to `AppState`. On `active` it re-reads the permission without prompting: revoked → `denied` and the coordinates are cleared; granted (including granted in system Settings while away) → an automatic locate, which D9 makes free when the fix is under 10 minutes old. Options: (a) only on mount; (b) this. **Recommended (b):** a user who changes the permission in Settings and comes back sees it at once. D10 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D11 | iOS precise location (#13) | (a) Keep Expo's generic "Allow $(PRODUCT_NAME) to access your precise location". (b) Write an AirTruth sentence for it. (c) Set `"locationFullAccuracyPermission": false` so the key is not shipped, and accept approximate location. **Recommended (c).** The nearest monitor is chosen within 25 km and the spec's tip says the number comes from the nearest monitor, not your street. Approximate (iOS reduced, Android coarse) is a few kilometres, and the app never asks to upgrade it. Android keeps requesting both permissions, so its dialog still offers precise or approximate. Check with `EXPO_OFFLINE=1 pnpm exec expo config --type introspect`: `ios.infoPlist` has `NSLocationWhenInUseUsageDescription` and no `NSLocationTemporaryUsageDescriptionDictionary`, and the Android permissions are unchanged. D11 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D12 | The clock (#67) | (a) `new Date()` per render, which breaks every memo. (b) Per-component intervals, which drift apart. (c) One shared minute clock. **Recommended (c):** `createMinuteClock(deps)` and the singleton behind `useNow(): Date`. The value is the current time floored to the minute, so it is equal within a minute and memo keys hold. It ticks at each minute boundary while it has subscribers and `AppState` is `active`, stops in the background, and catches up at once on return. `useNow` returns the same `Date` object until the minute changes. Tasks 15 and 16 use the same hook. D12 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D13 | Memoisation (#67, Task 13 part) | `useStationsSnapshot` builds the snapshot (one `cityGroups` pass) per `query.data` object. `useNowReading` memoises `selectReading` on `[snapshot, place, coords]` and `readingAt` on `[selection, now]`. `useStaleAlternative` memoises on `[snapshot, station, at, now]` and runs only for a stale reading. #67's done-when says a minute tick recomputes `nearestStation` once; under D2 a tick recomputes ages only and `nearestStation` not at all, which meets its aim with less work. #67 stays open for its Task 15 and Task 16 parts. Options: (a) memo per render inputs only; (b) this. **Recommended (b).** D13 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D14 | City place age | A city's average mixes stations of different ages. Options: (a) the newest member's age; (b) the oldest member's; (c) none. **Recommended (b):** "updated 40 min ago" then never overstates how fresh the average is. A city state has no `stale` flag: every member was reporting as of `asOf`, and the 90-minute banner is about one monitor being down. `ageMinutes` is `Infinity` if any member is future-dated, which `isReporting` makes unreachable for a parsed feed. D14 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D15 | Stale alternative | `staleAlternative(snapshot, station, at, now)` returns `nearestStation(snapshot.stations, at, now, { accept: (s, n) => !(s.provider === station.provider && s.id === station.id) && !isStale(s, n, NOW_STALE_MINUTES) && isReporting(s, n) })`, within the default 25 km, with the live `now` (D2). `at` is the reading's `at`; for a station place with no user coordinates it is the station's own position (the place's saved `lat`/`lon`). `useStaleAlternative(station, at)` returns `null` for a `null` station or `at`, so Task 14 calls it unconditionally. Options: (a) fold the alternative into `NowState`; (b) the master plan's separate hook. **Recommended (b)**, which keeps the per-minute lookup out of every non-stale render. D15 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D16 | What `useNearest.ts` holds | The master plan names the file but gives no `useNearest` interface. Options: (a) a `useNearest(coords)` hook; (b) the shared snapshot hook and the stale alternative, with no `useNearest` hook. **Recommended (b):** every consumer of "nearest" goes through `resolvePlaceReading`, so a separate hook would be a second path that could drift. The file keeps its name so the master plan's file map still holds. D16 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D17 | Property tests in the app | `fast-check` is a `packages/aqi` devDependency only. Options: (a) only example tests in the app; (b) add `fast-check@4.10.2` (exact, already in the lockfile, so no release-age wait and no `minimumReleaseAgeExclude`) to `app` devDependencies. **Recommended (b)** (CLAUDE.md: property tests where an input range matters: distance, age, fix age, the minute clock). JavaScript only, no native change. D17 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D18 | R6 scope here | R6 asks for tests of worker down, OAQ 403, OAQ 500, partial feeds and offline. Options: (a) mock `useAllStations` everywhere; (b) mock it for the state-machine tests, and run the R6 cases through the real `useAllStations`, `fetchAllStations`, `getSignature` and `fetchJson` with a URL-routed fake `fetch` (`app/test/apiFakes.ts`), asserting the resulting `NowState`. **Recommended (b)**: it proves the documented behaviour end to end on the app side. The worker's own failure suites and the chaos suite stay in Task 23, which also cites R6. Wiring NetInfo for true offline detection stays with Task 14 (Task 11, D11). No accepted-risks entry is needed. D18 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D19 | Issues #20 and #73 | #20's open items (dark navigation bar on a live theme change, largest font with real content) belong to Tasks 16 and 14–15; nothing moves here. From #73 only the `fetchedAt` note touches this task: `NowState` exposes `fetchedAt` and `failedProviders` (D4, D5), so Task 14 can word "Updated …" honestly when a provider was carried forward. #73's other items stay in Task 11's follow-up. Options: (a) fix #73's API items here; (b) leave them. **Recommended (b)**: they are API-client fixes with their own tests, and folding them in would collide with Task 11b's edits. D19 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D20 | The stale threshold in #13's text | Issue #13's acceptance criteria say "`last_seen` 61 minutes → `stale: true`"; the master plan, spec §7.1 and the owner's decision of 23 October say 90 minutes. Options: (a) follow the issue; (b) follow the plan. **Recommended (b)**: the tests pin 89 → fresh, 90 → fresh, 91 → stale (strictly greater, as `isStale` is), and the PR comments on #13 that its "61" predates the owner decision. D20 — recommended option taken; owner delegated decisions on 26 Oct 2026. |

## Global Constraints

- Domain rules come only from `@airtruth/aqi`. The app composes them and re-derives no AQI, band, validity, staleness or distance (CLAUDE.md).
- The clock, `fetch`, timers, `AppState` and the location platform are parameters with real defaults, so every test runs without a device or a network. No test sleeps on real time: use Jest fake timers or an injected clock.
- `expo-location` is imported only in `app/src/platform/location.ts`. `zustand` only in `app/src/store/`. No `Platform.OS` branch anywhere.
- No location ever leaves the device or reaches storage in this task (spec §14). No log of coordinates.
- Do not edit `app/src/api/queries.ts`, `app/app/_layout.tsx` or `app/src/i18n/en.json` (Task 11b, P10). If one turns out to be unavoidable, keep the edit to a few lines and name it in the PR body as a merge point.
- Never commit `minimumReleaseAgeExclude`. `pnpm add` runs with an exact version (D17).
- TDD per CLAUDE.md: stubs first, so each new test fails on an assertion, not an import. fast-check where an input range matters. RNTL 14's `renderHook`, `render` and `act` are async: await them. Store tests read `store.getState()` after every action.
- Commit types and scopes are those in `commitlint.config.js`. Each commit leaves `pnpm check` green and ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (or the model of the session that writes it). Multi-line messages go through a file and `git commit -F`.
- PR title: `feat(app): location and now-reading resolution`. The body says `Closes #13` and `Closes #65`, and `Part of #67`.

## Review Focus

1. An offline phone with a restored cache older than 2 hours shows "No monitor within 25 km" instead of its last reading (P4, D2). Test in Task 5: a snapshot whose stations were 10 minutes old at `asOf` and `now` 20 hours later resolves to `reading` with `stale: true` and the true age; Task 6 repeats it through the real query with all feeds failing.
2. "No monitor within 25 km" next to a live monitor that reports nothing. Test in Task 5: the only fresh monitor in range has every pollutant null → `no_reading` for it, never `no_monitor`.
3. A future-dated or unparsable `last_seen` is shown as fresh or as a number. Test in Task 5: a station place whose `last_seen` is 3 hours ahead is `stale: true` with `ageMinutes: Infinity`, and such a station is never chosen as nearest.
4. A fix is taken on every app open (#65), or a late fix overwrites a newer one. Tests in Task 4: a 9-minute-old fix → no current fix; a fix resolving after the 10 s timer is dropped.
5. A whole-list pass reruns on every render or clock tick (#67). Test in Task 6: with spies on `nearestStation` and `cityGroups`, re-rendering with the same data and minute calls neither; a minute tick calls neither; a new stations result calls each once.

## File structure

```text
packages/aqi/src/station.ts        + NOW_STALE_MINUTES
packages/aqi/src/geo.ts            + nearestCity, NearestCity
packages/aqi/src/index.ts          + exports
packages/aqi/test/station.test.ts  geo.test.ts  geo.property.test.ts (new)  station.property.test.ts (new)
app/package.json  pnpm-lock.yaml   + fast-check 4.10.2 (devDependency)
app/app.json                       expo-location plugin: locationFullAccuracyPermission false (D11)
app/src/platform/location.ts       Fix, Permission, LocationPlatform over expo-location
app/src/store/location.ts          createLocationStore, useLocationStore, isFixFresh, FIX_REUSE_MS, FIX_TIMEOUT_MS
app/src/hooks/useNow.ts            createMinuteClock, minuteClock, useNow
app/src/hooks/useLocation.ts       useLocation
app/src/hooks/useNearest.ts        StationsSnapshot, snapshotOf, useStationsSnapshot, staleAlternative, useStaleAlternative
app/src/hooks/useNowReading.ts     PlaceReading, NowState, selectReading, readingAt, resolvePlaceReading, deriveNowState, useNowReading
app/test/stations.ts               station builders and clock helpers for the tests
app/__tests__/{platformLocation,appConfig,useNow,locationStore,useLocation,resolvePlaceReading,nowReading.property,useNearest,useNowReading}.test.ts(x)
docs                               plan, spec and issue sync (Task 7)
```

## Interfaces

```ts
// packages/aqi/src/station.ts
/** Now's stale banner (owner decision, 23 October); STALE_MINUTES (120) still decides validity. */
export const NOW_STALE_MINUTES = 90;

// packages/aqi/src/geo.ts
export interface NearestCity {
  group: CityGroup;
  distanceKm: number;
}
/** The group whose centroid is closest to `at`, at any distance; earlier group wins a tie; null for none or a non-finite `at`. */
export function nearestCity(groups: readonly CityGroup[], at: LatLon): NearestCity | null;

// app/src/platform/location.ts
export interface Fix {
  lat: number;
  lon: number;
  /** Epoch milliseconds, as the OS stamped the fix. */
  at: number;
}
export interface Permission {
  granted: boolean;
  canAskAgain: boolean;
}
export interface LocationPlatform {
  getPermission(): Promise<Permission>; // getForegroundPermissionsAsync, never prompts
  requestPermission(): Promise<Permission>; // requestForegroundPermissionsAsync
  servicesEnabled(): Promise<boolean>; // hasServicesEnabledAsync
  lastKnownFix(maxAgeMs: number): Promise<Fix | null>; // getLastKnownPositionAsync({ maxAge })
  currentFix(): Promise<Fix>; // getCurrentPositionAsync({ accuracy: Balanced, mayShowUserSettingsDialog: false })
}
export const locationPlatform: LocationPlatform;

// app/src/store/location.ts
export const FIX_REUSE_MS = 10 * 60_000;
export const FIX_TIMEOUT_MS = 10_000;
/** 0 <= now - fix.at <= FIX_REUSE_MS. A fix from the future (clock moved back) is not fresh. */
export function isFixFresh(fix: Fix, now: number): boolean;
export type LocationStatus = 'idle' | 'asking' | 'granted' | 'denied' | 'unavailable';
export interface LocationSnapshot {
  status: LocationStatus;
  coords: LatLon | null;
  /** False after a permanent denial: request() cannot prompt, so offer the system settings. */
  canAskAgain: boolean;
  /** A fix is in flight. */
  locating: boolean;
}
export interface LocationState extends LocationSnapshot {
  /** Idempotent: reads the permission without prompting and locates when granted (D8, D9). */
  start(): void;
  /** User action: prompts if it can, then takes a current fix. */
  request(): Promise<LocationSnapshot>;
  /** Pull to refresh: a current fix when granted; never prompts. */
  refresh(): Promise<LocationSnapshot>;
}
export interface LocationDeps {
  platform: LocationPlatform;
  now: () => number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  appState: Pick<typeof AppState, 'currentState' | 'addEventListener'>;
}
export function createLocationStore(
  deps?: Partial<LocationDeps>,
): UseBoundStore<StoreApi<LocationState>> & { dispose(): void };
export const useLocationStore: ReturnType<typeof createLocationStore>;
/** The snapshot fields with useShallow, so app/src/hooks never imports zustand (P8). */
export function useLocationSnapshot(store: typeof useLocationStore): LocationSnapshot;

// app/src/hooks/useLocation.ts
/** Starts the shared store on first use; every caller sees the same fix. */
export function useLocation(store?: typeof useLocationStore): LocationSnapshot & Pick<LocationState, 'request' | 'refresh'>;

// app/src/hooks/useNow.ts
export interface ClockDeps {
  now: () => number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  appState: Pick<typeof AppState, 'currentState' | 'addEventListener'>;
}
export interface MinuteClock {
  subscribe(listener: () => void): () => void;
  /** Epoch ms floored to the minute; unchanged until the next tick. */
  getSnapshot(): number;
}
export function createMinuteClock(deps?: Partial<ClockDeps>): MinuteClock;
export const minuteClock: MinuteClock;
/** The same Date object for the whole minute. */
export function useNow(clock?: MinuteClock): Date;

// app/src/hooks/useNearest.ts
export interface StationsSnapshot {
  stations: readonly Station[];
  /** new Date(fetchedAt): selection runs as of this (D2). */
  asOf: Date;
  /** cityGroups(stations, asOf), default accept. */
  groups: readonly CityGroup[];
  failed: readonly ProviderId[];
  fetchedAt: number;
}
export function snapshotOf(result: StationsResult): StationsSnapshot;
/** One snapshot per stations result (memo on query.data). */
export function useStationsSnapshot(): {
  snapshot: StationsSnapshot | null;
  query: UseQueryResult<StationsResult>;
};
export function staleAlternative(
  snapshot: StationsSnapshot,
  station: Station,
  at: LatLon,
  now: Date,
): Nearest | null;
export function useStaleAlternative(station: Station | null, at: LatLon | null): Nearest | null;

// app/src/hooks/useNowReading.ts
export type PlaceReading =
  | {
      kind: 'reading';
      place: Place | null; // null: current location
      station: Station;
      stationKind: StationKind;
      at: LatLon | null;
      distanceKm: number | null;
      aqi: AqiResult;
      /** Unrounded; Infinity for a future or unreadable last_seen. Never render Infinity. */
      ageMinutes: number;
      /** isStale(station, now, NOW_STALE_MINUTES). */
      stale: boolean;
    }
  | {
      kind: 'city';
      place: CityPlace;
      city: string;
      group: CityGroup | null;
      average: CityAverage | null; // null: "No current reading"
      ageMinutes: number | null; // the oldest member's (D14)
    }
  | {
      kind: 'no_reading';
      place: Place | null;
      station: Station | null; // null: a saved station no longer in any feed (D6)
      at: LatLon | null;
      distanceKm: number | null;
      ageMinutes: number | null;
    }
  | {
      kind: 'no_monitor';
      place: PointPlace | null;
      at: LatLon;
      nearestCity: { city: string; group: CityGroup; distanceKm: number; aqi: AqiResult } | null;
    };
export type NowCommon = {
  /** The query failed but cached data is shown (P5: "could not refresh"). */
  offline: boolean;
  failedProviders: readonly ProviderId[];
  fetchedAt: number;
};
export type NowState =
  | { kind: 'loading' }
  | (PlaceReading & NowCommon)
  | { kind: 'denied'; reason: 'denied' | 'unavailable'; canAskAgain: boolean }
  | { kind: 'error'; message: 'errors.noData' };

/** A reading before ages: which monitor or city, and reading vs no_reading (decided by the value, not the age). */
export type Selection = DistributiveOmit<PlaceReading, 'ageMinutes' | 'stale'>; // DistributiveOmit from store/places.ts
/** The heavy pass, as of snapshot.asOf; memoise per [snapshot, place, coords]. */
export function selectReading(place: Place | null, snapshot: StationsSnapshot, coords: LatLon | null): Selection;
/** Ages and staleness against the live clock. */
export function readingAt(selection: Selection, now: Date): PlaceReading;
export function resolvePlaceReading(place: Place, snapshot: StationsSnapshot, coords: LatLon | null, now: Date): PlaceReading;
export function resolvePlaceReading(place: null, snapshot: StationsSnapshot, coords: LatLon, now: Date): PlaceReading;
export interface NowInputs {
  place: Place | null;
  location: LocationSnapshot;
  query: { status: 'pending' | 'error' | 'success'; data: StationsResult | undefined };
  snapshot: StationsSnapshot | null;
  now: Date;
}
export function deriveNowState(inputs: NowInputs): NowState;
export function useNowReading(): NowState;
```

Resolution rules (`selectReading` + `readingAt`):

- **Station place:** find `provider` + `stationId` in `snapshot.stations`. Missing → `no_reading`, `station: null`. Found with `computeAqi(concentrationsOf(s))` null → `no_reading` with it. Otherwise `reading`, at any age (D6). `at` is the user's `coords` (distance from the user) or `null`; `distanceKm` is `haversineKm(at, s)` when both are located, else `null`.
- **Point place, or current location (`place: null`):** `at` is the point or `coords`. `nearestStation(stations, at, asOf)` → `reading`. Otherwise `nearestStation(stations, at, asOf, { accept: (s, n) => !isStale(s, n) })` → `no_reading` with it. Otherwise `no_monitor` with `nearestCity(snapshot.groups, at)` and `cityAverage` of its group (skipped if null).
- **City place:** `findCity(snapshot.groups, place.city, { lat: place.lat, lon: place.lon })` → `city` with `cityAverage(group)`; null → `city` with `group`, `average` and `ageMinutes` all `null`.
- `ageMinutes` is `ageMinutes(s, now) ?? Infinity`; `stale` is `isStale(s, now, NOW_STALE_MINUTES)`.

---

### Task 1: `NOW_STALE_MINUTES` and `nearestCity` in `@airtruth/aqi`

**Files:**

- Modify: `packages/aqi/src/station.ts`, `packages/aqi/src/geo.ts`, `packages/aqi/src/index.ts`
- Test: `packages/aqi/test/station.test.ts`, `packages/aqi/test/geo.test.ts`, `packages/aqi/test/station.property.test.ts` (new), `packages/aqi/test/geo.property.test.ts` (new)

- [ ] **Step 1: Stub** `NOW_STALE_MINUTES = 0` and `nearestCity` returning `null`, and export both, so the tests fail on assertions.
- [ ] **Step 2: Write the failing tests**

```ts
// station.test.ts
test('NOW_STALE_MINUTES is 90, below STALE_MINUTES', () => {
  expect(NOW_STALE_MINUTES).toBe(90);
  expect(NOW_STALE_MINUTES).toBeLessThan(STALE_MINUTES);
});
test.each([[89, false], [90, false], [91, true]])(
  'isStale at NOW_STALE_MINUTES: %i minutes old is stale %s', ...);
// station.property.test.ts
test('anything stale for validity is stale for the Now banner', () => {
  fc.assert(fc.property(fc.integer({ min: -60, max: 600 }), (minutes) => {
    const s = stationSeen(NOW - minutes * 60_000);
    return !isStale(s, new Date(NOW)) || isStale(s, new Date(NOW), NOW_STALE_MINUTES);
  }));
});
test('the banner rule is exactly: older than 90 minutes, or more than 10 minutes ahead', ...); // minutes in [-60, 600]
// geo.test.ts
test('nearestCity picks the group whose centroid is closest and reports the distance', ...);
test('nearestCity finds a group at any distance', ...); // 1,000 km away
test('nearestCity keeps input order on equal distance', ...);
test('nearestCity returns null for no groups or a non-finite position', ...);
// geo.property.test.ts
test('nearestCity distance is the minimum haversine over all groups', () => {
  fc.assert(fc.property(fc.array(indiaPoint, { minLength: 1, maxLength: 30 }), indiaPoint, (centroids, at) => {
    const groups = centroids.map((c, i) => ({ city: `c${i}`, centroid: c, stations: [] }));
    const best = nearestCity(groups, at)!;
    return groups.every((g) => best.distanceKm <= haversineKm(at, g.centroid));
  }));
});
```

`indiaPoint` is `fc.record({ lat: fc.double({ min: 6, max: 37, noNaN: true }), lon: fc.double({ min: 68, max: 98, noNaN: true }) })`.

- [ ] **Step 3: Run** `pnpm --filter @airtruth/aqi exec vitest run test/station.test.ts test/geo.test.ts test/station.property.test.ts test/geo.property.test.ts` → the new tests FAIL on assertions.
- [ ] **Step 4: Implement.** `nearestCity` mirrors `nearestStation`'s guards (non-finite `at` → `null`; `>=` keeps the earlier group on a tie). JSDoc on `NOW_STALE_MINUTES` says why it is not `STALE_MINUTES`.
- [ ] **Step 5: Run** `pnpm --filter @airtruth/aqi test` → PASS.
- [ ] **Step 6: Commit** `feat(aqi): Now stale limit and nearest city`.

### Task 2: `fast-check`, the location wrapper and the iOS permission text

**Files:**

- Modify: `app/package.json`, `pnpm-lock.yaml`, `app/app.json`
- Create: `app/src/platform/location.ts`
- Test: `app/__tests__/platformLocation.test.ts`, `app/__tests__/appConfig.test.ts`

- [ ] **Step 1: Install** from the worktree root: `pnpm --filter @airtruth/app add -D fast-check@4.10.2`. Check that `git diff` shows only the app devDependency and lockfile importer lines, and no `minimumReleaseAgeExclude`.
- [ ] **Step 2: Stub** `locationPlatform` (every method rejects with `new Error('stub')`).
- [ ] **Step 3: Write the failing tests**

```ts
// platformLocation.test.ts — jest.mock('expo-location', () => ({ Accuracy: { Balanced: 3 }, getCurrentPositionAsync: jest.fn(), ... }))
test('currentFix asks for Balanced accuracy without the settings dialog and maps the fix', async () => {
  mocked.getCurrentPositionAsync.mockResolvedValue({ coords: { latitude: 28.6, longitude: 77.2 }, timestamp: 123 });
  await expect(locationPlatform.currentFix()).resolves.toEqual({ lat: 28.6, lon: 77.2, at: 123 });
  expect(mocked.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 3, mayShowUserSettingsDialog: false });
});
test('lastKnownFix passes maxAge and maps null to null', ...);
test('getPermission reads without prompting and maps granted and canAskAgain', ...);
test('requestPermission maps a permanent denial to canAskAgain false', ...);
test('servicesEnabled forwards hasServicesEnabledAsync', ...);
// appConfig.test.ts
test('the expo-location plugin ships no iOS full-accuracy text and no Always permission', () => {
  const [, options] = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-location');
  expect(options).toMatchObject({ locationFullAccuracyPermission: false,
    locationAlwaysAndWhenInUsePermission: false, locationAlwaysPermission: false });
});
```

- [ ] **Step 4: Run** `pnpm --filter @airtruth/app exec jest __tests__/platformLocation.test.ts __tests__/appConfig.test.ts` → FAIL on assertions.
- [ ] **Step 5: Implement** the wrapper (types from `expo-location` stay inside it) and add `"locationFullAccuracyPermission": false` to the plugin options (D11).
- [ ] **Step 6: Check the native config** from `app/`: `EXPO_OFFLINE=1 pnpm exec expo config --type introspect` (PowerShell: `$env:EXPO_OFFLINE='1'; pnpm exec expo config --type introspect`). Expected: `ios.infoPlist` has `NSLocationWhenInUseUsageDescription` with the AirTruth sentence and no `NSLocationTemporaryUsageDescriptionDictionary` or `NSLocationAlways*` keys; `android.permissions` still lists `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION`. Paste the relevant lines into the PR body and tick the #13 item.
- [ ] **Step 7: Run** `pnpm check` → green.
- [ ] **Step 8: Commit** `feat(app): expo-location wrapper and approximate location on iOS`.

### Task 3: The shared minute clock (#67)

**Files:**

- Create: `app/src/hooks/useNow.ts`
- Test: `app/__tests__/useNow.test.tsx`

- [ ] **Step 1: Stub** `createMinuteClock` (snapshot `0`, `subscribe` returns a no-op) and `useNow` (returns `new Date(0)`).
- [ ] **Step 2: Write the failing tests** (Jest modern fake timers; a fake `appState` whose listener the test drives)

```ts
test('the snapshot is the time floored to the minute and ticks at the next boundary', ...);
// now 12:00:30 → 12:00:00; advance 29 s → unchanged, listener not called; advance 1 s → 12:01:00, listener called once
test('no timer runs without subscribers', ...); // jest.getTimerCount() === 0 before subscribe and after the last unsubscribe
test('the clock stops ticking in the background and catches up on return', ...);
// background, advance 5 min → listener not called and no timer; 'active' → snapshot is the current minute, listener called once
test('useNow returns the same Date object within a minute and a new one after it', ...); // renderHook + rerender
test('property: for any start time the snapshot is a whole minute within the last 60 s', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 4e12 }), (t) => {
    const s = createMinuteClock({ now: () => t, appState }).getSnapshot();
    return s % 60_000 === 0 && t - s >= 0 && t - s < 60_000;
  }));
});
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/useNow.test.tsx` → FAIL on assertions.
- [ ] **Step 4: Implement** per D12 with `useSyncExternalStore`, and `useMemo(() => new Date(ms), [ms])`. The singleton uses the real `Date.now`, timers and `AppState`.
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat(app): shared minute clock that sleeps in the background`.

### Task 4: The location store and `useLocation` (#65)

**Files:**

- Create: `app/src/store/location.ts`, `app/src/hooks/useLocation.ts`
- Test: `app/__tests__/locationStore.test.ts`, `app/__tests__/useLocation.test.tsx`

- [ ] **Step 1: Stub** `isFixFresh` (returns `false`), `createLocationStore` (state `idle`, every action resolving the current snapshot) and `useLocation`.
- [ ] **Step 2: Write the failing tests.** A `fakePlatform()` returns `jest.fn`s with programmable answers; `now` is a variable the test moves; the timeout uses fake timers; a fake `appState` drives foregrounding. Each test calls `store.dispose()`.

```ts
test('property: isFixFresh holds exactly when 0 <= now - at <= 10 min', () => {
  fc.assert(fc.property(fc.integer({ min: -3_600_000, max: 7_200_000 }), (age) =>
    isFixFresh({ lat: 0, lon: 0, at: NOW - age }, NOW) === (age >= 0 && age <= FIX_REUSE_MS)));
});
test('a last known fix 9 minutes old is used and no current fix is requested', ...); // #65
test.each([['11 minutes old', 11], ['missing', null]])('a last known fix %s: one current fix is requested', ...); // #65
test('request() takes one current fix even with a recent fix', ...); // #65
test('start never prompts: an undetermined permission is denied with canAskAgain true', ...);
test('start is idempotent: two calls read the permission once', ...);
test('request() goes asking → granted and resolves with the coords', ...);
test('request() after a permanent denial resolves denied with canAskAgain false', ...);
test('a current fix slower than 10 s: previous coords kept, status granted', ...);
test('a current fix slower than 10 s with no earlier fix: unavailable', ...);
test('a fix that arrives after the timeout is dropped', ...); // resolve the hung promise later; coords unchanged
test('location services off: unavailable, and no fix is requested', ...);
test('a platform error gives unavailable and never rejects', ...);
test('foregrounding after 5 minutes reuses the fix; after 11 minutes locates again', ...);
test('permission revoked while in the background: denied and coords cleared', ...);
test('a request during an automatic locate shares one in-flight fix', ...);
// useLocation.test.tsx (jest.mock('../src/platform/location'))
test('useLocation starts the shared store once for two consumers', ...); // getPermission called once
test('useLocation re-renders with the coords once the fix arrives', ...);
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/locationStore.test.ts __tests__/useLocation.test.tsx` → FAIL on assertions.
- [ ] **Step 4: Implement** per D8–D10. The singleton is `createLocationStore()` with the real wrapper, `Date.now`, timers and `AppState`; its `AppState` subscription is made by the first `start()`. `useLocation` calls `store.getState().start()` in an effect and reads the fields through `useLocationSnapshot(store)`, which applies `useShallow` inside `app/src/store/`.
- [ ] **Step 5: Run** → PASS, then `pnpm check` → green.
- [ ] **Step 6: Commit** `feat(app): shared location store that reuses a recent fix`.

### Task 5: Snapshot and place resolution

**Files:**

- Create: `app/src/hooks/useNearest.ts`, `app/src/hooks/useNowReading.ts` (the pure parts), `app/test/stations.ts`
- Test: `app/__tests__/resolvePlaceReading.test.ts`, `app/__tests__/nowReading.property.test.ts`, `app/__tests__/useNearest.test.tsx`

`app/test/stations.ts` exports `NOW` (fixed epoch ms), `seen(minutesAgo, from = NOW)` (an ISO string with `+05:30`), `station(overrides)` (a CPCB reference station in Delhi with `pm25: 50`), `northOf(at, km)` and `snap(stations, asOfMs = NOW, failed = [])` (calls `snapshotOf`).

- [ ] **Step 1: Stub** `snapshotOf` (empty groups), `selectReading`, `readingAt` and `resolvePlaceReading` (always `no_monitor` with `nearestCity: null`), and `staleAlternative` (always `null`).
- [ ] **Step 2: Write the failing tests**

```ts
// resolvePlaceReading.test.ts
test('current location with a reporting monitor 3 km away → reading with distance, kind, AQI and age', ...);
test('the only fresh monitor within 25 km has every pollutant null → no_reading for it, not no_monitor', ...);
test('nothing within 25 km → no_monitor with the nearest city, its distance and its average', ...);
test('no city anywhere → no_monitor with nearestCity null', ...);
test('a point place resolves from the point, not from the user', ...);
test('a station place gets that station even when another is closer', ...);
test('a station place 3 hours old with a value → reading, stale, the number kept', ...);
test('a station place with no usable value → no_reading with the station', ...);
test('a station place missing from the feed → no_reading with station null', ...); // D6
test('a station place measures distance from the user, or null without coords', ...);
test('a city place → city with findCity\'s group and its average; ageMinutes is the oldest member\'s', ...);
test('a city place with no reporting group within 50 km → city with group and average null', ...);
test.each([[89, false], [90, false], [91, true]])('a reading %i minutes old is stale %s', ...);
test('a station place 3 hours in the future is stale with ageMinutes Infinity; such a station is never nearest', ...);
test('selection is as of the snapshot: a 20-hour-old cache still resolves, stale, with its true age', ...); // Review Focus 1
test('readingAt only re-ages: the same selection at a later minute changes ageMinutes and stale, not the station', ...);
test('snapshotOf builds cityGroups once, as of fetchedAt', ...);
// useNearest.test.tsx (staleAlternative is pure; the hook part uses a mocked useAllStations)
test('a 100-minute-old station that is the only one in range has no alternative', ...);
test('the alternative skips the station itself and monitors 90–120 minutes old, and returns a live one', ...);
test('the alternative uses the live clock, not the snapshot', ...);
test('useStaleAlternative is null for a null station or position', ...);
test('useStationsSnapshot returns the same snapshot until the query data changes', ...);
// nowReading.property.test.ts
test('distance: one reporting station d km away → reading iff haversine <= 25, else no_monitor', () => {
  fc.assert(fc.property(fc.double({ min: 0, max: 60, noNaN: true }), (d) => {
    const s = station({ ...northOf(HOME, d) });
    const r = resolvePlaceReading(null, snap([s]), HOME, new Date(NOW));
    return r.kind === (haversineKm(HOME, s) <= NEAREST_MAX_KM ? 'reading' : 'no_monitor');
  }));
});
test('age: a station a minutes old at asOf is chosen iff a <= 120, and stale iff its age at now > 90', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 240 }), fc.integer({ min: 0, max: 180 }), (a, later) => {
    const s = station({ last_seen: seen(a) });
    const r = resolvePlaceReading(null, snap([s]), HOME, new Date(NOW + later * 60_000));
    if (a > STALE_MINUTES) return r.kind !== 'reading';
    return r.kind === 'reading' && r.stale === (a + later > NOW_STALE_MINUTES);
  }));
});
test('clock skew: last_seen up to 10 minutes ahead reads as age 0; further ahead is never chosen', ...); // offsets in [-30, 0] min
test('ageMinutes in a reading is never negative or NaN', ...);
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/resolvePlaceReading.test.ts __tests__/nowReading.property.test.ts __tests__/useNearest.test.tsx` → FAIL on assertions.
- [ ] **Step 4: Implement** the resolution rules above, D2, D3, D6, D14 and D15. `selectReading` never reads the live clock; `readingAt` never scans the station list.
- [ ] **Step 5: Run** → PASS, then `pnpm check` → green.
- [ ] **Step 6: Commit** `feat(app): place reading resolution as of the station snapshot`.

### Task 6: `useNowReading`, memoisation and the R6 failure modes

**Files:**

- Modify: `app/src/hooks/useNowReading.ts` (`deriveNowState`, `useNowReading`)
- Test: `app/__tests__/useNowReading.test.tsx`

- [ ] **Step 1: Stub** `deriveNowState` (always `loading`) and `useNowReading` (calls it).
- [ ] **Step 2: Write the failing tests**

```ts
// deriveNowState (pure)
test('no place and location idle or asking → loading', ...);
test('denied with no places → denied with its canAskAgain', ...);
test('no place, granted, first fix in flight → loading', ...);
test('no place and location unavailable → denied, reason unavailable', ...);
test('a selected place resolves while location is denied', ...);
test('a selectedKey naming no place counts as no place', ...);
test('no data yet → loading; no data and the query failed → error errors.noData', ...);
test('query error with cached data → offline: true and the cached reading', ...);
test('failed providers surface as failedProviders, and fetchedAt is the snapshot\'s', ...);
// the hook (QueryClientProvider + ApiDepsContext from app/test/apiFakes.ts;
// jest.mock('../src/platform/location') granted with a fix; jest.mock('../src/hooks/useNow') to a controllable Date)
test('R6 worker unreachable → reading through the direct handshake', ...);
test('R6 OAQ 403 on a feed → one re-handshake, then reading', ...);
test('R6 one of five feeds answers 500 → reading from the other four, failedProviders [airview]', ...);
test('R6 all feeds failing with no cache → error errors.noData', ...);
test('R6 all feeds failing after a 20-hour-old cached result → offline reading, stale', ...); // Review Focus 1
test('selecting a place switches the state; removing it falls back to the current location', ...); // real places store over createMMKV()
// #67 (jest.mock('@airtruth/aqi') with requireActual and jest.fn wrappers around nearestStation and cityGroups)
test('re-rendering with the same data, inputs and minute calls neither nearestStation nor cityGroups', ...);
test('a minute tick re-ages the reading without calling nearestStation or cityGroups', ...);
test('a new stations result calls cityGroups once and nearestStation once', ...);
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/useNowReading.test.tsx` → FAIL on assertions.
- [ ] **Step 4: Implement** per D7 and D13. `useNowReading` reads `useStationsSnapshot()`, `useLocation()`, the selected place from `usePlaces`, and `useNow()`.
- [ ] **Step 5: Run** → PASS, then `pnpm check` → green.
- [ ] **Step 6: Commit** `feat(app): location and now-reading resolution`.

### Task 7: Device check, docs, PR

**Files:**

- Modify: `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`, `docs/superpowers/specs/2026-10-22-airtruth-design.md`, this plan (ticks)

- [ ] **Step 1: Device check** on the Task 12 development build (no rebuild, P9), with Metro serving this branch (`expo start --dev-client`, `REACT_NATIVE_PACKAGER_HOSTNAME`, device-testing notes). There is no Now UI until Task 14, so temporarily render `JSON.stringify(useNowReading())` and `useLocation().status` in `app/app/(tabs)/index.tsx`, and never commit that edit. Check on the phone: a fresh install shows `denied` with `canAskAgain: true` and no prompt; tapping a temporary button calling `request()` prompts, then shows `reading` with a Delhi-area monitor; choosing "approximate" also gives a reading; airplane mode then a reload shows `offline: true` with the cached reading; denying twice gives `canAskAgain: false`; location services off gives `unavailable` without a system dialog. Revert `index.tsx` (`git diff` empty for it) and record the outcomes in the PR body.
- [ ] **Step 2: Docs sync** (CLAUDE.md: interfaces changed here).
  - Master plan, Task 13: replace the Interfaces block with a summary of this plan's interfaces and a pointer to it (as Tasks 11 and 12 do); Files gain `app/src/platform/location.ts`, `app/src/store/location.ts`, `app/src/hooks/useNow.ts`, `app/app.json`, the `@airtruth/aqi` changes and the test files; the `useLocation` line follows D9 (#65); the tests line says `failedProviders` (D4) and 89/90/91 minutes.
  - Task 14: `failedProviders` replaces `partial`; the denied state has `reason` and `canAskAgain` ("Open settings" through `Linking.openSettings()` when it is false; "Turn on location" for `unavailable`); `useStaleAlternative(state.station, state.at)`; pull to refresh calls `refetch()` and `useLocation().refresh()`; `offline` means "could not refresh" (P5) until NetInfo; `errors.noData` and the rest of the Now copy go into `en.json` there; "updated at" reads `fetchedAt` and names `failedProviders` (#73).
  - Task 15: `resolvePlaceReading(place, snapshot, coords, now)` from `useStationsSnapshot()` (D3), each row memoising `selectReading` per data update and `readingAt` per `useNow()` minute; the pinned row is `resolvePlaceReading(null, …)`.
  - Task 16: `userLocation` from `useLocation().coords`; build the feature collection per data update, `param` and `useNow()` minute (the Task 16 part of #67).
  - Task 17: for a city place, the worst station of `state.group` (null group: the empty state).
  - Task 18: "Allow location" calls `request()` and saves "Home" from the returned `coords`.
  - File structure: `src/hooks/{useLocation.ts,useNearest.ts,useNowReading.ts,useNow.ts}`, `src/store/{…,location.ts}`, `src/platform/location.ts`.
  - Spec §7.1: offline shows the monitor chosen when the data was fetched, with its real age (D2); the location-denied state covers a permanent denial (open settings) and location services off; §14: the location is kept in memory only, and approximate location is enough (D11).
- [ ] **Step 3: Run** `pnpm format`, then `pnpm check` → green.
- [ ] **Step 4: Commit** `docs(docs): sync plan and spec for location and now-reading`. Push, and open the PR titled `feat(app): location and now-reading resolution` with `Closes #13`, `Closes #65` and `Part of #67`, the D11 introspect lines and the device-check outcomes. Write the body to a file and pass it with `gh pr create --body-file`.
- [ ] **Step 5: Issues.** Comment on #13 that its "61 minutes" criterion is superseded by the 90-minute owner decision (D20) and tick its iOS item; comment on #67 which parts this PR closes (D13) and that Tasks 15 and 16 own the rest; note on #73 that `fetchedAt` is exposed for Task 14 (D19). Then run the final Fable review.
