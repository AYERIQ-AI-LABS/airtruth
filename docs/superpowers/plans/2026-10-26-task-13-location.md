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
5. **P5: TanStack Query error states.** A refetch that fails keeps the old `data` and sets `status: 'error'`. TanStack's `onlineManager` treats React Native as always online (Task 11, D11), so with no network the refetch runs, fails as `ApiError(0, 'network')`, and the query ends in `error` beside its cached `data`. All five feeds returning 500 ends the same way, so `offline` really means "could not refresh". Task 14 words it that way, and Task 16 keeps it so when it wires NetInfo (`offlineFirst`, Task 16 plan D20).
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
| D3  | `resolvePlaceReading`'s signature | (a) The master plan's `(place, stations, coords, now)`, rebuilding `cityGroups` on every call. (b) The same with an optional fifth `groups`. (c) `(place, snapshot, coords, now)` with `StationsSnapshot = { stations, asOf, groups, byId, failed, fetchedAt }`, built once per stations result by `snapshotOf`. **Recommended (c).** Task 15 calls it once per Places row and Search result, and (a) would rebuild every city group for each row (#67). `snapshotOf` caches in a module-level `WeakMap<StationsResult, StationsSnapshot>` keyed on the result object, so every consumer of the same data (Now, ten Places rows, Search) shares one `cityGroups` pass, not one per hook instance (review R1). `byId` is a `Map` keyed `${provider}:${id}`, built in the same pass, so a station place is a lookup, not a scan (review R13). It is split into `selectReading(place, snapshot, coords)` (the heavy pass, as of `asOf`) and `readingAt(selection, now)` (ages only), so a row can memoise the first per data update. Task 15's text is updated. D3 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D4  | The "partial feeds" flag | (a) The master plan's `partial: true`. (b) `failedProviders: readonly ProviderId[]`, empty when all five loaded. **Recommended (b).** "Partial" already means `complete: false` on an AQI (`.claude/rules/app.md`: label it partial), and a second meaning on the same screen would confuse Task 14. The list also names the network, so Task 14 can say which one did not refresh, and Task 21 can attribute it. It sits on every data state, including `no_monitor`, where a failed network can be the reason nothing is nearby. D4 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D5  | `NowState` additions | The master plan's union, plus: `place` on `no_reading` and `no_monitor` (the header shows the place name in every state, spec §7.1); `at: LatLon` on `reading` and `no_reading` (the position the reading is for, the station itself for a station place, which `useStaleAlternative` measures from; code review 1, I1). A station place's `distanceKm` is the user's distance to that position, including the saved position when the feed record has lost its coordinates, and `null` only without the user's location (code review 2, N-3); `group` on `city` (Task 17 picks the city's worst station from it) and `ageMinutes: number \| null` there (`null` with no group); `group` on `nearestCity` (Task 14's "open that city" saves its centroid); and `offline`, `failedProviders` and `fetchedAt` on every data state (Task 14's "updated at" line). Options: (a) keep the master plan's shape and make Task 14 re-derive these; (b) add them. **Recommended (b).** D5 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D6  | A saved station missing from the feed | A station place whose `provider`/`stationId` is no longer in any feed (removed or renamed by OAQ). Options: (a) `error`; (b) `no_monitor`; (c) `no_reading` with `station: null`. **Recommended (c):** the place still exists and has a name, nothing is wrong with the app, and "No reading" is the honest copy. `no_monitor` would wrongly say nothing is within 25 km. A found station with no usable value, at any age, is also `no_reading` (with the station). A found station with a value is `reading`, even when older than 2 hours, with `stale: true`: the user chose that monitor, and spec §7.1 keeps the number visible under the banner. D6 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D7  | State precedence | `deriveNowState` works in two stages (review R6). **Stage 1, the subject:** a selected place, with or without location; else the current location when `granted` or `asking` with `coords` (a re-ask keeps the reading on screen, code review 2, M-3); a point or city place reads nothing from the location and a station place only its coordinates, so a new fix re-resolves neither a point nor a city place (code review 2, M-4); else no subject: location `idle` or `asking`, or `granted` while the first fix is in flight, is `loading`; `denied` is `{ kind: 'denied', reason: 'denied', canAskAgain }`; `unavailable` is `{ kind: 'denied', reason: servicesEnabled ? 'no_fix' : 'services_off', canAskAgain }` (review R4: "Turn on location" is the right copy only for `services_off`; `no_fix` covers a slow fix and a platform error). **Stage 2, the data, for any subject:** no data yet is `loading` while pending and `{ kind: 'error', message: 'errors.noData' }` once the query has failed, so a selected place with a failed query and no cache is `error`, never `loading`; a successful result with no stations at all is also `error` `errors.noData` (review R9: "No monitor within 25 km" would state the wrong cause); otherwise the resolved state with `offline: query.status === 'error'`. Options: (a) data first, then location; (b) this order. **Recommended (b):** the denied banner and its place picker need no data, so they never wait behind a failing feed. A `selectedKey` that names no place counts as no place. `selectReading(null, snapshot, null)` is unreachable from `deriveNowState` and throws (review R12). D7 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D8  | Location state | (a) Per-hook React state: each of Now, Places, Map and onboarding would take its own fix. (b) One shared store. **Recommended (b):** `createLocationStore(deps)` in `app/src/store/location.ts` (P8), singleton `useLocationStore`, read by `useLocation()`. Statuses are the master plan's `idle \| asking \| granted \| denied \| unavailable`. A never-asked permission is `denied` with `canAskAgain: true`, so Now offers "Use my location"; a permanent denial is `denied` with `canAskAgain: false`, so Task 14 offers "Open settings" (`Linking.openSettings()`, both platforms; iOS never shows the prompt twice). The store never prompts by itself: only `request()` does, which a user tap calls (Now's banner, Task 18's "Allow location"). `request()` and `refresh()` resolve to the resulting `LocationSnapshot`, so Task 18 can save "Home" from the returned coordinates. `LocationSnapshot.servicesEnabled` (true until a check says otherwise) tells `services_off` apart from `no_fix` (D7, review R4). Coordinates live in memory only and are never written to MMKV (spec §14). D8 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D9  | Taking a fix (#65) | On an automatic locate (first use, app foreground): reuse the store's own fix when `isFixFresh` (0 ≤ now − `fix.at` ≤ 10 minutes); else ask the platform for the last known fix with `maxAge: 600_000` and use it when `isFixFresh` with the injected clock; else take a current fix. `request()` and `refresh()` (pull to refresh) always take a current fix. A current fix uses `Accuracy.Balanced` and is raced against a 10 s timer (P1). The timer only ends the waiting: on a timeout or error the store keeps its previous coordinates, if any, with status `granted`; otherwise status `unavailable`. A fix that arrives after the timer is still applied (status `granted`) when no newer locate has begun since; only a fix from a superseded locate is dropped (generation counter; review R3: a Balanced cold start indoors often takes 12–20 s). On automatic locates and `refresh()`, location services off is checked first (`servicesEnabled`) and gives `unavailable` with `servicesEnabled: false` without waiting 10 s, and the current fix runs with `mayShowUserSettingsDialog: false`, so no system dialog appears unasked. `request()`, a user tap, skips that check and asks with `mayShowUserSettingsDialog: true`, so Android can offer its "turn on location" dialog, the only in-app recovery from services off (review R5; `Linking.openSettings()` opens the app's settings, not Location); when that fix fails, it then reads `servicesEnabled` to set the reason. A fix dated in the future (clock moved back) is not fresh. Concurrency (review R8): an automatic locate joins whatever locate is in flight; `request()` and `refresh()` join an in-flight current fix but supersede an in-flight last-known lookup (they bump the generation and take their own current fix), so a user tap never ends with a 9-minute-old fix. Options: (a) as the master plan says (last known, then always a current fix); (b) this. **Recommended (b)**, which is #65's fix. D9 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D10 | Foreground | The store listens to `AppState`. On `active` it re-reads the permission without prompting: revoked → `denied` and the coordinates are cleared; granted (including granted in system Settings while away) → an automatic locate, which D9 makes free when the fix is under 10 minutes old. A re-grant after a denial turns `granted`, with `locating: true`, at once, and so does a return with location services back on; only the first open (`idle`) and a foreground with services still off wait for the fix before reading `granted` (code review 1, I7; code review 2, I-1). A permission call that throws keeps an existing fix (code review 2, I-2). Options: (a) only on mount; (b) this. **Recommended (b):** a user who changes the permission in Settings and comes back sees it at once. D10 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D11 | iOS precise location (#13) | (a) Keep Expo's generic "Allow $(PRODUCT_NAME) to access your precise location". (b) Write an AirTruth sentence for it. (c) Set `"locationFullAccuracyPermission": false` so the key is not shipped, and accept approximate location. **Recommended (c).** The nearest monitor is chosen within 25 km and the spec's tip says the number comes from the nearest monitor, not your street. Approximate (iOS reduced, Android coarse) is a few kilometres, and the app never asks to upgrade it. Android keeps requesting both permissions, so its dialog still offers precise or approximate. Check with `EXPO_OFFLINE=1 pnpm exec expo config --type introspect`: `ios.infoPlist` has `NSLocationWhenInUseUsageDescription` and neither `NSLocationTemporaryUsageDescriptionDictionary` nor `NSLocationDefaultAccuracyReduced` (the plugin sets the latter only with `isIosReducedAccuracyByDefault`; without it the iOS prompt still offers Precise, review R17), and the Android permissions are unchanged. D11 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D12 | The clock (#67) | (a) `new Date()` per render, which breaks every memo. (b) Per-component intervals, which drift apart. (c) One shared minute clock. **Recommended (c):** `createMinuteClock(deps)` and the singleton behind `useNow(): Date`. The value is the current time floored to the minute, so it is equal within a minute and memo keys hold. It ticks at each minute boundary while it has subscribers and `AppState` is `active`, stops in the background, and catches up at once on return. The snapshot is a stored value, because `useSyncExternalStore` needs `getSnapshot` to return the same value until `subscribe` notifies (review R7). It is recomputed on construction, on each tick, on `active`, and when the subscriber count goes from 0 to 1; each recompute notifies only when the value changed. `useNow` returns the `Date` through a `useMemo` keyed on that number, so each hook instance keeps the same object until the minute changes. Tasks 15 and 16 use the same hook. D12 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D13 | Memoisation (#67, Task 13 part) | `snapshotOf` builds the snapshot (one `cityGroups` pass) once per `StationsResult` object, cached in a `WeakMap` shared by every hook instance (D3, review R1); `useStationsSnapshot` just calls `snapshotOf(query.data)`. `useNowReading` memoises `selectReading` on `[snapshot, place, coords]` and `readingAt` on `[selection, now]`. `useStaleAlternative` memoises on `[snapshot, station, at, now]` and runs only for a stale reading. #67's done-when says a minute tick recomputes `nearestStation` once; under D2 a tick recomputes ages only and `nearestStation` not at all, which meets its aim with less work. #67 stays open for its Task 15 and Task 16 parts. Options: (a) memo per render inputs only; (b) this. **Recommended (b).** D13 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D14 | City place age | A city's average mixes stations of different ages. Options: (a) the newest member's age; (b) the oldest member's; (c) none. **Recommended (b):** "updated 40 min ago" then never overstates how fresh the average is. A city state has no `stale` flag: every member was reporting as of `asOf`, and the 90-minute banner is about one monitor being down. `ageMinutes` is `Infinity` if any member is future-dated, which `isReporting` makes unreachable for a parsed feed. D14 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D15 | Stale alternative | `staleAlternative(snapshot, station, at, now)` returns `nearestStation(snapshot.stations, at, now, { accept: (s, n) => !(s.provider === station.provider && s.id === station.id) && !isStale(s, n, NOW_STALE_MINUTES) && isReporting(s, n) })`, within the default 25 km, with the live `now` (D2). `at` is the reading's `at`, the position the reading is for: the current location, a point place, or, for a station place, the station itself (its saved position if the feed lost its coordinates). So a stale station place is offered the live monitor near the station, never one near the user: a Delhi user's stale Mumbai station gets a Mumbai alternative (code review 1, I1, owner's coordinator ruling; this replaces the first draft's "`at` is the user's coords", which review R2 had patched with a null fallback). The station place's `distanceKm` stays the user's distance to it, `null` without location. `useStaleAlternative(station, at)` still falls back to the station's position for a null `at`, returns `null` for a `null` station, a station not stale at 90 minutes, or no position at all, so Task 14 calls it unconditionally. Options: (a) fold the alternative into `NowState`; (b) the master plan's separate hook. **Recommended (b)**, which keeps the per-minute lookup out of every non-stale render. D15 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D16 | What `useNearest.ts` holds | The master plan names the file but gives no `useNearest` interface. Options: (a) a `useNearest(coords)` hook; (b) the shared snapshot hook and the stale alternative, with no `useNearest` hook. **Recommended (b):** every consumer of "nearest" goes through `resolvePlaceReading`, so a separate hook would be a second path that could drift. The file keeps its name so the master plan's file map still holds. D16 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D17 | Property tests in the app | `fast-check` is a `packages/aqi` devDependency only. Options: (a) only example tests in the app; (b) add `fast-check@4.10.2` (exact, already in the lockfile, so no release-age wait and no `minimumReleaseAgeExclude`) to `app` devDependencies. **Recommended (b)** (CLAUDE.md: property tests where an input range matters: distance, age, fix age, the minute clock). JavaScript only, no native change. D17 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D18 | R6 scope here | R6 asks for tests of worker down, OAQ 403, OAQ 500, partial feeds and offline. Options: (a) mock `useAllStations` everywhere; (b) mock it for the state-machine tests, and run the R6 cases through the real `useAllStations`, `fetchAllStations`, `getSignature` and `fetchJson` with a URL-routed fake `fetch` (`app/test/apiFakes.ts`), asserting the resulting `NowState`. **Recommended (b)**: it proves the documented behaviour end to end on the app side. The worker's own failure suites and the chaos suite stay in Task 23, which also cites R6. Wiring NetInfo for true offline detection stays with Task 14 (Task 11, D11). No accepted-risks entry is needed. D18 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D19 | Issues #20 and #73 | #20's open items (dark navigation bar on a live theme change, largest font with real content) belong to Tasks 16 and 14–15; nothing moves here. From #73 only the `fetchedAt` note touches this task: `NowState` exposes `fetchedAt` and `failedProviders` (D4, D5), so Task 14 can word "Updated …" honestly when a provider was carried forward. #73's other items stay in Task 11's follow-up. Options: (a) fix #73's API items here; (b) leave them. **Recommended (b)**: they are API-client fixes with their own tests, and folding them in would collide with Task 11b's edits. D19 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D20 | The stale threshold in #13's text | Issue #13's acceptance criteria say "`last_seen` 61 minutes → `stale: true`"; the master plan, spec §7.1 and the owner's decision of 23 October say 90 minutes. Options: (a) follow the issue; (b) follow the plan. **Recommended (b)**: the tests pin 89 → fresh, 90 → fresh, 91 → stale (strictly greater, as `isStale` is), and the PR comments on #13 that its "61" predates the owner decision. D20 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D21 | Enforcing the zustand boundary | Task 12's "only `app/src/store/` imports `zustand`" is not lint-enforced (`eslint.config.js` restricts only `expo-*`). Options: (a) leave it to review; (b) a `no-restricted-imports` pattern for `zustand` and `zustand/**` on `app/src/**` and `app/app/**` outside `app/src/store/**`, proven with `pnpm lint:smoke`. **Recommended (b)** (review R15). It lands in Task 2. In flat config a later block's `no-restricted-imports` replaces an earlier one for the same file instead of merging, so a separate zustand block would silently lift the `expo-*` rule from every app file. The rule is therefore one shared pattern list in three non-overlapping blocks: app files outside `platform/` and `store/` get both patterns, `app/src/platform/**` gets the zustand pattern only, and `app/src/store/**` the `expo-*` pattern only. The smoke cases pin all three, plus the existing component case still reporting its two `expo-location` imports. D21 — recommended option taken; owner delegated decisions on 26 Oct 2026. |
| D22 | Foreground locate with nothing showing location | The store re-locates on every foreground (D10) even when no screen shows the current location (a saved place is selected). D9 makes it free under 10 minutes and cheap otherwise. Options: (a) locate only while a coordinates consumer is mounted; (b) accept it for 1.0 and record a follow-up. **Recommended (b)** (review R14): (a) needs consumer counting across Now, Places and Map, which do not exist yet. The follow-up is noted on #65. D22 — recommended option taken; owner delegated decisions on 26 Oct 2026. |

## Fable review (26 October)

An independent Fable review of the first draft (commit `c96ffe2`) found no Critical issues, 8 Important and 9 Minor. The owner's instruction was to fix every finding. All 17 were applied:

| Review | Finding | Where applied |
| ------ | ------- | ------------- |
| R1 | The snapshot was memoised per hook instance, so ten Places rows would run `cityGroups` ten times | D3, D13: `snapshotOf` caches in a module-level `WeakMap`; test "two hooks … same snapshot … cityGroups runs once" |
| R2 | A station place with location denied never got a stale alternative | D15, interfaces: `useStaleAlternative` falls back to the station's position; Task 5 test |
| R3 | A fix after the 10 s timer was thrown away even when nothing newer existed | D9: the timer only ends the waiting; Review Focus 4; Task 4 tests |
| R4 | `unavailable` lumped services off with no fix and platform errors | D7, D8: `servicesEnabled` on the snapshot, reasons `services_off` and `no_fix`; Task 6 test; Task 14 sync |
| R5 | `mayShowUserSettingsDialog: false` on a user tap removed the only recovery from services off | D9, interfaces: `currentFix({ allowSettingsDialog })`, true only for `request()`; Task 2 and Task 4 tests |
| R6 | D7's order was ambiguous for a selected place with no data | D7 restated in two stages; Task 6 test "place + error + no cache → error" |
| R7 | The clock's cached snapshot and the resubscribe path were unspecified | D12; Task 3 tests |
| R8 | Joining any in-flight locate let a user tap end with a 9-minute-old fix | D9 concurrency rule; two Task 4 tests |
| R9 | An empty successful feed became "No monitor within 25 km" | D7; Task 6 test |
| R10 | The distance property's oracle was the implementation's own haversine | Task 5: it also asserts `distanceKm` and an inclusive 25 km boundary |
| R11 | "Real places store over createMMKV()" did not match the singleton the hook reads | Task 6: the tests drive the `usePlaces` singleton through `getState()` |
| R12 | `selectReading(null, _, null)` was unspecified | D7, interfaces: it throws; Task 5 test |
| R13 | The station-place lookup was a linear scan | D3, interfaces: `byId`; Task 5 test |
| R14 | The foreground locate runs with nothing showing the location | D22: accepted for 1.0; follow-up noted on #65 |
| R15 | "zustand only in app/src/store/" was not lint-enforced | D21; Task 2 Step 7 with `pnpm lint:smoke` |
| R16 | The Task 14 sync missed the `useStaleAlternative` rename and the reasons | Task 7 Step 2, Task 14 bullet |
| R17 | D11's check did not confirm `NSLocationDefaultAccuracyReduced` is absent | D11; Task 2 Step 6 |

## Implementation notes (26 October)

Built natively and test-first in this worktree, one commit per sub-task. Where the build differed from the text above:

1. **`start()` returns the resulting `LocationSnapshot`** (the interface said `void`), so tests and Task 18 can await it. It stays idempotent: a second call returns the first call's promise.
2. **`refresh()` also retries from `unavailable`.** `unavailable` is a granted permission without a fix, so pull to refresh after a timeout must try again. The "a fix from a superseded locate is dropped" test found this; "refresh() retries after a fix timed out" pins it.
3. **Foregrounding while the prompt is open does not re-check the permission.** iOS sends `inactive` then `active` around its system alert, and the re-check would read "undetermined" and overwrite `asking` with `denied`. Pinned by "foregrounding while the permission prompt is open does not override it".
4. **The in-flight entry is registered before its locate runs.** Otherwise `request()`, which has no await before its current fix, marked the previous entry as `current` and a following `refresh()` took a second fix. Pinned by "a refresh during a request's current fix joins it".
5. **`useStaleAlternative` returns null unless the station is stale at 90 minutes**, so Task 14 can call it on every render and the per-minute lookup runs only for a stale reading (D13).
6. **The memoisation tests are their own file**, `useNowReading.memo.test.tsx`, because they mock `@airtruth/aqi` (Babel's re-export getters cannot be spied on) and `useAllStations`. The R6 tests in `useNowReading.test.tsx` use the real `useAllStations` and mock only `useLocation` (tested on its own) and `useNow`. A mutation check (adding `now` to the selection memo's dependencies) made the minute-tick test fail, as it should.
7. **One test oracle was corrected before it first passed:** the `no_monitor` test compared `nearestCity.aqi` with `computeAqi`, but a city average has no per-pollutant split (`subIndices: {}`, Task 3). It now compares with `cityAverage` and checks the number.
8. **The Task 4 commit was amended once before the first push:** the test file's fake platform needed the `jest.Mocked` type and two lint fixes, which `pnpm check` caught after the commit had been made. Nothing red was pushed.
9. **`pnpm lint:smoke` now has 16 cases** (4 new for D21). The three `no-restricted-imports` blocks share one pattern list.
10. **Not run tonight:** the Task 7 Step 1 device check (no phone attached). The introspect check in Task 2 Step 6 did run: the iOS Info.plist lists only `NSLocationWhenInUseUsageDescription` (before the change it also had `NSLocationTemporaryUsageDescriptionDictionary`), and the Android permissions are identical before and after.

## Code review 1 (26 October)

A Fable review of the built code (`8da3a75`) found 7 Important, 11 Minor and 5 Nits. All were applied, test-first. Each invariant that only needed a test was checked by removing the guarded line: every one of those tests failed under the mutation and passed with the line restored.

| Finding | Outcome |
| ------- | ------- |
| I1 | Applied (coordinator ruling). A station place's `at` is the station (its saved position if the feed lost it), so its stale alternative is near the station; `distanceKm` stays the user's. `at` is now `LatLon`, never null, on `reading` and `no_reading`. D5, D15, the interfaces and master Task 14 updated. Test: a stale Mumbai station place for a Delhi user is offered the monitor 3 km from the station, not the one 3 km from the user. |
| I2 | Test added: a permission read that lands while the prompt is open leaves `asking`, and the tap still lands `granted`. Mutation caught. |
| I3 | Test added: a revoke during the request-mode services read survives it. Mutation caught. |
| I4 | The revoke test now re-grants and checks a new fix is taken. Mutation (`fix = null` removed) caught. |
| I5 | Test added: granted, coordinates, `locating: true` → `reading`, not `loading`. Mutation caught. |
| I6 | Test added: a saved station whose feed record has no location → `distanceKm: null`, never NaN. Mutation caught. |
| I7 | Fixed: `check()` no longer sets `granted` before a fix; `apply()` does. The first locate's status stays `idle`, and a foreground with services off stays `unavailable`. The 10 s timeout test now expects `idle` while locating; that is the behaviour change, not a weakened test. |
| M8 | Fixed: a superseded locate's promise resolves with its successor's (`next` chain). |
| M9 | Fixed: a second `request()` while asking returns the first. |
| M10 | Fixed: one shared `LOADING`. Mutation caught. |
| M11 | Fixed: one pipeline, `stage` → `selectionOf` → `compose`, used by `deriveNowState` and, with memos, by `useNowReading`. The selection memo now keys on the staged target, which also changes with the query status; a status change (success to error) is rare and costs one `nearestStation` pass. |
| M12 | Fixed: the in-flight entry is built from its `Progress` object; no placeholder promise. |
| M13 | Fixed: the store's helper is `toSnapshot`. |
| M14 | Fixed: `no_reading.ageMinutes` documents Infinity. |
| M15 | Tests added: a late fix is dropped after a revoke and after `dispose()`. Both mutations caught. |
| M16 | Test added: `useNow` clears its own timer and AppState listener on unmount (tracked through injected timer spies, since React schedules its own timers under fake timers). Two mutations caught. |
| M17 | Applied in spirit: Prettier strips the parentheses, and CI enforces Prettier, so the oracle is a named boolean `staleAtNow`. |
| M18 | Tests added: a point place and a city place through stage 1. Mutation caught. |
| N19, N20 | Comments added. |
| N21 | `Subject` is a target or `Extract<NowState, { kind: 'loading' \| 'denied' }>`. |
| N22 | The Global Constraints line now says the trailer names the model of the session that writes the commit. |
| N23 | D15 and master Task 14 updated with I1. |

## Code review 2 (26 October)

A second Fable review of the built code (`086ef21`) found 4 Important, 9 Minor and 6 Nits. All were applied. Bugs got a failing test first. Test gaps got a test, checked by mutating the guarded line (each failed under the mutation and passed restored). The mutation script now quotes the test-name pattern, so a result is pinned to the named test.

| Finding | Outcome |
| ------- | ------- |
| I-1 | Fixed, failing tests first: a re-grant after a denial, and services back on after being off, read `granted` and `locating` at once, before the fix lands. The first open and a foreground with services still off keep the I7 behaviour. |
| I-2 | Fixed, failing tests first: a `getPermission` or `requestPermission` rejection keeps an existing fix and `granted`. |
| I-3 | Test added: a new fix re-resolves the current location once, to the monitor near it. Mutation (coords dropped from the subject memo) caught. `pnpm lint` now runs with `--max-warnings 0`: the repo had no warnings, so nothing else changed. |
| I-4 | Tests added for P1 (a fix within 10 s after a revoke is dropped), P2 (a tap during an automatic services read supersedes it) and P5 (a revoke drops the in-flight locate, so a re-grant takes a new fix). All three mutations caught. |
| M-1 | Hook tests: the alternative appears once the station passes 90 minutes on the mocked clock, and follows `at`. Both mutations (dropping `now`, dropping `at`) caught. |
| M-2 | Test: a fast fix leaves no timer. Mutation (`clearTimer` removed) caught. |
| M-3 | Fixed, failing test first: `asking` with coordinates keeps the reading (in `subjectOf`, which tests coordinates before `asking`). |
| M-4 | Fixed, failing test first: only a station place takes the user's coordinates, and the hook keys stage 1 on exactly the fields the subject reads, so a new fix does not re-run `nearestStation` for a point place. A ref-based stable subject was not used: react-hooks 7 forbids reading refs during render. |
| M-5 | Fixed: stage 2 takes the query status and the snapshot only; `NowInputs` carries `queryStatus` instead of the query. The hook passes the status to stage 2 only while there is no data, so a refetch error re-runs no station pass. |
| M-6 | Fixed: `prepare` turns a staged target into a `Prepared` value holding its selection, so `compose` has no unreachable branch. |
| M-7 | The listener's `asking` guard is gone; the one in `check()` stays, pinned by the "foregrounding while the permission prompt is open" test (mutation caught). |
| M-8 | Fixed, failing test first: a late fix landing during the request-mode services read is not followed by a services-off verdict. |
| M-9 | The device check ran on 26 October; see "Device check". |
| N-1 | Review ids removed from code comments and test titles; reasons kept; the store cites the plan once. |
| N-2 | The in-flight `.then` compares `progress`, the object that becomes the entry, so nothing reads `entry` before its declaration. |
| N-3 | Applied as ruled: `distanceKm = haversineKm(coords, at)`, so a station without feed coordinates is measured to its saved position. D5 updated. Two tests moved to the new behaviour. |
| N-4 | `useLocation` returns a memoised object. The subject is keyed on the fields it reads rather than the whole location (M-4). |
| N-5 | Property: across random stations and clocks, `resolvePlaceReading` picks the same station at any `now`, and the memoised path agrees. Mutation (selecting as of the live clock) caught. |
| N-6 | The interface comment says D21, as the code does. |

## Device check (26 October)

On the OnePlus EB2101 (Android 13) development build, with Metro serving this branch and a temporary debug view in `app/app/(tabs)/index.tsx` (state JSON, `request()`, `refresh()` and `refetch()` buttons, a timestamped log; reverted afterwards). OnePlus refuses `pm revoke`, `pm clear`, `settings put global` and `cmd location set-location-enabled` from adb, so the permission and location-services changes were made by hand. Offline means Wi-Fi and mobile data off with the USB link to Metro kept (`Network is unreachable` from the phone).

| Check | Outcome |
| ----- | ------- |
| Fresh install (never asked) | Pass: `denied`, `canAskAgain: true`, no prompt. |
| `request()` | Pass: the prompt offers Precise and Approximate (D11); granted → `reading` at Knowledge Park V, Greater Noida, 3.7 km, AQI 161, `failedProviders: []`. Now shows `loading` while the prompt is open. |
| Location services off on open | Pass: `services_off`, no system dialog. |
| `request()` with services off | Pass: Google Play services' dialog appears; "No thanks" resolves `unavailable` and keeps `services_off`. The dialog also asks to turn on Google Location Accuracy (see below). |
| `refresh()` after services on | Pass: no prompt, no dialog; with no network it times out to `no_fix` at 10 s. |
| Late fix (review R3) | Pass: `refresh()` with no network gave `no_fix` at 10 s; Wi-Fi back on, the fix landed about 24 s after the tap and applied (`granted`, reading). |
| Could not refresh | Pass: a failed refetch with data kept gives the reading with `offline: true`. React Native's OkHttp disk cache answers feed refetches offline until their `max-age` lapses, with a new `fetchedAt`; station ages come from `last_seen`, so readings stay honest (P6). |
| Offline cold start | **Failed, fixed here.** The first offline start after the cache went stale showed the reading, but its failed refetch turned the query `error`, TanStack's default dehydrate saves only `success` queries, and the saved cache became `"queries": []`; the next start showed `errors.noData`. `ApiProviders` now saves any query with data (`shouldDehydrateQuery: data !== undefined`), test first in `api.test.ts`. On the device the saved cache then held `stations` with status `error`, and two offline cold starts in a row both showed the reading with `offline: true`. |
| Approximate location | Pass: set in Settings ("Use precise location" off; FINE `granted=false`, COARSE granted). Android restarted the app; the saved `error`-state cache restored and refetched, and Now showed the same monitor at 2.96 km by the coarse fix. (The first attempt through the prompt took Precise: the tap on Approximate did not register; app-ops showed FINE.) |
| Two denials | Pass: "Don't allow" in Settings, then "Don't allow" on the prompt, made it permanent (`USER_FIXED`; Android counts the Settings denial): `denied`, `canAskAgain: false`. A further `request()` resolves `denied` at once with no prompt. |

Findings left for Task 14:

- Turning location on from the quick-settings shade is not noticed: the shade does not background the app, so the D10 foreground re-read never runs and Now stays `services_off` until a tap or pull to refresh. React Native's Android-only `AppState` `focus` event fires when the shade closes.
- Android's turn-on dialog (from `currentFix({ allowSettingsDialog: true })`) is Google Play services' "Location Accuracy" dialog: "Turn on" also enables Google's crowdsourced Location Accuracy, not only device location. The Task 14 copy for "Use my location" should not promise only device location.

## Global Constraints

- Domain rules come only from `@airtruth/aqi`. The app composes them and re-derives no AQI, band, validity, staleness or distance (CLAUDE.md).
- The clock, `fetch`, timers, `AppState` and the location platform are parameters with real defaults, so every test runs without a device or a network. No test sleeps on real time: use Jest fake timers or an injected clock.
- `expo-location` is imported only in `app/src/platform/location.ts`. `zustand` only in `app/src/store/`. No `Platform.OS` branch anywhere.
- No location ever leaves the device or reaches storage in this task (spec §14). No log of coordinates.
- Do not edit `app/src/api/queries.ts`, `app/app/_layout.tsx` or `app/src/i18n/en.json` (Task 11b, P10). If one turns out to be unavoidable, keep the edit to a few lines and name it in the PR body as a merge point.
- Never commit `minimumReleaseAgeExclude`. `pnpm add` runs with an exact version (D17).
- TDD per CLAUDE.md: stubs first, so each new test fails on an assertion, not an import. fast-check where an input range matters. RNTL 14's `renderHook`, `render` and `act` are async: await them. Store tests read `store.getState()` after every action.
- Commit types and scopes are those in `commitlint.config.js`. Each commit leaves `pnpm check` green and ends with a `Co-Authored-By:` trailer naming the model of the session that writes the commit (this session's commits use `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`). Multi-line messages go through a file and `git commit -F`.
- PR title: `feat(app): location and now-reading resolution`. The body says `Closes #13` and `Closes #65`, and `Part of #67`.

## Review Focus

1. An offline phone with a restored cache older than 2 hours shows "No monitor within 25 km" instead of its last reading (P4, D2). Test in Task 5: a snapshot whose stations were 10 minutes old at `asOf` and `now` 20 hours later resolves to `reading` with `stale: true` and the true age; Task 6 repeats it through the real query with all feeds failing.
2. "No monitor within 25 km" next to a live monitor that reports nothing. Test in Task 5: the only fresh monitor in range has every pollutant null → `no_reading` for it, never `no_monitor`.
3. A future-dated or unparsable `last_seen` is shown as fresh or as a number. Test in Task 5: a station place whose `last_seen` is 3 hours ahead is `stale: true` with `ageMinutes: Infinity`, and such a station is never chosen as nearest.
4. A fix is taken on every app open (#65), or a late fix overwrites a newer one. Tests in Task 4: a 9-minute-old fix → no current fix; a fix after the timer is still applied if no newer locate began; a fix from a superseded locate is dropped (review R3).
5. A whole-list pass reruns on every render or clock tick, or once per consumer (#67). Tests in Tasks 5 and 6: with spies on `nearestStation` and `cityGroups`, re-rendering with the same data and minute calls neither; a minute tick calls neither; a new stations result calls each once; two hooks over the same data share one snapshot (review R1).

## File structure

```text
packages/aqi/src/station.ts        + NOW_STALE_MINUTES
packages/aqi/src/geo.ts            + nearestCity, NearestCity
packages/aqi/src/index.ts          + exports
packages/aqi/test/station.test.ts  geo.test.ts  geo.property.test.ts (new)  station.property.test.ts (new)
app/package.json  pnpm-lock.yaml   + fast-check 4.10.2 (devDependency)
app/app.json                       expo-location plugin: locationFullAccuracyPermission false (D11)
eslint.config.js  scripts/lint-smoke.mjs   zustand only in app/src/store/ (D21)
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
  /** getCurrentPositionAsync({ accuracy: Balanced, mayShowUserSettingsDialog: allowSettingsDialog }) */
  currentFix(opts: { allowSettingsDialog: boolean }): Promise<Fix>;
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
  /** False once a check found location services off: `services_off`, not `no_fix` (D7, review R4). */
  servicesEnabled: boolean;
}
export interface LocationState extends LocationSnapshot {
  /** Idempotent: reads the permission without prompting and locates when granted (D8, D9). */
  start(): Promise<LocationSnapshot>;
  /** User action: prompts if it can, then takes a current fix that may show Android's settings dialog. */
  request(): Promise<LocationSnapshot>;
  /** Pull to refresh: a current fix when granted or unavailable; never prompts, never shows a dialog. */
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
/** The snapshot fields with useShallow, so app/src/hooks never imports zustand (D21). */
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
  /** Keyed `${provider}:${id}` (review R13). */
  byId: ReadonlyMap<string, Station>;
  failed: readonly ProviderId[];
  fetchedAt: number;
}
/** Cached per result object in a module-level WeakMap, so all consumers share one pass (review R1). */
export function snapshotOf(result: StationsResult): StationsSnapshot;
/** snapshotOf(query.data), or null before any data. */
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
/** `at` null falls back to the station's own position (review R2); null without a station or any position, or when the station is not stale at 90 minutes. */
export function useStaleAlternative(station: Station | null, at: LatLon | null): Nearest | null;

// app/src/hooks/useNowReading.ts
export type PlaceReading =
  | {
      kind: 'reading';
      place: Place | null; // null: current location
      station: Station;
      stationKind: StationKind;
      at: LatLon; // the place's position; a station place's is the station (I1)
      distanceKm: number | null; // from the user for a station place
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
      at: LatLon;
      distanceKm: number | null;
      ageMinutes: number | null; // Infinity for a future last_seen: never render it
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
  | { kind: 'denied'; reason: 'denied' | 'services_off' | 'no_fix'; canAskAgain: boolean }
  | { kind: 'error'; message: 'errors.noData' };

/** A reading before ages: which monitor or city, and reading vs no_reading (decided by the value, not the age). */
export type Selection = DistributiveOmit<PlaceReading, 'ageMinutes' | 'stale'>; // DistributiveOmit from store/places.ts
/** The heavy pass, as of snapshot.asOf; memoise per [snapshot, place, coords]. Throws for (null, _, null) (review R12). */
export function selectReading(place: Place | null, snapshot: StationsSnapshot, coords: LatLon | null): Selection;
/** Ages and staleness against the live clock. */
export function readingAt(selection: Selection, now: Date): PlaceReading;
export function resolvePlaceReading(place: Place, snapshot: StationsSnapshot, coords: LatLon | null, now: Date): PlaceReading;
export function resolvePlaceReading(place: null, snapshot: StationsSnapshot, coords: LatLon, now: Date): PlaceReading;
export interface NowInputs {
  place: Place | null;
  location: LocationSnapshot;
  queryStatus: 'pending' | 'error' | 'success'; // code review 2, M-5: the data reaches stage 2 as the snapshot
  snapshot: StationsSnapshot | null;
  now: Date;
}
export function deriveNowState(inputs: NowInputs): NowState;
/** Reads the singletons: useStationsSnapshot, useLocation, usePlaces, useNow (tests drive usePlaces through getState, review R11). */
export function useNowReading(): NowState;
```

Resolution rules (`selectReading` + `readingAt`):

- **Station place:** look up `${provider}:${stationId}` in `snapshot.byId`. Missing → `no_reading`, `station: null`. Found with `computeAqi(concentrationsOf(s))` null → `no_reading` with it. Otherwise `reading`, at any age (D6). `at` is the station's position, or the place's saved `lat`/`lon` when the feed record has none (I1); `distanceKm` is the user's `coords` to `at`, else `null`.
- **Point place, or current location (`place: null`):** `at` is the point or `coords`. `nearestStation(stations, at, asOf)` → `reading`. Otherwise `nearestStation(stations, at, asOf, { accept: (s, n) => !isStale(s, n) })` → `no_reading` with it. Otherwise `no_monitor` with `nearestCity(snapshot.groups, at)` and `cityAverage` of its group (skipped if null).
- **City place:** `findCity(snapshot.groups, place.city, { lat: place.lat, lon: place.lon })` → `city` with `cityAverage(group)`; null → `city` with `group`, `average` and `ageMinutes` all `null`.
- `ageMinutes` is `ageMinutes(s, now) ?? Infinity`; `stale` is `isStale(s, now, NOW_STALE_MINUTES)`.

---

### Task 1: `NOW_STALE_MINUTES` and `nearestCity` in `@airtruth/aqi`

**Files:**

- Modify: `packages/aqi/src/station.ts`, `packages/aqi/src/geo.ts`, `packages/aqi/src/index.ts`
- Test: `packages/aqi/test/station.test.ts`, `packages/aqi/test/geo.test.ts`, `packages/aqi/test/station.property.test.ts` (new), `packages/aqi/test/geo.property.test.ts` (new)

- [x] **Step 1: Stub** `NOW_STALE_MINUTES = 0` and `nearestCity` returning `null`, and export both, so the tests fail on assertions.
- [x] **Step 2: Write the failing tests**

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

- [x] **Step 3: Run** `pnpm --filter @airtruth/aqi exec vitest run test/station.test.ts test/geo.test.ts test/station.property.test.ts test/geo.property.test.ts` → the new tests FAIL on assertions.
- [x] **Step 4: Implement.** `nearestCity` mirrors `nearestStation`'s guards (non-finite `at` → `null`; `>=` keeps the earlier group on a tie). JSDoc on `NOW_STALE_MINUTES` says why it is not `STALE_MINUTES`.
- [x] **Step 5: Run** `pnpm --filter @airtruth/aqi test` → PASS.
- [x] **Step 6: Commit** `feat(aqi): Now stale limit and nearest city`.

### Task 2: `fast-check`, the location wrapper and the iOS permission text

**Files:**

- Modify: `app/package.json`, `pnpm-lock.yaml`, `app/app.json`, `eslint.config.js`, `scripts/lint-smoke.mjs`
- Create: `app/src/platform/location.ts`
- Test: `app/__tests__/platformLocation.test.ts`, `app/__tests__/appConfig.test.ts`

- [x] **Step 1: Install** from the worktree root: `pnpm --filter @airtruth/app add -D fast-check@4.10.2`. Check that `git diff` shows only the app devDependency and lockfile importer lines, and no `minimumReleaseAgeExclude`.
- [x] **Step 2: Stub** `locationPlatform` (every method rejects with `new Error('stub')`).
- [x] **Step 3: Write the failing tests**

```ts
// platformLocation.test.ts — jest.mock('expo-location', () => ({ Accuracy: { Balanced: 3 }, getCurrentPositionAsync: jest.fn(), ... }))
test.each([false, true])('currentFix asks for Balanced accuracy, settings dialog %s, and maps the fix', async (allow) => {
  mocked.getCurrentPositionAsync.mockResolvedValue({ coords: { latitude: 28.6, longitude: 77.2 }, timestamp: 123 });
  await expect(locationPlatform.currentFix({ allowSettingsDialog: allow })).resolves.toEqual({ lat: 28.6, lon: 77.2, at: 123 });
  expect(mocked.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 3, mayShowUserSettingsDialog: allow });
}); // review R5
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

- [x] **Step 4: Run** `pnpm --filter @airtruth/app exec jest __tests__/platformLocation.test.ts __tests__/appConfig.test.ts` → FAIL on assertions.
- [x] **Step 5: Implement** the wrapper (types from `expo-location` stay inside it) and add `"locationFullAccuracyPermission": false` to the plugin options (D11).
- [x] **Step 6: Check the native config** from `app/`: `EXPO_OFFLINE=1 pnpm exec expo config --type introspect` (PowerShell: `$env:EXPO_OFFLINE='1'; pnpm exec expo config --type introspect`). Expected: `ios.infoPlist` has `NSLocationWhenInUseUsageDescription` with the AirTruth sentence and no `NSLocationTemporaryUsageDescriptionDictionary`, `NSLocationDefaultAccuracyReduced` (review R17) or `NSLocationAlways*` keys; `android.permissions` still lists `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION`. Paste the relevant lines into the PR body and tick the #13 item.
- [x] **Step 7: The zustand boundary (D21, review R15).** First add the failing smoke cases to `scripts/lint-smoke.mjs`: `app/src/hooks/Smoke.ts` importing `zustand` and `zustand/react/shallow` → 2 × `no-restricted-imports`; `app/src/store/smoke.ts` importing `zustand` → none, and importing `expo-location` → 1; `app/src/platform/smoke.ts` importing `zustand` → 1. Run `pnpm lint:smoke` → those cases FAIL. Then split the `eslint.config.js` block as D21 says and run `pnpm lint:smoke` → all pass (CLAUDE.md gotcha).
- [x] **Step 8: Run** `pnpm check` → green.
- [x] **Step 9: Commit** `feat(app): expo-location wrapper and approximate location on iOS`.

### Task 3: The shared minute clock (#67)

**Files:**

- Create: `app/src/hooks/useNow.ts`
- Test: `app/__tests__/useNow.test.tsx`

- [x] **Step 1: Stub** `createMinuteClock` (snapshot `0`, `subscribe` returns a no-op) and `useNow` (returns `new Date(0)`).
- [x] **Step 2: Write the failing tests** (Jest modern fake timers; a fake `appState` whose listener the test drives)

```ts
test('the snapshot is the time floored to the minute and ticks at the next boundary', ...);
// now 12:00:30 → 12:00:00; advance 29 s → unchanged, listener not called; advance 1 s → 12:01:00, listener called once
test('no timer runs without subscribers', ...); // jest.getTimerCount() === 0 before subscribe and after the last unsubscribe
test('the clock stops ticking in the background and catches up on return', ...);
// background, advance 5 min → listener not called and no timer; 'active' → snapshot is the current minute, listener called once
test('a clock whose last subscriber left 5 minutes ago gives a new subscriber the current minute on first read', ...); // review R7
test('getSnapshot returns the same value on repeated reads between ticks', ...);
test('useNow returns the same Date object within a minute and a new one after it', ...); // renderHook + rerender
test('property: for any start time the snapshot is a whole minute within the last 60 s', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 4e12 }), (t) => {
    const s = createMinuteClock({ now: () => t, appState }).getSnapshot();
    return s % 60_000 === 0 && t - s >= 0 && t - s < 60_000;
  }));
});
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/useNow.test.tsx` → FAIL on assertions.
- [x] **Step 4: Implement** per D12 with `useSyncExternalStore`, and `useMemo(() => new Date(ms), [ms])`. The singleton uses the real `Date.now`, timers and `AppState`.
- [x] **Step 5: Run** → PASS.
- [x] **Step 6: Commit** `feat(app): shared minute clock that sleeps in the background`.

### Task 4: The location store and `useLocation` (#65)

**Files:**

- Create: `app/src/store/location.ts`, `app/src/hooks/useLocation.ts`
- Test: `app/__tests__/locationStore.test.ts`, `app/__tests__/useLocation.test.tsx`

- [x] **Step 1: Stub** `isFixFresh` (returns `false`), `createLocationStore` (state `idle`, every action resolving the current snapshot) and `useLocation`.
- [x] **Step 2: Write the failing tests.** A `fakePlatform()` returns `jest.fn`s with programmable answers; `now` is a variable the test moves; the timeout uses fake timers; a fake `appState` drives foregrounding. Each test calls `store.dispose()`.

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
test('a current fix slower than 10 s with no earlier fix: unavailable with servicesEnabled true', ...);
test('a fix after the timer is still applied if no newer locate began', ...); // review R3
test('a fix from a superseded locate is dropped', ...); // review R3
test('automatic: location services off gives unavailable, servicesEnabled false, and no fix is requested', ...);
test('automatic locates and refresh() never allow the settings dialog; request() does', ...); // review R5
test('request() with services off asks anyway, and on failure reports servicesEnabled false', ...); // review R5
test('a platform error gives unavailable and never rejects', ...);
test('foregrounding after 5 minutes reuses the fix; after 11 minutes locates again', ...);
test('permission revoked while in the background: denied and coords cleared', ...);
test('a request during an automatic current fix shares that one in-flight fix', ...); // review R8
test('a request during an automatic last-known lookup supersedes it with its own current fix', ...); // review R8
// useLocation.test.tsx (jest.mock('../src/platform/location'))
test('useLocation starts the shared store once for two consumers', ...); // getPermission called once
test('useLocation re-renders with the coords once the fix arrives', ...);
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/locationStore.test.ts __tests__/useLocation.test.tsx` → FAIL on assertions.
- [x] **Step 4: Implement** per D8–D10. The singleton is `createLocationStore()` with the real wrapper, `Date.now`, timers and `AppState`; its `AppState` subscription is made by the first `start()`. `useLocation` calls `store.getState().start()` in an effect and reads the fields through `useLocationSnapshot(store)`, which applies `useShallow` inside `app/src/store/`.
- [x] **Step 5: Run** → PASS, then `pnpm check` → green.
- [x] **Step 6: Commit** `feat(app): shared location store that reuses a recent fix`.

### Task 5: Snapshot and place resolution

**Files:**

- Create: `app/src/hooks/useNearest.ts`, `app/src/hooks/useNowReading.ts` (the pure parts), `app/test/stations.ts`
- Test: `app/__tests__/resolvePlaceReading.test.ts`, `app/__tests__/nowReading.property.test.ts`, `app/__tests__/useNearest.test.tsx`

`app/test/stations.ts` exports `NOW` (fixed epoch ms), `seen(minutesAgo, from = NOW)` (an ISO string with `+05:30`), `station(overrides)` (a CPCB reference station in Delhi with `pm25: 50`), `northOf(at, km)` and `snap(stations, asOfMs = NOW, failed = [])` (calls `snapshotOf`).

- [x] **Step 1: Stub** `snapshotOf` (empty groups), `selectReading`, `readingAt` and `resolvePlaceReading` (always `no_monitor` with `nearestCity: null`), and `staleAlternative` (always `null`).
- [x] **Step 2: Write the failing tests**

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
test('snapshotOf builds cityGroups once, as of fetchedAt, and caches per result object', ...); // review R1
test('snapshotOf indexes stations by provider and id', ...); // review R13
test('selectReading(null, snapshot, null) throws', ...); // review R12
// useNearest.test.tsx (staleAlternative is pure; the hook part uses a mocked useAllStations)
test('a 100-minute-old station that is the only one in range has no alternative', ...);
test('the alternative skips the station itself and monitors 90–120 minutes old, and returns a live one', ...);
test('the alternative uses the live clock, not the snapshot', ...);
test('a station place with location denied (at null) gets an alternative measured from the station', ...); // review R2
test('useStaleAlternative is null for a null station, or with no position at all', ...);
test('useStationsSnapshot returns the same snapshot until the query data changes', ...);
test('two hooks over the same query data get the same snapshot object and cityGroups runs once', ...); // review R1
// nowReading.property.test.ts
test('distance: one reporting station d km away → reading iff haversine <= 25, else no_monitor', () => {
  fc.assert(fc.property(fc.double({ min: 0, max: 60, noNaN: true }), (d) => {
    const s = station({ ...northOf(HOME, d) });
    const r = resolvePlaceReading(null, snap([s]), HOME, new Date(NOW));
    const km = haversineKm(HOME, s);
    if (km > NEAREST_MAX_KM) return r.kind === 'no_monitor';
    return r.kind === 'reading' && r.distanceKm === km; // review R10
  }));
});
test('the 25 km boundary is inclusive', ...); // a station whose haversine from HOME is exactly 25 → reading (review R10)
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

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/resolvePlaceReading.test.ts __tests__/nowReading.property.test.ts __tests__/useNearest.test.tsx` → FAIL on assertions.
- [x] **Step 4: Implement** the resolution rules above, D2, D3, D6, D14 and D15. `selectReading` never reads the live clock; `readingAt` never scans the station list.
- [x] **Step 5: Run** → PASS, then `pnpm check` → green.
- [x] **Step 6: Commit** `feat(app): place reading resolution as of the station snapshot`.

### Task 6: `useNowReading`, memoisation and the R6 failure modes

**Files:**

- Modify: `app/src/hooks/useNowReading.ts` (`deriveNowState`, `useNowReading`)
- Test: `app/__tests__/useNowReading.test.tsx`

- [x] **Step 1: Stub** `deriveNowState` (always `loading`) and `useNowReading` (calls it).
- [x] **Step 2: Write the failing tests**

```ts
// deriveNowState (pure)
test('no place and location idle or asking → loading', ...);
test('denied with no places → denied with its canAskAgain', ...);
test('no place, granted, first fix in flight → loading', ...);
test('no place and location unavailable → denied, reason services_off or no_fix by servicesEnabled', ...); // review R4
test('a selected place resolves while location is denied', ...);
test('a selectedKey naming no place counts as no place', ...);
test('no data yet → loading; no data and the query failed → error errors.noData', ...);
test('a selected place, a failed query and no cache → error errors.noData, not loading', ...); // review R6
test('a successful result with no stations → error errors.noData, not no_monitor', ...); // review R9
test('query error with cached data → offline: true and the cached reading', ...);
test('failed providers surface as failedProviders, and fetchedAt is the snapshot\'s', ...);
// the hook (QueryClientProvider + ApiDepsContext from app/test/apiFakes.ts;
// jest.mock('../src/platform/location') granted with a fix; jest.mock('../src/hooks/useNow') to a controllable Date)
test('R6 worker unreachable → reading through the direct handshake', ...);
test('R6 OAQ 403 on a feed → one re-handshake, then reading', ...);
test('R6 one of five feeds answers 500 → reading from the other four, failedProviders [airview]', ...);
test('R6 all feeds failing with no cache → error errors.noData', ...);
test('R6 all feeds failing after a 20-hour-old cached result → offline reading, stale', ...); // Review Focus 1
test('selecting a place switches the state; removing it falls back to the current location', ...);
// drives the usePlaces singleton through getState().add/select/remove, reset in afterEach (review R11)
// #67 (jest.mock('@airtruth/aqi') with requireActual and jest.fn wrappers around nearestStation and cityGroups)
test('re-rendering with the same data, inputs and minute calls neither nearestStation nor cityGroups', ...);
test('a minute tick re-ages the reading without calling nearestStation or cityGroups', ...);
test('a new stations result calls cityGroups once and nearestStation once', ...);
```

- [x] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/useNowReading.test.tsx` → FAIL on assertions.
- [x] **Step 4: Implement** per D7 and D13. `useNowReading` reads `useStationsSnapshot()`, `useLocation()`, the selected place from `usePlaces`, and `useNow()`.
- [x] **Step 5: Run** → PASS, then `pnpm check` → green.
- [x] **Step 6: Commit** `feat(app): location and now-reading resolution`.

### Task 7: Device check, docs, PR

**Files:**

- Modify: `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`, `docs/superpowers/specs/2026-10-22-airtruth-design.md`, this plan (ticks)

- [x] **Step 1: Device check** (ran on 26 October; outcomes and the offline-cache fix in "Device check") on the Task 12 development build (no rebuild, P9), with Metro serving this branch (`expo start --dev-client`, `REACT_NATIVE_PACKAGER_HOSTNAME`, device-testing notes). There is no Now UI until Task 14, so temporarily render `JSON.stringify(useNowReading())` and `useLocation().status` in `app/app/(tabs)/index.tsx`, and never commit that edit. Check on the phone: a fresh install shows `denied` with `canAskAgain: true` and no prompt; tapping a temporary button calling `request()` prompts, then shows `reading` with a Delhi-area monitor; choosing "approximate" also gives a reading; airplane mode then a reload shows `offline: true` with the cached reading; denying twice gives `canAskAgain: false`; location services off gives `services_off` without a system dialog on open, and "Use my location" (`request()`) then shows Android's turn-on dialog; a cold fix indoors that takes over 10 s still lands when it arrives (review R3). Revert `index.tsx` (`git diff` empty for it) and record the outcomes in the PR body.
- [x] **Step 2: Docs sync** (CLAUDE.md: interfaces changed here).
  - Master plan, Task 13: replace the Interfaces block with a summary of this plan's interfaces and a pointer to it (as Tasks 11 and 12 do); Files gain `app/src/platform/location.ts`, `app/src/store/location.ts`, `app/src/hooks/useNow.ts`, `app/app.json`, the `@airtruth/aqi` changes and the test files; the `useLocation` line follows D9 (#65); the tests line says `failedProviders` (D4) and 89/90/91 minutes.
  - Task 14: `failedProviders` replaces `partial`; the denied state has `reason` (`denied`, `services_off` or `no_fix`, from `LocationSnapshot.servicesEnabled`) and `canAskAgain` ("Open settings" through `Linking.openSettings()` when it is false; "Turn on location" only for `services_off`, where "Use my location" calls `request()`, which can show Android's dialog; "Could not find your location" with a retry for `no_fix`) (review R4, R16); `useStaleAlternative(state.station, state.at)`, renamed from the master plan's `(station, coords)` because `at` is the position the reading was measured from, and a null `at` falls back to the station's own position (review R2, R16); pull to refresh calls `refetch()` and `useLocation().refresh()`; `offline` means "could not refresh" (P5) until NetInfo; `errors.noData` and the rest of the Now copy go into `en.json` there; "updated at" reads `fetchedAt` and names `failedProviders` (#73).
  - Task 15: `resolvePlaceReading(place, snapshot, coords, now)` from `useStationsSnapshot()` (D3; every row shares the one cached snapshot, review R1), each row memoising `selectReading` per data update and `readingAt` per `useNow()` minute; the pinned row is `resolvePlaceReading(null, …)`.
  - Task 16: `userLocation` from `useLocation().coords`; build the feature collection per data update, `param` and `useNow()` minute (the Task 16 part of #67).
  - Task 17: for a city place, the worst station of `state.group` (null group: the empty state).
  - Task 18: "Allow location" calls `request()` and saves "Home" from the returned `coords`.
  - File structure: `src/hooks/{useLocation.ts,useNearest.ts,useNowReading.ts,useNow.ts}`, `src/store/{…,location.ts}`, `src/platform/location.ts`.
  - Spec §7.1: offline shows the monitor chosen when the data was fetched, with its real age (D2); the location-denied state covers a permanent denial (open settings) and location services off; §14: the location is kept in memory only, and approximate location is enough (D11).
- [x] **Step 3: Run** `pnpm format`, then `pnpm check` → green.
- [x] **Step 4: Commit** `docs(docs): sync plan and spec for location and now-reading`. Push, and open the PR titled `feat(app): location and now-reading resolution` with `Closes #13`, `Closes #65` and `Part of #67`, the D11 introspect lines and the device-check outcomes. Write the body to a file and pass it with `gh pr create --body-file`.
- [x] **Step 5: Issues.** Comment on #65 with the D22 follow-up (locate on foreground only while a coordinates consumer is mounted; done with this plan's review, 26 October). Comment on #13 that its "61 minutes" criterion is superseded by the 90-minute owner decision (D20) and tick its iOS item; comment on #67 which parts this PR closes (D13) and that Tasks 15 and 16 own the rest; note on #73 that `fetchedAt` is exposed for Task 14 (D19). Then run the final Fable review.
