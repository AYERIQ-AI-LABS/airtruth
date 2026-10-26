# Task 15: Places and Search — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Places tab (the pinned current location, the saved places with their live band, swipe to delete, long-press to reorder, "+ Add a place") and the Search modal over every city and station of the five networks, plus the Task 15 part of #67 (every Places row and Search result reads the one shared stations snapshot; a row picks its monitor once per data update and re-ages once per `useNow()` minute). Issue #19.

**Architecture:** Four layers, as in Task 14.

- `@airtruth/aqi` is unchanged. Bands, AQI, validity, city groups and averages come only from it (`computeAqi`, `concentrationsOf`, `isReporting`, `cityGroups`, `findCity`, `cityAverage`, `hasLocation`, `kindOf`, `haversineKm`).
- `app/src/search/index.ts` is pure: `searchIndex(snapshot)` builds the searchable cities and stations once per stations result (cached in a `WeakMap` like `snapshotOf`), and `search(index, query)` matches, ranks, caps and groups. `app/src/hooks/useSearch.ts` is the hook over it.
- `app/src/hooks/usePlaceReading.ts` gives one row's `PlaceReading` from Task 13's `selectReading` and `readingAt` over the shared snapshot, memoised per row. `app/src/places/text.ts` turns a `PlaceReading` into a row's detail line and screen-reader label; the Now screen's place picker uses the same summary.
- `app/src/components/{SearchResult,PlaceListRow}.tsx` are presentational. `app/app/(tabs)/places.tsx` and `app/app/search.tsx` are the screens. The places store gains `addAndSelect`. `@airtruth/aqi` gains `cityRows` and `cityLookup` (review M8).

**Tech Stack:** Expo SDK 58 (RN 0.88, React 19.3), TypeScript 5.9, TanStack Query 5.104, Zustand 5, i18next 26. New native modules (one EAS development build, made by the coordinator from this branch): `react-native-gesture-handler` ~3.3.0, `react-native-reanimated` 4.7.1 and `react-native-worklets` 0.13.0 (SDK 58's bundled versions, `EXPO_OFFLINE=1 expo install`), and `react-native-sortables` 1.10.1 (pure JS over those two). Jest with `jest-expo`, RNTL 14, fast-check 4.10.2.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.2 (Places), §7.3 (Search), §8 (validity, hierarchy, caching), §12 (44 pt targets, largest font); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Global Constraints, § Task 15; `docs/superpowers/plans/2026-10-25-task-12-stores.md` D8 (re-adding returns the saved place); `docs/superpowers/plans/2026-10-26-task-13-location.md` D2, D3, D13, D14; `docs/superpowers/plans/2026-10-26-task-14-now-screen.md` D3, D4, D7, D10, D15, D16; `docs/superpowers/plans/2026-10-23-task-3-station-validity-geo.md` X5, X6 and the second review's owner decision (Search covers the hierarchy); mockups `docs/mockups/all-screens-both-themes.html` (Places, Search); issues #19, #67.

## Probe findings that shaped this plan

Baseline: `main` at `cb8cdb1` (Tasks 14 and 17 merged). Branch `feat/app-places`, worktree `.claude/worktrees/app-places`. Task 16 (Map) was planned in parallel and is paused, so this branch goes first.

1. **P1: the app fetches no `hierarchy.json`.** The master plan says "City names come from the `hierarchy.json` endpoints", and spec §7.3 "from the hierarchy endpoints". The app has no hierarchy query. The owner's decision (Task 3, second review) that "Search covers the hierarchy" was already implemented as `cityGroups(stations, now, () => true)` over the merged station list: every located station, stale or not. A hierarchy entry without a located station gets no city row (master plan) and cannot be saved as a station place either (a station place needs coordinates, `PlaceInvalidError`). See D1.
2. **P2: drag reorder library.** SDK 58 bundles gesture handler **3**.3. `react-native-draggable-flatlist` 4.0.3 (last release May 2025) is built against gesture handler 2.1 and Reanimated 2.8, and imports gesture handler's `FlatList` and `PanGestureHandlerProperties`, both changed in 3.x. `react-native-sortables` 1.10.1 (26 September 2026) is developed against gesture handler 3.0.2, Reanimated 4.5.1 and RN 0.86. See D2.
3. **P3: Reanimated 4 under Jest.** Its worklets import `.native.ts` files that need the native runtime. `jest.config.js` takes the app's resolver (`jest.resolver.cjs`, implementation note 10), which applies Reanimated's and worklets' rules to pick their JS paths, `jest.setup.js` loads gesture handler's `jestSetup` and Reanimated's `setUpTests`, and gives `getUIRuntimeHolder` an empty holder, because the worklets web build throws when gesture handler binds its UI runtime in a queued task. Proven by `nativeGestures.test.tsx` (commit `ae70978`).
4. **P4: stations without coordinates.** OAQ Bengaluru sends 25 of its 30 stations without coordinates (Task 3, X4). They cannot be saved, appear on no map and have no distance. See D6.
5. **P5: the master plan types a station result as `aqi: AqiResult`.** With stale stations listed (P1), a station result can have no current AQI. See D6.
6. **P6: "Use my current location" adds a point named "Current location".** The store has no way to move a saved point, and points are never merged (Task 12 D8), so a second tap a week later in another city would either take a second slot or keep the old position under a name that says "current". See D8, which the owner settled by saving no point at all.
7. **P7: the add-then-select helper.** Task 14's `useSaveAndSelect` in `NowContent.tsx` calls `add` then `select`; Search needs the same, and Task 16's map sheet ("Save as place") will too. See D9.
8. **P8: TalkBack cannot swipe or drag a row.** Swipe and drag need accessibility actions as well. See D10.
9. **P9: the place picker on Now already summarises a `PlaceReading`** (`rowOf` and the detail line in `NowContent.tsx`). Places rows need the same summary plus distance and the monitor. See D12.

## Decisions

The coordinator delegated the routine calls on 26 October 2026, as for Tasks 13, 14 and 17. D1 and D8 changed spec wording or added product behaviour the spec does not cover, so they went to the owner, who **approved both as built on 26 October** (coordinator, 17:20 IST). After seeing the built D8 on the phone, the owner **changed D8 to option (c) the same evening** (about 18:25 IST). Review pass 1 (1 Important, 8 Minor, 5 Nit) and the device check (F1–F6) changed D3, D4, D5, D6, D10 and D12 and added D18; each row says how.

| #   | Question | Options and recommendation |
| --- | -------- | -------------------------- |
| D1  | Where Search's cities and stations come from (P1; spec wording; **approved by the owner on 26 October**) | (a) Fetch the five `hierarchy.json` files once a day and join them to the stations. (b) Build Search from the merged station list already in memory: every located station, reporting or not, and the city groups of Task 3. **Recommended (b)**: it is what the owner's "Search covers the hierarchy" decision was built as (`cityGroups(…, () => true)`), it lists exactly the cities and stations that can be saved, and it needs no new query, schema or cache. Spec §7.3 and §8 now say the station list; the hierarchy files stay unfetched in 1.0, and the OAQ email's "about once a day" remains true as an upper bound. D1 — recommended option taken; approved by the owner on 26 October. |
| D2  | Drag reorder (P2) | (a) `react-native-draggable-flatlist` (the master plan's choice), unmaintained since May 2025 and built for gesture handler 2. (b) `react-native-sortables` 1.10.1, `Sortable.Grid` with one column inside the screen's `ScrollView`, long-press to drag (its default 200 ms activation delay), `onDragEnd` → `reorder(keys)`. (c) No drag; move up/down buttons only. **Recommended (b)**, with (c)'s actions as accessibility actions (D10), so reordering works without the gesture too. At most 11 rows, so no virtualisation is needed. Pinned exactly; MIT. D2 — recommended option taken. |
| D3  | Swipe to delete | Gesture handler 3's `ReanimatedSwipeable` around each saved row. A left swipe reveals a red "Delete" button; a tap on it removes the place (two steps, so a stray swipe deletes nothing, and no undo is needed). The button is painted only while the row is moved, so no red shows at a closed card's rounded corners (device check F3), and is hidden from assistive tech, which has the row's Delete action (D10; review M4). It stretches to the card's full height, however many lines the row wraps to (review pass 2, N-M1). The button is at least 44 × 44, white on `dangerBg` (`#b42318`, 6.57:1 in both themes; `contrast.test.ts`). Removing the selected place clears the selection (Task 12), so Now falls back to the current location. D3 — recommended option taken. |
| D4  | Matching and ranking | The query is trimmed, lowercased and has runs of spaces collapsed; an empty query lists nothing. A city matches when its name contains the query; a station when its name or its city does. Rank: 0 when the field starts with the query, 1 when a word in it does (a word starts after anything that is not a Unicode letter, mark or number, so Devanagari ranks right; review N3), 2 for any other contains (spec §7.3, "prefix and contains"); a station takes the better of its name and city ranks. Then by name (lowercase code-unit order, no `Intl`, as Task 14 D15/D16), then feed order. At most 30 stations (master plan) and 30 cities. A fast-check property covers containment, case-insensitivity, the caps, uniqueness, rank order, that nothing that matches is dropped under the caps, and that the cities are name matches only, by rank (review N5, changed with F7). D4 — recommended option taken. |
| D5  | City rows | `cityRows(stations, asOf, snapshot.groups)` in `@airtruth/aqi` (moved there in review M8: which cities exist is a city-grouping rule): every reporting group with `cityAverage`, plus every group of `cityGroups(stations, asOf, () => true)` with no reporting counterpart (`findCity(reporting, g.city, g.centroid) === null`), with `aqi: null` and "No current reading" (master plan, spec §7.3). Built once per snapshot. The Cities section lists **only the cities whose name matches**, ranked as D4 (device check F7, coordinator call: listing the city of every matched station put eight unrelated cities above "Anand Vihar, Delhi" for "anand"; a station's city is already named by its section heading, so the mockup's Delhi row for "vasant" is dropped), and **comes above the station sections** (device check F1: typing "delhi" showed 30 Delhi stations before the Delhi city row; the mockup had it last). Subtitle "Poor · 38 reporting monitors" ("1 reporting monitor"), the band named next to its colour (review I1), or "No current reading"; two rows with one name add "near {first station}" (the master plan's tie-breaker), in their section headings too ("Aurangabad near Gurdeo Nagar · 1 match"; review M6). "Delhi" and "New Delhi" stay two cities (Task 3 X5: the data has both; merging is a product call nobody made). OAQ's "Regional" is shown as is. D5 — recommended option taken. |
| D6  | Station rows (P4, P5) | Located stations only: one without coordinates cannot be saved (`PlaceInvalidError`), shown on Now's map or measured, so listing it would offer a tap that fails. `aqi` is `computeAqi(concentrationsOf(s))` when `isReporting(s, asOf)`, else null ("No current reading"), as of the data's fetch time like Task 13 D2, so the result agrees with the city rows. Grouped under a heading "{city} · {n} matches" per city row: a station belongs to the same-name city row whose centroid is nearest (`cityLookup(rows)` in `@airtruth/aqi`, review M8; every located station has one, since its all-stations group either is a row or has a reporting counterpart). Subtitle: "{network} · {reference station / community sensor} · {band}" or "… · No current reading" (review I1), network names from `useProviders()`. A result's screen-reader label says the band or "no reading" once (review N1). D6 — recommended option taken. |
| D7  | Selecting a result | Station → `{ kind: 'station', name: station.name, provider, stationId, lat, lon, alerts: false }`; city → `{ kind: 'city', name: group.city, city: group.city, lat/lon: group.centroid, alerts: false }` (master plan); then `addAndSelect` and `router.back()`. A re-pick returns the saved place (Task 12 D8), which is selected. `PlacesFullError` keeps the modal open with "You have 10 saved places. Remove one in Places to add another." (`{{max}}` from `MAX_PLACES`); any other failure "Could not save this place." D7 — recommended option taken. |
| D8  | "Use my current location" (P6; **changed by the owner on 26 October to (c)**) | (a) As the master plan: add a `point` place named "Current location" if none. (b) The same, and when a point of that name is already saved, move it to the new fix and select it. (c) Save nothing; `select(null)` so Now follows the live location (what the pinned Places row does), and close. **Built first as (b)**, which the owner approved at 17:20 IST. On the phone the saved point showed as "Current location · Knowledge Park - V, Greater Noida - UPPCB", the same as the pinned row above it, and a fixed point named "current" goes stale once the user moves; so the owner **changed it to (c)** at about 18:25 IST. Without permission the tap calls `request()` first (a user tap may prompt); a grant, or a grant whose first fix outlasts the wait (`unavailable` with services on, as Now treats it, Task 14 D10), selects the live location and closes; a denial, a prompt just declined included, reads "Location permission is off for AirTruth." (review M2) and services off "Location is turned off on this phone.", in a polite live region (review M3), and the modal stays open; when the permission cannot be asked again it also offers "Open settings" (`Linking.openSettings()`), as Now does (review pass 2, N-N2). An answer that lands after the modal closed changes nothing (review M7). `relocate` and `search.currentLocationName` went with (b). The master plan's and #19's "adds a `point` place named Current location if none" is superseded; saving a fixed spot ("Home") is left for later. D8 — owner decision (c). |
| D9  | Add then select (P7) | `addAndSelect(p): Place` on the places store: `add` then `select` of the returned place, throwing what `add` throws and selecting nothing then. Search, Now's "Use this monitor" and nearest-city row (refactored onto it) and Task 16's "Save as place" call it. D9 — recommended option taken. |
| D10 | Accessibility of swipe and drag (P8) | Each saved row is one button (tap opens it on Now) with `accessibilityActions` "Move up", "Move down" (left out at the ends) and "Delete", so TalkBack users can do everything the gestures do; the swipe's own Delete button is hidden from them (review M4). The label reads like Task 14's place labels plus the alerts state: "Home, AQI 412, Severe, 14 minutes ago, alerts on". The band square carries the glyph (Task 14 D4); the band name is in the detail line. The row that is shown on Now has `accessibilityState.selected`. D10 — recommended option taken. |
| D11 | Bell | A status icon, not a control: `notifications` when `alerts` is on, `notifications-off-outline` when off, in the theme's muted colour, with the state in the row label (D10). The toggle comes with alert registration (Task 19), because switching alerts on without a push token and a registration would promise pushes that never come. D11 — recommended option taken. |
| D12 | Row content (P9) | Title: the place name; for the current location and a point place, "{name} · {monitor}" as the mockup ("Home · Lajpat Nagar"). Detail: "{band} · {distance} · {age}" for a reading (distance from the user for a station place, from the point or the user otherwise; left out when unknown); "City average · {band} · {age}" for a city; "No current reading" for a city without one; "No reading" for `no_reading`; "No monitor within 25 km" for `no_monitor`; "Loading…" before data, for the pinned row too once it has a fix ("Finding your location…" only without one; review M1). Titles wrap in full, no line cap (device check F4). The visible ages and distances use no-break spaces ("1 h 42 min ago", "19 km"), so a detail line breaks only at " · " (device check F5; `format.ts`, shared with Now and Trend; the screen-reader forms keep plain spaces). A stale reading (over 90 minutes) adds "monitor may be down" after its age. One summary function (`placeSummary`) feeds Places and Now's picker. D12 — recommended option taken. |
| D13 | The pinned current-location row | Shown when the location is `granted` (or `asking` with a fix), as spec §7.2 "when permission is on"; "Finding your location…" until the first fix. Tap → `select(null)` and switch to Now. It cannot be swiped, dragged or deleted. Not shown when denied or unavailable: Now explains those. D13 — recommended option taken. |
| D14 | Memoisation (#67, Task 15 part) | `usePlaceReading(place)` reads `useStationsSnapshot()` (the one cached snapshot), the location and `useNow()`. It memoises `selectReading` on `[place, snapshot, coords]`, with `coords` null for point and city places so a new fix re-selects only station places and the current location, and `readingAt` on `[selection, now]`. Search's index is built once per snapshot (`WeakMap`); typing re-runs only the string match. Tests count `selectReading`, `cityGroups` and `computeAqi` calls across re-renders, a minute tick and a new result. D14 — recommended option taken. |
| D15 | Navigation | `search` is registered in the root `Stack` with `presentation: 'modal'`, a header titled "Add a place" and the system back, and the tabs are the stack's `anchor`. Places → Now is `router.navigate('/')`. Search's scroll content ends the bottom safe-area inset above the Android navigation bar (device check F2); Places needs none, since the tab bar below it already takes that inset. D15 — recommended option taken. |
| D16 | Empty and error states | No places: "No saved places yet. Add a city or a monitor to check it at a glance." above "+ Add a place". Search before data: "Loading monitors…"; with the query failed and no cache: Now's no-data banner with Try again. A query with nothing: "No city or monitor matches “{query}”." D16 — recommended option taken. |
| D18 | Cached results (review M5; coordinator call) | When the refresh failed and the results come from cached data (up to 24 hours old), Search shows Now's could-not-refresh semantics (Task 14 D8): "Could not refresh. Showing data loaded at 5:30 pm." with Try again, which refetches. `useSearch` gains `offline` and `fetchedAt`. D18 — coordinator call. |
| D17 | Copy | All new strings in `en.json` under `places` and `search` (Task 16 adds `map` beside them). Band names, glyphs, ages, distances and the "{max} places" limit reuse `bands`, `age`, `format` and Now's keys. The search hint under the results is the mockup's "Pick a city to follow its average, or a station for one exact monitor." D17 — recommended option taken. |

## Implementation notes (26 October)

Built natively and test-first in this worktree, on `main` at `cb8cdb1`. Where the build differed from the text above:

1. **The dependency commit came first** (`ae70978`, pushed before any screen), so the coordinator can make one development build. No `minimumReleaseAgeExclude` was written; `expo install --check` is clean. `pnpm peers check` reports only `react-dom@19.3.1` wanting `react ^19.3.1`, which is already in `main`'s lockfile, not anything added here.
2. **`cityKey` is exported from `@airtruth/aqi`** (`geo.ts`, with a test), so Search files a station under a city by exactly the rule `cityGroups` and `findCity` use (trimmed, case-blind), not an app copy of it.
3. **The tabs are the root stack's `anchor`** (`unstable_settings` in `_layout.tsx`). Expo Router warned that a modal which is the first screen of its stack renders as a card, which a deep link to `/search` would hit. `search.test.tsx` checks the native props: the route is an `RNSModalScreen` with `stackPresentation: 'modal'` over the tabs, with the header title "Add a place".
4. **Search tests run through the real router**, because the screen sets its title with `Stack.Screen`, which needs a navigator. `places.test.tsx` does the same, and stands in for `Sortable.Grid` with a plain list whose last props the test reads, since a drag is a native gesture; the real grid renders under Jest in `nativeGestures.test.tsx`.
5. **Three tests were corrected before they first passed**, each a wrong test rather than wrong code: a city mean has no per-pollutant sub-indices (`cityAverage`), so `placesText` compares the AQI number; a closed `ReanimatedSwipeable` gives its actions `pointerEvents: 'none'`, so the hidden Delete button ignores a tap under Jest (now asserted: a stray tap deletes nothing), and deletion is tested through the Delete action; and `renderHook` calls run one after another, since concurrent ones did not re-render.
6. **The pinned row's label** while waiting for a fix is its own key (`places.labelFinding`), not two strings joined in code.
7. **Task 14's `placeholders.search`** is gone with the placeholder it titled.
8. **Owner:** D1 (b) approved as built on 26 October (coordinator, 17:20 IST). D8 (b) was approved then too, and changed to (c) that evening after the device check (D8).
9. **Device check (coordinator, 26 October, OnePlus, dev build `31b02bce` of `88cb466`):** passed the pinned row and empty state, the modal's header, back and keyboard, result colours and glyphs, the 30 cap, saving a city and a station, swipe → Delete, long-press drag with no stray tap after the drop, the order after a cold restart, and the dark theme. Findings F1–F5 are fixed (D5, D15, D3, D12). F6, the "configured linking in multiple places" console error after a font-scale change, is not this task's: see the review table. Before the check, the items to look at were a swipe inside a sortable row (gesture conflict between the swipe's pan and the drag's long press), a tap right after a drop (whether the row's `Pressable` fires), the Delete button reachable after a swipe, the modal's keyboard and back button, the current-location row's prompt, and the largest font (#20) on rows and headings.
10. **The app owns its Jest resolver** (`app/jest.resolver.cjs`; Task 16 reuses it). CI on PR #85 failed in nearly every app suite with "Cannot find module 'react-native-web/…/createReactDOMStyle.js'" from Reanimated's `js-reanimated/webUtils.js`, while everything passed locally. Reanimated's and worklets' own Jest resolvers drop the `.native` extensions when `options.basedir.includes('react-native-worklets')` (or `'react-native-reanimated'` for Reanimated's web-only list), a substring of the whole path. On Linux pnpm names Reanimated's virtual-store folder with its peer suffix (`react-native-reanimated@4.7.1_react-native-worklets@0.13.0_…`), so every file inside Reanimated matched, `ReanimatedModule/index.native.js` lost to the web `index.js`, and that requires react-native-web, which the app does not install. Windows pnpm shortens folder names over 60 characters to a hash, so it never matched there. The app's resolver applies the same two rules (and Reanimated's `WEB_ONLY_IN_JEST` list) by the package that owns the importing file, the segment after the last `node_modules` (`@scope/name` too, either separator). `jestResolver.test.ts` checks the owner of Linux-style and Windows-style paths for Reanimated, worklets, sortables and gesture handler, and failed against the substring rule first. End to end: a scratch copy installed with `virtualStoreDirMaxLength: 120` got the CI's folder name, reproduced the CI error with Reanimated's resolver, and passed the whole app suite (843 tests) with the app's. P3 is updated to match.


## Review pass 1 and the device check (26 October)

| Finding | Outcome |
| ------- | ------- |
| I1 | Fixed: station and city subtitles name the band next to its colour; `search.test.tsx` reads the visible text. |
| M1 | Fixed: the pinned row with a fix but no stations says "Loading…". |
| M2 | Fixed: any denial from "Use my current location" reads "Location permission is off for AirTruth."; a test for `canAskAgain: true`. |
| M3 | Fixed: the message is a polite live region. |
| M4 | Fixed with F3: the swipe's Delete button is hidden from assistive tech and invisible while the row is closed. |
| M5 | Fixed as D18. |
| M6 | Fixed: "{city} near {station}" in a same-name section heading. |
| M7 | Fixed: a ref cleared on unmount; an answer after the close changes nothing. |
| M8 | Fixed: `cityRows` and `cityLookup` in `packages/aqi/src/geo.ts`, with vitest cases and a fast-check property; the app keeps matching and ranking. |
| N1 | Fixed: the label leaves the subtitle's band or "No current reading" out. |
| N2 | Fixed: the memo is gone. |
| N3 | Fixed: `\p{L}\p{M}\p{N}` with the `u` flag; Devanagari cases. On the device, check that Hermes runs the Unicode property escapes (Babel may also compile them away). |
| N4 | Superseded by the owner's D8 (c): no point is saved, so no second "Current location" row. |
| N5 | Fixed: property for the order of the cities. |
| F1 | Fixed: Cities above the stations; a render-order test. |
| F2 | Fixed: Search's content ends `24 + insets.bottom`; test with a 48 pt inset. Places sits above the tab bar, which takes the inset. |
| F3 | Fixed with M4. |
| F4 | Fixed: no line cap on row and result titles; tests. |
| F5 | Fixed: no-break spaces in the short ages and distances (`format.ts`); format tests. |
| F6 | Not Task 15's. Expo Router's root builds the `NavigationContainer` above `app/_layout.tsx`; this task's layout change adds a `GestureHandlerRootView` and a `Stack.Screen` inside it and an `anchor` setting, none of which creates a container or a linking config. Android recreates the activity on a font-scale change because Expo's generated `configChanges` leave `fontScale` out, and the new root then registers linking while the old one is still registered. That is the same on `main`; for an issue. |

## Review pass 2 and the device recheck (26 October)

Pass 2 of `20d734b` confirmed every pass-1 fix, and the recheck on the phone confirmed that Hermes runs the `\p{…}` expression (Search opens and ranks), F2, F3 and F5, the band names in subtitles, Cities first and that a swipe-delete persists.

| Finding | Outcome |
| ------- | ------- |
| N-M1 | Fixed: the Delete action's wrapper is a row and the button stretches, so it fills a wrapped row's height (seen on the device: a 44 pt block at the top of a three-line row); style test. |
| F7 | Fixed (coordinator call): Cities lists name matches only (D5); "No city or monitor matches" needs no stations either; the N5 property follows. |
| N-N2 | Fixed: "Open settings" with the blocked-permission message when it cannot be asked again; test. |
| N-N3 | Fixed: the master plan cites D1–D18. |
| N-N4 | Fixed: the geo property generates unlocated stations, plus a property that they add no row. |


- Domain rules come only from `@airtruth/aqi` and Task 13's resolver. Screens re-derive no AQI, band, validity, staleness, distance or city membership.
- Every user-visible string is in `app/src/i18n/en.json` (`places`, `search`). Colour never carries meaning alone: the band name is in text next to every band square, and the square has the glyph.
- No `Platform.OS` branch, no edit to `app/android/`, `app/ios/` or `app.json`. `expo-*` only through `app/src/platform/`; `zustand` only in `app/src/store/`. No native module beyond the four of commit `ae70978`; no `eas build` here (the coordinator makes one).
- No colour literal or inline style outside `theme/tokens.ts`; no fixed heights on text, so the largest font wraps (#20). Touch targets at least 44 pt.
- TDD per CLAUDE.md: stubs first, so a new test fails on an assertion. fast-check where an input range matters. RNTL 14's `render`, `act` and `fireEvent` are async: await them.
- Commits are Conventional Commits with the `app` or `docs` scope, each leaving `pnpm check` green and ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. PR title: `feat(app): places list and station search`; the body says `Closes #19` and that it closes the Task 15 part of #67.

## Review Focus

1. A station that is stale, silent or unlocated shows a number in Search. Tests: a stale station and a silent one read "No current reading" and no number; an unlocated one is not listed.
2. A city whose monitors are all stale disappears from Search. Test: it is listed with "No current reading", and selecting it saves the centroid of its stale stations.
3. Typing re-runs the station pass. Test: `computeAqi` and `cityGroups` are not called again when the query changes over the same snapshot.
4. A gesture-only action. Tests: every saved row has Delete, Move up and Move down accessibility actions that do the same as the gestures.
5. A tap on a full list loses the user's choice silently. Test: at 10 places the modal stays open with the limit message, and a saved station picked again is selected without a message.

## File structure

```text
app/package.json, pnpm-lock.yaml       + gesture handler, Reanimated, worklets, sortables (ae70978)
app/jest.config.js, app/jest.setup.js  Reanimated setup, gesture handler mocks (ae70978)
app/jest.resolver.cjs                  the app's Jest resolver (implementation note 10)
app/app/_layout.tsx                    GestureHandlerRootView (ae70978); search as a modal
app/src/store/places.ts                + addAndSelect (D9)
packages/aqi/src/geo.ts                + cityKey, cityRows, cityLookup (D5, D6; review M8)
app/src/search/index.ts                searchIndex, search (new, pure)
app/src/hooks/useSearch.ts             useSearch (new)
app/src/hooks/usePlaceReading.ts       usePlaceReading (new)
app/src/places/text.ts                 placeSummary, placeRowLabel (new)
app/src/components/SearchResult.tsx    city and station result rows (new)
app/src/components/PlaceListRow.tsx    swipeable saved row with bell and actions (new)
app/src/components/PlaceRow.tsx        + optional trailing element, actions, selected state
app/src/now/NowContent.tsx             picker and saves through placeSummary and addAndSelect
app/src/theme/tokens.ts                + dangerBg, dangerText
app/app/(tabs)/places.tsx              the Places tab
app/app/search.tsx                     the Search modal
app/src/i18n/en.json                   + places, search
app/__tests__/{search,searchIndex,searchIndex.property,places,usePlaceReading,placesText,nativeGestures}.test.ts(x) (new)
app/__tests__/{store,contrast,theme,layoutGate,now}.test.ts(x)  updated
docs                                   this plan, master plan Task 15 and #67, spec §7.2, §7.3, §8
```

## Interfaces

```ts
// app/src/store/places.ts (added to PlacesState)
/** add, then select the place add returned; throws what add throws, selecting nothing (D9). */
addAndSelect(p: NewPlace): Place;
// relocate(key, at) was built for D8 (b) and removed with D8 (c).

// app/src/search/index.ts
export const SEARCH_MAX = 30;
export interface CityResult { key: string; group: CityGroup; aqi: AqiResult | null; count: number; near: string | null }
export interface StationResult { station: Located; aqi: AqiResult | null; city: CityResult }
export interface StationSection { city: CityResult; stations: StationResult[] }
export interface SearchResults { cities: CityResult[]; stations: StationResult[]; sections: StationSection[] }
export interface SearchIndex { /* cities and stations with their lowercase keys, built once */ }
export function searchIndex(snapshot: StationsSnapshot): SearchIndex; // cached per snapshot
export function normalise(query: string): string;
export function search(index: SearchIndex, query: string): SearchResults;

// app/src/hooks/useSearch.ts
export function useSearch(query: string): SearchResults & { status: 'loading' | 'error' | 'ready'; retry(): void };

// app/src/hooks/usePlaceReading.ts
/** One row's reading (null place: the current location); null before data or without a position. */
export function usePlaceReading(place: Place | null): PlaceReading | null;

// app/src/places/text.ts
export function placeSummary(r: PlaceReading): { aqi: AqiResult | null; ageMinutes: number | null; monitor: string | null };
export function placeDetail(t: TFunction, r: PlaceReading): string;
```

---

### Task 1: Native dependencies (D2, D3; P2, P3)

- [x] **Step 1:** `EXPO_OFFLINE=1 expo install react-native-gesture-handler react-native-reanimated react-native-worklets` (3.3.0, 4.7.1, 0.13.0) and `pnpm add react-native-sortables@1.10.1`. No `minimumReleaseAgeExclude` was written; `expo install --check` reports up to date.
- [x] **Step 2: Failing tests:** `nativeGestures.test.tsx` renders a `ReanimatedSwipeable` and a `Sortable.Grid` inside `GestureHandlerRootView` (fails: worklets' native module); `layoutGate.test.tsx` "the root layout wraps everything in GestureHandlerRootView" (fails: length 0).
- [x] **Step 3:** Jest resolver and setup (P3); `GestureHandlerRootView` in `_layout.tsx`. Both pass; `pnpm check` green. **Commit** `chore(app): add gesture handler, Reanimated and sortables for Places` (`ae70978`), pushed.

### Task 2: Store helpers (D8, D9)

**Files:** `app/src/store/places.ts`; test `app/__tests__/store.test.ts`.

- [x] **Step 1: Stubs** (`addAndSelect` returns `add`'s place without selecting; `relocate` does nothing).
- [x] **Step 2: Failing tests:** `addAndSelect` selects the new place; selects the saved place on a re-add; at 10 places throws `PlacesFullError` and leaves the selection; `relocate` moves a point and persists it; ignores a station, a city and an unknown key; throws `PlaceInvalidError` on `NaN` or lat 91 and keeps the old position.
- [x] **Step 3: Run** → FAIL on assertions. **Step 4: Implement.** **Step 5: Run** → PASS. Refactor `NowContent`'s `useSaveAndSelect` onto `addAndSelect` (its tests stay green). **Commit** `feat(app): add-and-select and relocate on the places store`. (`relocate` and its tests were removed with D8 (c).)

### Task 3: Search index (D1, D4–D6, D14)

**Files:** `app/src/search/index.ts`, `app/src/hooks/useSearch.ts`; tests `searchIndex.test.ts`, `searchIndex.property.test.ts`.

- [x] **Step 1: Stubs** returning empty results.
- [x] **Step 2: Failing tests:** "vasant" returns the Delhi stations Vasant Kunj and Vasant Vihar, grouped under Delhi, and no Bengaluru station; the Cities section lists Delhi for "vasant"; "DELHI", " delhi " and "Delhi" give the same results; "delhi" lists Delhi and New Delhi; prefix before word-prefix before contains; 40 matching stations → 30; a stale station and a silent one have `aqi: null`; an unlocated station is not listed; a city with only stale stations is listed with `aqi: null` at the centroid of those stations; a reporting city has `cityAverage`'s AQI and count; two Aurangabads 1,086 km apart are two rows with "near …"; a stale station of a reporting city sits under that city; the empty query lists nothing; the index is built once per snapshot (`cityGroups` and `computeAqi` call counts) and a new query over it calls neither. Property (fast-check, random names, cities and queries): every station result contains the query in its name or city, case-insensitively; at most 30 of each; no duplicates; ranks never decrease down the list; when 30 or fewer stations match, all of them are returned; upper- and lower-case queries give the same results.
- [x] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS. **Commit** `feat(app): search over every city and station`.

### Task 4: Row readings and text (D12, D14)

**Files:** `app/src/hooks/usePlaceReading.ts`, `app/src/places/text.ts`, `app/src/now/NowContent.tsx` (picker through `placeSummary`); tests `usePlaceReading.test.tsx`, `placesText.test.ts`.

- [x] **Step 1: Stubs.**
- [x] **Step 2: Failing tests:** `usePlaceReading` returns `resolvePlaceReading`'s value for a station, point and city place and for the current location; null before data and for the current location without coords; re-rendering with the same snapshot, place, coords and minute calls `selectReading` once; a minute tick calls `readingAt` again but not `selectReading`; a new fix re-selects a station place and the current location but not a point or city place; a new stations result re-selects once. `placeDetail` for each `PlaceReading` kind (D12), with no "Infinity" or "NaN" for a future-dated station.
- [x] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS; the `now.test.tsx` picker tests stay green. **Commit** `feat(app): per-row place readings over the shared snapshot`.

### Task 5: Components and tokens (D3, D10, D11)

**Files:** `app/src/components/{SearchResult,PlaceListRow,PlaceRow}.tsx`, `app/src/theme/tokens.ts`; tests in `components.test.tsx`, `contrast.test.ts`, `theme.test.tsx`.

- [x] **Step 1: Stubs.**
- [x] **Step 2: Failing tests:** a city result shows the city, the subtitle, the band square with the glyph and the band name in its label; a null-AQI result shows "No current reading" and no number; a station result shows the network and kind; each is a 44 pt button. `PlaceListRow` is a button with the label of D10, has Delete, Move up and Move down actions (none of up/down at the ends) that call their handlers, shows the bell state, and its Delete button calls `onDelete`. `dangerText` on `dangerBg` ≥ 4.5 in both themes.
- [x] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS. **Commit** `feat(app): search result and place list rows`.

### Task 6: The Search modal (D7, D8, D15–D17)

**Files:** `app/app/search.tsx`, `app/app/_layout.tsx`, `en.json`; test `app/__tests__/search.test.tsx`.

- [x] **Step 2: Failing tests:** typing "vasant" shows the Delhi heading with its stations and no Bengaluru one; selecting a station adds a `station` place, selects it and goes back; selecting a city adds a `city` place at the centroid and selects it; picking a saved station again selects it and adds nothing; at 10 places the limit message shows and nothing is selected; "Use my current location" with a fix adds a point "Current location" at it and selects it; tapped again elsewhere it moves that point instead of adding one; denied with no fix calls `request()` and shows the reason (as built for D8 (b); replaced with D8 (c)'s tests: granted selects the live location and saves nothing, a grant after asking does the same, a denial or services off says why and stays open, an answer after the close changes nothing); loading, no-data (Try again calls `refetch`) and no-match states; the header title is "Add a place" and the route is a modal.
- [x] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS. **Commit** `feat(app): search modal`.

### Task 7: The Places tab (D3, D10, D11, D13, D16)

**Files:** `app/app/(tabs)/places.tsx`, `en.json`; test `app/__tests__/places.test.tsx`; `tabs.test.tsx` if its placeholder assertion covers Places.

- [x] **Step 2: Failing tests:** rows render the band square colour and glyph, name, band name, distance and age for each place, and the bell state; the pinned current-location row when granted, "Finding your location…" without a fix, none when denied; tapping a row selects it and navigates to Now; tapping the pinned row selects null; the swipe action's Delete removes the place; the Delete accessibility action removes it; Move up / Move down reorder; a drag end reorders through `reorder`; "+ Add a place" pushes `/search`; the empty state; the selected row has `selected`.
- [x] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS. **Commit** `feat(app): places list with swipe to delete and drag to reorder`.

### Task 8: Docs and the gate

- [x] **Step 1:** Master plan Task 15 as built (D1, D2, D6, D8, D9) and the Task 15 part of #67 ticked; spec §7.2 (bell, accessibility actions), §7.3 and §8 (D1).
- [x] **Step 2:** `pnpm check` → green. **Commit** `docs(docs): sync plan and spec for Places and Search`. Push.
- [ ] **Step 3 (coordinator):** device check on the development build from this branch: swipe, drag, the modal, the current-location row and the largest font (#20), both themes.
