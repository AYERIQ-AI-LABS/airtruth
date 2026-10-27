# Task 16: Map features, provider abstraction and the MapLibre engine — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Map tab (spec §7.4): every located station of the five networks on a MapLibre map with OpenFreeMap tiles, coloured by the chosen parameter's sub-index, circles for reference stations and squares for sensors, stale ones at 40% opacity, clusters when zoomed out, a legend, parameter chips, a station sheet with "Save as place", and the user's position as a dot from the one-shot fix. Behind one `MapProvider` abstraction that Task 16b adds Google Maps to. Folded in: #64 (no live location feed on the map), the Task 16 part of #67 (features built once per data update, parameter and minute), the open items of #20 (the Android navigation bar following a live theme change, the deferred minors), and wiring TanStack's `onlineManager` to NetInfo (Task 11 D11, Task 14 D8). Issue #20.

**Architecture:** Five layers.

- `@airtruth/aqi` gains only `MAP_ENGINES` and `MapEngine` (beside `RemoteConfigSchema`, which already has the enum). Values, bands, validity and staleness come from it unchanged (`concentrationsOf`, `subIndex`, `bandFor`, `hasLocation`, `isStale`, `kindOf`, `computeAqi`, `ageMinutes`).
- `app/src/map/features.ts` is pure: `toFeatureCollection(stations, param, now)`. `app/src/map/useMapFeatures.ts` memoises it over the shared stations snapshot (#67). `app/src/map/MapProvider.ts` holds the engine types and `availableEngines`, `defaultEngine`, `resolveEngine`.
- `app/src/map/MapLibreMap.tsx` implements `MapProps` with `@maplibre/maplibre-react-native` 11; `app/src/map/maplibreStyle.ts` names the two OpenFreeMap styles.
- `app/src/components/{MapOverlay,StationSheet}.tsx` are engine-agnostic and presentational; they reuse Now's text helpers (`aqiNumber`, `bandName`) and `format.ts`.
- `app/app/(tabs)/map.tsx` reads the snapshot, the location, the settings and the remote config, picks the engine and renders it inside the overlay. Outside the map, `app/src/platform/navigationBar.ts` and `app/src/api/queryClient.ts` take the #20 and NetInfo items.

**Tech Stack:** Expo SDK 58 (RN 0.88, React 19.3), TypeScript 5.9, TanStack Query 5.104, Zustand 5, i18next 26. New native modules (commit `7932464`, pushed first so the coordinator can start the development build): `@maplibre/maplibre-react-native` 11.5.0 with its config plugin, `@react-native-community/netinfo` 12.0.1 and `expo-navigation-bar` ~58.0.4 (SDK 58's bundled versions), plus `@types/geojson`. Jest with `jest-expo`, RNTL 14, fast-check 4.10.2.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.4 (Map), §7.8 (map engine row), §8 (validity), §12 (two engines, 44 pt targets, largest font); `docs/tech/2026-10-22-airtruth-1.0-technology.md` ADR-2; `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Global Constraints, § Tasks 16 and 16b; `docs/superpowers/plans/2026-10-26-task-11b-remote-config.md` D20 (`defaultMapEngine`); `docs/superpowers/plans/2026-10-25-task-11-api-client.md` D11 and `docs/superpowers/plans/2026-10-26-task-14-now-screen.md` P8, D8 (NetInfo); `docs/superpowers/plans/2026-10-26-task-15-places-search.md` D9 (`addAndSelect`), note 10 (the Jest resolver), F5 (no-break spaces); mockups `docs/mockups/all-screens-both-themes.html` (Map); issues #20, #64, #67.

## Probe findings that shaped this plan

Baseline: `main` at `48cd967` (Task 15 merged). Branch `feat/app-map`, worktree `.claude/worktrees/app-map`; the branch was started on `cb8cdb1`, paused while Task 15 went first, then rebased.

1. **P1: MapLibre React Native 11 renamed its components.** The plan names v10's `ShapeSource`, `CircleLayer` and `SymbolLayer`. 11.5.0 (4 October 2026, the current release; peer `react-native >= 0.80`, `expo >= 54`, New Architecture) has `Map`, `Camera`, `GeoJSONSource`, `Layer` (with `type`), `Images`, and the style spec's `paint`/`layout` props. Its config plugin only sets Gradle properties and Podfile values. See D2.
2. **P2: station ids repeat across networks.** `id` is unique only within a provider, so a feature id of `station.id` alone can open the wrong station's sheet. The app already keys stations by `stationKey(provider, id)` (`useNearest.ts`). See D3.
3. **P3: MapLibre's location parts start a live feed** (#64). `UserLocation`, `NativeUserLocation`, `useCurrentPosition`, `LocationManager` and `Camera`'s `trackUserLocation` all subscribe to location updates. `Map` itself does not. Its Android manifest adds `ACCESS_FINE_LOCATION`, which `expo-location`'s plugin already adds, so the permissions do not change. See D8.
4. **P4: squares need an image.** A circle layer cannot draw a square, and a text "■" depends on the style's glyph ranges. A symbol layer with an SDF square image, tinted per feature with `icon-color`, draws it in any colour. See D7.
5. **P5: the navigation bar (#20).** The device check found the bar follows the theme at launch but not a live change. `expo-navigation-bar`'s `NavigationBar` component sets `isAppearanceLightNavigationBars` on every style change, and with contrast enforced (the default) Android draws its three-button scrim from that flag, so the scrim follows too. Its iOS build is a component that renders `null`. See D17.
6. **P6: NetInfo and TanStack's default network mode** (Task 14 P8, D8). With `onlineManager` fed by NetInfo and the default `networkMode: 'online'`, an offline fetch does not fail: it **pauses** (`fetchStatus: 'paused'`) until the phone reconnects. Three things would then break: pull to refresh on Now awaits `refetch()`, which would not settle offline, so the spinner would spin until reconnect; a first launch offline would stay `pending` and show the skeleton forever instead of the no-data error; and a refresh that could not run would leave `status: 'success'`, so Now's "Could not refresh" banner (`offline = status === 'error'`) would never show. See D20.
7. **P7 (checked, not a problem): a reconnect after a failed refresh.** The worry was that `refetchOnReconnect` refetches only stale data, so a pull to refresh that failed offline inside the 15-minute `staleTime` would not be retried on reconnect. TanStack 5.104 marks a query `isInvalidated` when its fetch fails, which counts as stale, so the default retries it. `network.test.tsx` pins that, and a custom `refetchOnReconnect` written for it was removed again (implementation note 4).
8. **P8: the remote config default is `google`** (`DEFAULT_REMOTE_CONFIG.defaultMapEngine`). With no Google engine in this task, `resolveEngine('google')` must give `maplibre`. See D10.
9. **P9: `app.json` → `app.config.ts`.** Six tests and the Jest `expo-constants` mock read `app.json`; a `jestSetup` test was written to fail once `app.config` existed (Task 11b, N13). `EXPO_OFFLINE=1 npx expo config --json` before and after (public and prebuild types) differs only by the MapLibre plugin entry and `extra.googleMapsEnabled: false` (plus Expo's internal `dynamicConfigPath`). See D1.
10. **P10: mockup differences.** The mockup's subtitle counts the monitors of a region ("Delhi NCR · 62 monitors"), its cluster bubble is red, and its legend floats over the map. A region count changes with every camera move, and a coloured cluster carries meaning by colour alone. See D7, D11.

## Decisions

The coordinator delegated the calls to the implementer on 26 October 2026, as for Tasks 13 to 15. Rows marked **Owner** are for the owner's review.

| #   | Question | Options and choice |
| --- | -------- | ------------------ |
| D1  | Config file (P9) | `app/app.config.ts` exports the same `ExpoConfig` object (typed with `expo/config`'s `ExpoConfig`) plus `extra.googleMapsEnabled: false` and the MapLibre plugin. `app.json` is deleted. Tests import `../app.config`; the `expo-constants` Jest mock serves it; the N13 guard test became "app.json is gone, and the mock serves app.config.ts". Comments and docs that said `app.json` (`worker/README.md`, `docs/api/worker-v1.md`, `gen-config-key.mjs`) now say `app.config.ts`. D1 — taken. |
| D2  | MapLibre version and API (P1) | 11.5.0, exact pin, with its plugin and no options (OpenGL, the default location engine, which nothing starts). The code uses v11's `Map`, `Camera`, `GeoJSONSource`, `Layer type=…` and `Images`; the master plan's v10 names are updated. D2 — taken. |
| D3  | Feature ids (P2) | A feature's `id` and `properties.id` are `stationKey(provider, id)` (`"cpcb:site_123"`). The sheet looks the station up in `snapshot.byId`. D3 — taken. |
| D4  | Marker value | `value = subIndex(param, concentrationsOf(s)[param])`, so an implausible reading (A7) is missing, not Severe; `null` when the station has no usable value for `param`. `band = bandFor(value)`, `color = BAND_COLORS[band]`, or the neutral `NO_READING_COLOR` with `band: null`. Stations with no value for `param` are still drawn (grey, no glyph), so the map's coverage does not change with the parameter, and the sheet shows what they do report. Stations without a location are left out (`hasLocation`). A property test covers random stations and every parameter. D4 — taken. |
| D5  | Stale | `stale = isStale(s, now)` (2 h, `STALE_MINUTES`; future-dated or unreadable is stale), `opacity` 0.4 when stale, else 1. `now` is `useNow()`'s minute, not the snapshot's fetch time: the map shows how old a reading is now. D5 — taken. |
| D6  | When features are built (#67) | `useMapFeatures(param)` memoises `toFeatureCollection(snapshot.stations, param, now)` on `[snapshot, param, now]`, with `snapshot` from the shared `useStationsSnapshot()` and `now` from `useNow()`. The sheet's selection, the camera and the theme live outside that memo, and `MapLibreMap` is `memo`ised on its props, so a sheet opening or a pan neither rebuilds the collection nor re-sends it to the native source. Tests spy on `toFeatureCollection`. D6 — taken. |
| D7  | Markers and clusters (P4, P10; round 2, A) | Every marker is **one symbol** in a single `markers` layer: an SDF circle (`assets/map/circle-sdf.png`) for a reference station or an SDF square (`assets/map/square-sdf.png`) for a sensor, chosen by `icon-image` from `kind`, both 48 × 48 images with a 32 px shape drawn at `icon-size` 0.55 (about 18 px across, as the first build's 9 px circle) and tinted by `icon-color`; the band glyph (`bands.<band>.glyph`, from `en.json`) is the same symbol's `text-field`, in `BAND_TEXT[band]`. One symbol per marker places and sorts its fill and its letter together: the first build's separate circle, square and glyph layers stacked by layer, so a fresh Good square drew over a fresh Severe circle and the circle's "X" then drew over the green square (review pass 2, A). `symbol-sort-key` = `coalesce(value, -1) - (stale ? 1000 : 0)`: fresh above stale, the worse sub-index above the better, no value lowest, within each map tile, since MapLibre sorts a layer's symbols tile by tile (I1, A). The expression and the JS `sortKey` live together in `src/map/markerOrder.ts`; `markerOrder.test.ts` evaluates the expression with `@maplibre/maplibre-gl-style-spec` against `sortKey` (round 3). A tap takes a cluster under it first; otherwise `pickStation` opens the station nearest the tap's `lngLat`, and of markers at one spot the one with the highest sort key, because MapLibre lists the hitbox's features in no drawing order (round 3). A fresh marker has a 1.5 px halo in the theme's background colour; a stale one fades its fill to 40% and drops the halo, which an SDF draws under the whole fill and would show dark through it (F1), while its glyph keeps full opacity with a halo in the band colour (review M2). Both images use MapLibre's SDF encoding, edge at 192 and about 32 levels per pixel (F1; the first square used 8, which spread the halo over the whole image); `markerSdf.test.ts` decodes both. Clusters: `cluster: true`, `clusterRadius: CLUSTER_RADIUS` (40) and `clusterMaxZoom: CLUSTER_MAX_ZOOM` (`CITY_ZOOM` − 1 = 9), so clusters form only below city zoom (spec §7.4; **coordinator call I1** after the device showed central Delhi as almost all bubbles at zoom 10). The constants live in `MapProvider.ts`, and Task 16b's supercluster `maxZoom` uses the same one, drawn neutral (theme surface, text-coloured outline and count), not coloured by a band, because a coloured bubble would carry meaning by colour alone (the mockup's red bubble). A cluster tap eases the camera to `getClusterExpansionZoom`. The source's 44 px hitbox sets the tap target for every marker. R1 (device): after a theme switch, or an activity recreation at font scale 1.35, only the letters remained. MapLibre RN 11.5's `setReactMapStyle` (`MLRNMapView.kt:816-838`) re-adds only sources to a newly loaded style, not `MLRNImages`, but its `onStyleImageMissing` path (`MLRNImages.kt:120-135`) should restore them with a placeholder and then the bitmap, so the likely cause is that the late bitmap triggers no symbol re-layout (likely; to be confirmed on the device). Every style load after the first remounts `Images` with names new to that load (`circle-N`, `square-N`), which the marker layer follows: new `icon-image` names force the re-layout, and the old images' removal cannot take the new ones with it. A reload re-serialises no features (tested). Fallback if it ever flickers: a `pnpm patch` of MapLibre RN that re-adds the images in the `setStyle` callback. D7 — taken. |
| D8  | The user dot (#64, P3) | One `GeoJSONSource` with a single point from `MapProps.userLocation` (= `useLocation().coords`, the one-shot fix) and a circle layer (blue `#3b82f6` with a white ring, as the mockup); nothing when `null`. No `UserLocation`, `NativeUserLocation`, `useCurrentPosition`, `LocationManager` or `trackUserLocation`. The map never prompts: `useLocation()` only starts the store. No "centre on me" button in 1.0. Tests: the dot follows `userLocation`, there is none for `null`, `expo-location`'s `watchPositionAsync` and MapLibre's `LocationManager.start` are never called and `UserLocation` is never rendered. D8 — taken. |
| D9  | First camera | Once at mount: the current fix at zoom 10; else the selected place at zoom 10; else India (22.6° N, 79.0° E) at zoom 3.8. A later fix does not move the camera (the user may have panned). North up only (**coordinator call F4**: a style reload on a theme switch left a bearing and the compass): rotate and pitch gestures are off, the compass is hidden, and the camera pins `bearing` and `pitch` at 0. D9 — taken. |
| D10 | Engine choice (P8) | `MAP_ENGINES` and `MapEngine` move to `@airtruth/aqi` `config.ts` and the remote config schema uses them. `MapProvider.ts` re-exports the type; `availableEngines(extra = expo extra)` is `['google', 'maplibre']` only when `extra.googleMapsEnabled === true`; `defaultEngine` is the first available; `resolveEngine(preferred, available)` returns `preferred` if available, else the default. The settings store gains `mapEngine: MapEngine \| undefined` (default `undefined`, validated on load like the other fields). The map tab renders `ENGINES[resolveEngine(settings.mapEngine ?? remote.defaultMapEngine)] ?? MapLibreMap`, where `ENGINES` has only `maplibre` until Task 16b. D10 — taken. |
| D11 | Layout (P10) | The screen's title "Map" with the subtitle "{n} monitors · {k} with a PM2.5 reading" (the whole map, not the visible region, so it never changes on a pan), then the four parameter chips (radios with `checked` in a labelled radiogroup, round 2 N-b; 44 pt), then the map, then the legend below it as a wrapping row: six swatches with their glyph and band name, "No reading" in grey, and "● reference station", "■ community sensor" (the kind names Now uses). Each legend entry is one accessible element named by its band, and the chips are a labelled radiogroup (review N6, N-b). Below the map rather than floating over it, so it wraps at the largest font without covering the map; from font scale 1.3 the map's minimum height drops from 240 to 140 pt so the chips and legend are never clipped (review M3). The OSM attribution text sits over the map's bottom-left corner, MapLibre's attribution button at the bottom-right. D11 — taken. |
| D12 | The sheet | A React Native `Modal` (`transparent`, `animationType="slide"`, `onRequestClose` for the back button) with a dimmed backdrop that closes it, the panel at the bottom with the bottom safe-area inset as padding. No gesture library: a tap on the backdrop or "Close" (44 pt) dismisses it. It reads the station from `snapshot.byId` at render, so it shows the latest data; if the station leaves the feed the tab clears its selection, so the sheet closes for good and does not reopen when the station returns (review N4). While it slides out it keeps showing the last station, not an empty scrim (review N5). D12 — taken. |
| D13 | Sheet content and "Save as place" | Header: the station name. Line: "{network} · {kind}". The AQI block: number ("500+" when capped), band name and glyph on the band colour with `BAND_TEXT`, "partial" when incomplete; "No reading" with no colour when `computeAqi(concentrationsOf(s))` is null. Age: "Read 14 min ago" (short, no-break spaces) or "Read time unclear", which then stands alone (review N1); "Not reporting for over {hours} hours" (from `STALE_MINUTES`, review N2) when a readable time is over 2 hours old. Then what the marker shows, since the map's parameter sub-index can differ from the full AQI (F3, from the device: an "S" marker opened a "185 Moderate" sheet): "On the map: PM2.5 95 · Satisfactory", or "On the map: PM2.5, no reading"; the number, band and capped flag come from `computeAqi` of that parameter alone and are formatted as the AQI block, so PM2.5 900 reads "500+" (round 2, B). Then every usable pollutant value (`concentrationsOf`, `POLLUTANTS` order) as "PM2.5 148 µg/m³". "Save as place" calls `usePlaces.getState().addAndSelect({ kind: 'station', name, provider, stationId, lat, lon, alerts: false })` (Task 15 D9), closes the sheet and switches to Now, which then shows it; a station saved earlier is found, not added twice (Task 12 D8). `PlacesFullError` keeps the sheet open with "You have 10 saved places. Remove one in Places to save this monitor."; any other error with "Could not save this monitor as a place." D13 — taken. |
| D14 | Text alternative | MapLibre's layers are not reachable by a screen reader. The map view is one element labelled "Map of {n} air quality monitors" with the hint "Search or Places list them by name"; the subtitle gives the counts; the legend is text; the sheet is fully labelled. TalkBack users reach any monitor through Search (Task 15). D14 — taken. |
| D15 | Styles and attribution | `https://tiles.openfreemap.org/styles/liberty` (light) and `…/styles/dark` (dark) from `useTheme().name`. MapLibre's attribution button stays on (it lists the style's OpenFreeMap, OpenMapTiles and OpenStreetMap credits), the MapLibre logo is off (not required), and the visible text "© OpenStreetMap contributors" (`map.attribution`) is drawn over the map as the mockup and ADR-2 ask. Glyph and count labels use the styles' own font `Noto Sans Bold`. D15 — taken. |
| D16 | `predictiveBackGestureEnabled` (#20 minor; **Owner: off for 1.0, 27 October**) | (a) On. (b) Off for 1.0, revisit at 1.1. Built as (b), changed to (a) by the owner on 26 October (`76ad6bd`), and **back to (b) by the owner on 27 October** (`d896338`) after the device check: on the OnePlus (Android 13) Back on the Places and Map tabs left the app, and in Search the second Back left the app instead of closing the modal; only the station sheet still closed. Root cause: with `android:enableOnBackInvokedCallback="true"`, Android 13 and later stop calling `Activity.onBackPressed()`, which is where RN 0.88's `ReactActivity` hands Back to JS `BackHandler`; its `OnBackPressedCallback` bridge (`ReactActivity.java:31-38, 62-63`) is registered only when `AndroidVersion.isAtLeastTargetSdk36` holds (`AndroidVersion.kt:58-60`), which needs the device itself on Android 16+, so on Android 13-15 nothing forwards Back and the default finishes the activity. RN's `Modal` registers its own callback on its dialog's dispatcher, which is why the sheet still closed. The `76ad6bd` analysis read only the targetSdk half of that check. Revisit at 1.1: a small config plugin that registers the same always-enabled callback in `MainActivity` on every API level would route Back to JS with predictive back on (a native change, not built). A test pins `false`. D16 — owner decision. |
| D17 | Navigation bar (#20, P5) | `app/src/platform/navigationBar.ts` (the `expo-*` wrapper rule) exports `NavigationBar` and `navigationBarStyle(theme)` (`'light'` buttons on dark, `'dark'` on light). The root layout renders `<NavigationBar style={navigationBarStyle(name)} />` beside the `StatusBar`, so a live theme change, from the system or the app's setting, restyles the bar. The first build kept `enforceContrast` at its default (true), and the device check (F2) showed the bar keeping the launch theme's scrim through `cmd uimode night yes`: with contrast enforced, Android draws its own scrim behind the three-button bar, and expo-navigation-bar's `style` only takes effect with the plugin's `enforceContrast: false` (its `NavigationBarProps` docs). So `app.config.ts` configures `['expo-navigation-bar', { enforceContrast: false }]` (`9b92d8c`, a native change): the bar shows the app's own background: the tab bar extends under it on the five tabs, and the screens without one pad the bottom inset (Search, the station sheet and, since round 2 C, the explainer with `24 + insets.bottom`; the share placeholder has no list until Task 20, which must pad it too) and takes the button style set on every theme change. The iOS build renders nothing. Test: the layout passes `light` in dark, then `dark` after the theme setting changes, without a remount. D17 — taken; the coordinator checks it on the OnePlus. |
| D18 | `tabIcon` (#20 minor) | Hoisted: one module-level `TAB_ICONS` record of the five icon components, so a theme change re-renders the tabs without creating new component types. D18 — taken. |
| D19 | Favicon and splash placeholders (#20 minor) | Left as they are; the app icon task (spec §18) replaces them. D19 — taken. |
| D20 | NetInfo (Task 11 D11, Task 14 D8; P6, P7) | `watchNetwork(subscribe = NetInfo.addEventListener)` in `queryClient.ts` sets `onlineManager.setEventListener`, mapping `isConnected === false` to offline and `true` or `null` (unknown) to online; `ApiProviders` runs it in an effect next to `watchAppFocus`. The query client's defaults become `networkMode: 'offlineFirst'`, so a fetch while offline still runs once and fails as today (Now's "Could not refresh" semantics, pull to refresh settling and the first-launch error state are unchanged), and the default `refetchOnReconnect` stays, which retries a failed refresh (TanStack marks it invalidated, P7) and otherwise refetches only stale data. Options rejected: (a) the default `online` mode (P6); (b) `always` mode, which turns reconnect refetches off. Task 11 D11 and Task 14 D8 are updated. D20 — taken. |
| D21 | Copy | All new strings under `map` in `en.json`. Band names, glyphs, pollutant names and units, ages and the place-limit number reuse `bands`, `pollutants`, `age`, `format` and `MAX_PLACES`. Parameter chips use the pollutant names ("PM2.5", "PM10", "NO₂", "O₃"). D21 — taken. |
| D22 | Map data states | Before any data: the map with no markers and the subtitle "Loading monitors…". No data and the query failed: Now's no-data banner with "Try again" (`refetch()`). A refresh that failed with cached data: "Could not refresh. Showing data loaded at 7:14 am." with "Try again" (Task 14 D8 wording). Tiles that cannot load leave the map blank under the markers; nothing else changes. D22 — taken. |
| D23 | Jest | `jest.setup.js` mocks `@maplibre/maplibre-react-native` with host-component stand-ins from `app/test/maplibreMock.tsx` (each renders a `View` carrying its props, `Camera` and `GeoJSONSource` expose their ref methods as `jest.fn`s), mocks NetInfo with the package's own `jest/netinfo-mock.js`, and leaves `expo-navigation-bar` real (its iOS build, which Jest uses, is a no-op component). The app's resolver (Task 15 note 10) needs no change; a resolver test pins that neither package is routed to a web build. D23 — taken. |

## Implementation notes (26 October)

Built natively and test-first in this worktree, rebased onto `48cd967` after Task 15 merged. Where the build differed from the text above:

1. **The dependency commit came first** (`7932464`, pushed before any screen) so the coordinator can start the development build. The rebase onto Task 15 merged `package.json` and the lockfile cleanly; `pnpm install --frozen-lockfile` confirmed the lockfile, no `minimumReleaseAgeExclude` was written, and `expo install --check` and `expo-doctor` (20/20) passed offline.
2. **The appConfig tests passed at once**, because `app.config.ts` was written before them in the first session. They were then seen failing with the two new entries removed, and passing with them restored.
3. **`app/src/assets.d.ts`** declares `*.png`: Expo's `expo-env.d.ts` declares it too, but `expo start` generates that file and it is not committed, so CI's typecheck would miss the sensor image import.
4. **P7 was wrong.** A custom `refetchOnReconnect` (retry a failed query even while fresh) was built to the D20 text. Swapping it back to the default left the reconnect test green: TanStack marks a failed query invalidated, so the default already retries it. It was removed before the commit (least code), and P7 and D20 now say so.
5. **One test was corrected before it first passed:** the Map tab's PM10 subtitle expected 3 stations with PM10, but the fixture's stale station reports PM2.5 only, so 2 is right.
6. **The NetInfo client tests mount the client** (`client.mount()`), as `QueryClientProvider` does: an unmounted client never hears `onlineManager`, so the reconnect tests would pass vacuously. Each client is cleared after its test, or its 24-hour gc timer keeps Jest from exiting.
7. **`StationSheet` keeps its save message per station** (`{ station, text }` in state) instead of clearing it in an effect, which `react-hooks/set-state-in-effect` rejects; a test opens another station and expects no message.
8. **Predictive back turned on** (owner, D16) in its own commit `76ad6bd`, then **off again** in `d896338` (owner, 27 October) after Back left the app on Android 13 (D16).
9. **Shared helper for Task 15's reconcile:** "Save as place" calls the places store's `addAndSelect` (Task 15 D9) directly; no new helper.
10. **Not done here:** the device check (back swipes and the back button on every route, clusters and the sheet in both themes, the navigation bar on a live theme switch, the GPS indicator with the Map tab open, offline through `svc wifi/data disable`), the largest font, the EAS builds and the PR are the coordinator's.

## Review pass 1 and the device check (26–27 October)

Review pass 1 of `2f6470b` found 1 Important, 4 Minor and 9 Nits; the coordinator's device check (OnePlus, Android 13, build `d5914d88`) added F1–F4. Each behaviour change got a failing test first.

| Finding | Outcome |
| ------- | ------- |
| I1 | Coordinator call from the device: `clusterMaxZoom = CITY_ZOOM - 1`, shared constants in `MapProvider.ts`, sort keys put worse bands on top (D7). `b89a221`. |
| M1 | `useMapFeatures` rebuilds on a minute only when a station crossed the stale line (a per-snapshot, per-parameter cache keyed by the stale signature), the engine serialises each collection once and keeps the source element while nothing it shows changes, and `onPress` is stable. Tests: a quiet minute, a minute that turns a station stale, and a fix and theme change that send nothing (D6). `5db0e5f`. |
| M2 | A stale glyph keeps full opacity with a halo in the band colour (D7). `5db0e5f`. |
| M3 | From font scale 1.3 the map's minimum height drops to 140 pt (D11). `0b8a5f8`. |
| M4 | A stand-in Google engine and a `resolveEngine` spy prove the tab draws what `resolveEngine` names (`ENGINES` moved to `src/map/engines.ts`); `mapLocation.test.tsx` renders the tab over the real location store and a fake `expo-location`: one Balanced fix, no watch or MapLibre `LocationManager`. `f0d27cd`. |
| N1, N2, N3, N5 | The sheet: one line for an unreadable time; hours from `STALE_MINUTES`; the unused `map.sheet.values` removed; the last station kept while the sheet slides out (D12, D13). `b20ea7c`. |
| N4 | A station that leaves the feed clears the selection (D12). `f0d27cd`. |
| N6 | Legend entries are one element each, the chips a labelled radiogroup (D11). `0b8a5f8`. |
| N7 | The file-structure block no longer lists `refetchOnReconnect`. |
| N8 | The ESLint message and the master plan's wrapper list name `navigationBar.ts`. |
| N9 | D11 says "■ community sensor", as `en.json` does. |
| F1 | The SDF image used the wrong scale, so a 1.5 px halo filled the whole image and darkened a stale square; regenerated at MapLibre's scale with a decoding test, and stale squares drop the halo (D7). `b89a221`. |
| F2 | Contrast enforcement kept Android's scrim from the launch theme; `enforceContrast: false` (D17). `9b92d8c`, a native change. |
| F3 | "On the map: PM2.5 95 · Satisfactory" in the sheet (D13). `b20ea7c`. |
| F4 | North up: no rotate or pitch, no compass, bearing and pitch pinned at 0 (D9). `b89a221`. |

Review pass 2 of `616c6fe` confirmed every pass-1 fix (M3 waits for the device) and the predictive back, contrast and M1 claims, and found:

| Finding | Outcome |
| ------- | ------- |
| A | One symbol per marker, sorted across kinds; SDF circle image with a decode test (D7). `7418c2b`. |
| B | The "On the map" line uses `computeAqi` of the parameter, so a capped reading reads 500+ (D13). `8a6b6a9`. |
| C | The explainer pads `24 + insets.bottom`; every other screen checked (D17). `b9d189e`. |
| N-a | The camera's `initialViewState` is memoised, so no new stop is sent on a re-render. `7418c2b`. |
| N-b | The chips are radios with `checked` (D11). `1e9ed14`. |
| N-c | Stale below fresh in the sort key, with A. |

Review of `616c6fe..56c9407` (round 3) confirmed A, B, C, N-a, N-b and N-c and that one symbol layer meets D7, and found:

| Finding | Outcome |
| ------- | ------- |
| 1 | A tap opens the station nearest it, ties to the marker on top (`pickStation`), clusters first (D7). |
| 2 | The sort-key expression and `sortKey` share `markerOrder.ts`; a property test evaluates the expression with the style spec, added as an exact devDependency (26.2.1, the version MapLibre RN uses). |
| 3 | D7 and spec §7.4 say the order holds within a map tile. |
| 4 | `remoteConfigSwitch.test.tsx` waits 5 s per phase (pure-JS Ed25519 under load) and keeps every AppState handler. |

Device recheck of `103cc94` (build `47e47a1f`): city-zoom markers, worse on top, crowded taps, square colours and sizes, north up, the "On the map" line, the nav bar on a live theme switch (F2), Back closing only the sheet, the explainer's inset and an offline cold start all passed; M3 passed at font scale 1.35. Two regressions:

| Finding | Outcome |
| ------- | ------- |
| R1 | Marker images lost after a style reload (a theme switch, or an activity recreation): `Images` remounts with per-load names after each later load (D7). `43cab08`; tests for a theme switch, a reload with no theme change and a fresh mount. |
| R2 | With predictive back on, Back left the app on Android 13; owner turned it off for 1.0 (D16). `d896338`, a native change. |

Device check passes (coordinator, 26 October): both styles, band letters, the dot on the fix, the OSM credit and attribution button, the legend, chip recolouring and counts, the sheet and back closing only it, cluster zoom, #64 (`dumpsys location` shows no request from the app with the Map tab open; no location icon), and offline with NetInfo (could not refresh, pull to refresh finishing, a refetch by itself on reconnect). Still open: the largest font and the back swipes on the predictive-back build.

## Review Focus

1. A live location feed on the map (#64). Tests: `watchPositionAsync` and `LocationManager.start` are never called, `UserLocation` is never rendered, the dot is exactly `userLocation`, and there is none when it is null.
2. The feature collection rebuilt on a pan or a sheet (#67). Tests: re-rendering with the same snapshot, parameter and minute, opening and closing the sheet, or a camera event, calls `toFeatureCollection` no more; a new stations result, a parameter change or a minute tick calls it once.
3. An implausible or missing value painted as a band (A7). Property test: `value` is `null` exactly when `concentrationsOf(s)[param]` is absent, and otherwise equals `subIndex`, with `band = bandFor(value)`.
4. Colour alone. Tests: every legend swatch has its band name in text, markers carry the glyph, chips are buttons with `selected`, the sheet names the band next to its colour and its text on the band colour is `BAND_TEXT`.
5. Could not refresh broken by NetInfo (P6). Tests: with `onlineManager` offline, a stations refetch that fails ends `error` (not `paused`), and `refetch()` settles; reconnecting refetches an errored query once and leaves a fresh successful one alone.

## File structure

```text
packages/aqi/src/config.ts               + MAP_ENGINES, MapEngine (D10)
app/app.config.ts                        replaces app.json (D1, D16)
app/assets/map/{square,circle}-sdf.png   the marker shapes (D7)
app/src/map/features.ts                  MapParam, StationFeatureProps, toFeatureCollection, NO_READING_COLOR
app/src/map/useMapFeatures.ts            memoised features and counts (D6)
app/src/map/camera.ts                    initialCamera (D9)
app/src/map/engines.ts                   ENGINES, the engine components this build ships (D10)
app/src/assets.d.ts                      *.png module type (expo-env.d.ts is not committed)
app/src/map/MapProvider.ts               MapEngine, MapProps, availableEngines, defaultEngine, resolveEngine
app/src/map/maplibreStyle.ts             OpenFreeMap style URLs
app/src/map/MapLibreMap.tsx              the engine (D7, D8, D15)
app/src/components/MapOverlay.tsx        subtitle, chips, legend, banners (D11, D22)
app/src/components/StationSheet.tsx      the sheet (D12, D13)
app/src/platform/navigationBar.ts        expo-navigation-bar wrapper (D17)
app/src/api/queryClient.ts               + watchNetwork, offlineFirst (D20)
app/src/api/ApiProviders.tsx             + watchNetwork effect
app/src/store/settings.ts                + mapEngine
app/app/_layout.tsx                      + NavigationBar
app/app/(tabs)/_layout.tsx               hoisted TAB_ICONS (D18)
app/app/(tabs)/map.tsx                   the Map tab
app/src/i18n/en.json                     + map
app/jest.setup.js  app/test/maplibreMock.tsx
app/__tests__/{mapFeatures,mapFeatures.property,mapProvider,useMapFeatures,mapLibreMap,stationSheet,mapOverlay,map,navigationBar,network}.test.ts(x)
app/__tests__/{appConfig,jestSetup,jestResolver,store}.test.ts   extended
docs                                     this plan; master plan Tasks 11, 14, 16, 16b; spec §7.4; Task 11 D11, Task 14 D8
```

## Interfaces

```ts
// packages/aqi/src/config.ts
export const MAP_ENGINES = ['google', 'maplibre'] as const;
export type MapEngine = (typeof MAP_ENGINES)[number];

// app/src/map/features.ts
export const MAP_PARAMS = ['pm25', 'pm10', 'no2', 'o3'] as const;
export type MapParam = (typeof MAP_PARAMS)[number];
export interface StationFeatureProps {
  id: string; // stationKey(provider, id) (D3)
  provider: ProviderId;
  name: string;
  value: number | null; // subIndex for param (D4)
  band: Band | null;
  color: string; // BAND_COLORS[band] or NO_READING_COLOR
  kind: StationKind;
  stale: boolean;
  opacity: 1 | 0.4;
}
export type StationFeatures = FeatureCollection<Point, StationFeatureProps>;
export function toFeatureCollection(stations: readonly Station[], param: MapParam, now: Date): StationFeatures;

// app/src/map/useMapFeatures.ts
export function useMapFeatures(param: MapParam): {
  features: StationFeatures;
  total: number; // located stations on the map
  withValue: number; // of those, with a value for param
};

// app/src/map/MapProvider.ts
export type { MapEngine } from '@airtruth/aqi';
export interface MapProps {
  features: StationFeatures;
  theme: ThemeName;
  userLocation: LatLon | null;
  initialCenter: LatLon;
  initialZoom: number;
  onPressStation(id: string): void;
}
export function availableEngines(extra?: Record<string, unknown>): MapEngine[];
export function defaultEngine(available?: MapEngine[]): MapEngine;
export function resolveEngine(preferred: MapEngine | undefined, available?: MapEngine[]): MapEngine;

// app/src/platform/navigationBar.ts
export { NavigationBar } from 'expo-navigation-bar';
export function navigationBarStyle(theme: ThemeName): 'light' | 'dark';

// app/src/api/queryClient.ts
export function watchNetwork(subscribe?: (listener: (s: { isConnected: boolean | null }) => void) => () => void): () => void;

// components
MapOverlay({ param; onParam(p); mapLabel: string; banner?: ReactNode; children }) // the subtitle is the Screen's
StationSheet({ station: Station | null; network: string; now: Date; onClose(): void; onSaved(): void })

// app/src/map/camera.ts
export const INDIA: { center: LatLon; zoom: 3.8 };
export const CITY_ZOOM = 10;
export function initialCamera(fix: LatLon | null, place: LatLon | null): { center: LatLon; zoom: number };
```

---

### Task 1: Dependencies and `app.config.ts` (D1, D2, D16)

- [x] `EXPO_OFFLINE=1 expo install expo-navigation-bar @react-native-community/netinfo` (SDK 58's versions); `pnpm add --save-exact @maplibre/maplibre-react-native@11.5.0`, `-D @types/geojson@7946.0.16`.
- [x] Tests first: `appConfig.test.ts` pins the ids, owner, project id and public key, `googleMapsEnabled: false`, the MapLibre plugin and `predictiveBackGestureEnabled: false` (on in `76ad6bd`, off again in `d896338`, D16); seen failing with the two new entries removed. The six config tests import `app.config`; the N13 guard test is rewritten as its own step (P9).
- [x] `app.config.ts`; the `expo-constants` mock reads it; `expo config` diff before/after as P9; `expo install --check` and `expo-doctor` (20/20) clean offline; no `minimumReleaseAgeExclude`. **Commit** `7932464` `feat(app): add MapLibre, NetInfo and navigation bar; move app.json to app.config.ts`, pushed.

### Task 2: Engines and settings (D10)

- [x] **Failing tests** (`mapProvider.test.ts`, `store.test.ts`): `availableEngines({})` and `({ googleMapsEnabled: 'yes' })` → `['maplibre']`, `({ googleMapsEnabled: true })` → both; `defaultEngine` → `google` only when available; `resolveEngine('google')` without the flag → `maplibre`, with it → `google`; `resolveEngine(undefined)` → default; a stored `mapEngine: 'maplibre'` survives a restart, `'bing'` falls back to `undefined` and the other settings stay. `aqi` test: `RemoteConfigSchema` accepts exactly `MAP_ENGINES`.
- [x] **Implement.** **Commit** `feat(app): map engine choice and setting`.

### Task 3: Features (D3–D6)

- [x] **Stub** `toFeatureCollection` returning an empty collection; `useMapFeatures` returning it.
- [x] **Failing tests** (`mapFeatures.test.ts`): omits null, (0, 0) and off-globe locations; coordinates are `[lon, lat]`; `id` is the station key; colours by the chosen param's sub-index (PM2.5 148 → Poor's colour, PM10 262 on the same station → its own band); an implausible value (PM2.5 1200) is `null` and grey; stale at 121 minutes and future-dated → `opacity: 0.4`, 119 minutes → 1; kind from `kindOf`. Property (`mapFeatures.property.test.ts`): for random stations and every param, one feature per located station, `value` null iff the screened value is absent, else `subIndex`, `band = bandFor(value)`, `color` the band's or `NO_READING_COLOR`, `opacity` 0.4 iff `isStale`. Memo (`useMapFeatures.test.tsx`): the #67 cases of Review Focus 2 and the counts.
- [x] **Run** → FAIL on assertions. **Implement.** **Run** → PASS. **Commit** `feat(app): station map features built once per data update`.

### Task 4: The MapLibre engine (D7, D8, D9, D15, D23)

- [x] Generate `app/assets/map/square-sdf.png` (48 × 48, a 32 px square whose alpha is a signed distance field, so `icon-color` tints it with smooth edges) with a one-off Node script kept in the plan, not the repo.
- [x] Jest: `test/maplibreMock.tsx` and the `jest.setup.js` mocks; a `jestSetup` test that the mock's components render and its ref methods exist.
- [x] **Failing tests** (`mapLibreMap.test.tsx`): light and dark style URLs; the stations source has `cluster`, `clusterRadius: 40` and the features object passed in (same reference); reference, sensor, glyph, cluster and count layers with the filters of D7; a press on a station feature calls `onPressStation(key)`; a press on a cluster eases the camera to the expansion zoom; the dot source has exactly `userLocation`, and none when null; `watchPositionAsync`, `LocationManager.start` never called, no `UserLocation`; the attribution text is shown.
- [x] **Implement.** **Commit** `feat(app): MapLibre engine with clusters and a one-shot location dot`.

### Task 5: Overlay and sheet (D11–D14, D21, D22)

- [x] **Stubs** rendering `null`.
- [x] **Failing tests** (`mapOverlay.test.tsx`, `stationSheet.test.tsx`): four chips, buttons, exactly one `selected`, a tap calls `onParam`; the legend names all six bands with glyphs and "No reading"; the sheet shows the name, network and kind, the AQI with band name and glyph in `BAND_TEXT` on the band colour, "500+" capped, "partial", "No reading" with no number, the age with no-break spaces, the stale line, every usable pollutant value and none implausible; "Save as place" calls `addAndSelect` with the station place and `onSaved`; at 10 places it shows the limit and stays open; "Close" and the back button call `onClose`; the bottom inset is padding.
- [x] **Run** → FAIL. **Implement.** **Run** → PASS. **Commit** `feat(app): map overlay and station sheet`.

### Task 6: The Map tab (D6, D9, D10, D14, D22)

- [x] **Failing tests** (`map.test.tsx`, mocks for the engine's native parts only): the subtitle counts; the chips recolour (the engine receives a new collection for PM10); tapping a station opens the sheet and does not rebuild the features; "Save as place" selects the place and navigates to `/`; the first camera from the fix, the selected place and India; `google` from the remote config renders MapLibre; the no-data and could-not-refresh banners; the map element's label. `tabs.test.tsx` stops expecting the Map placeholder (its own step).
- [x] **Implement.** **Commit** `feat(app): the Map tab`.

### Task 7: #20 items and NetInfo (D17, D18, D20)

- [x] **Failing tests** (`navigationBar.test.tsx`): `navigationBarStyle`; the root layout's `NavigationBar` gets `light` in dark and `dark` after `settings.set('theme', 'light')`. (`tabs.test.tsx`): the tab icons are the same component types across a theme change. (`network.test.tsx`): `watchNetwork` maps `false` → offline, `true`/`null` → online, and unsubscribes; with the client's defaults and `onlineManager` offline, a failing stations refetch ends `error` and `refetch()` settles; going online refetches an errored query and not a fresh successful one.
- [x] **Implement.** **Commits** `fix(app): navigation bar follows a live theme change`, `refactor(app): hoist the tab icons`, `feat(app): detect offline with NetInfo`.

### Task 8: Docs and the gate

- [x] Master plan Task 16 (as built, v11 names, #64 dot, #67), Task 16b (`Marker` dot from `userLocation`, no `showsUserLocation`, `MapEngine` from `@airtruth/aqi`), Task 11 and Task 14 NetInfo notes; spec §7.4; Task 11 D11, Task 14 D8; the file-structure block.
- [x] `pnpm check` green. **Commit** `docs(docs): map plan and spec as built`. Push. No PR, no EAS build (coordinator).

## Appendix: the sensor square

`app/assets/map/square-sdf.png` and `circle-sdf.png` were written with `node marker-sdf.js app/assets/map/square-sdf.png square` and `… circle-sdf.png circle` (32 levels per pixel since F1; the first square used 8):

```js
// Writes a 48x48 RGBA PNG: a 32 px white square whose alpha is a signed distance
// field read as MapLibre reads glyphs (edge at alpha 192, SDF_PX 8: about 32
// levels per pixel), so
// icon-color tints it and its edges stay smooth at any icon-size.
const fs = require('node:fs');
const zlib = require('node:zlib');

const SIZE = 48;
const HALF = 16; // half the square's side
const out = process.argv[2];
// 'square' (sensors) or 'circle' (reference stations), the same 32 px across.
const shape = process.argv[3] ?? 'square';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const rows = [];
for (let y = 0; y < SIZE; y++) {
  const row = Buffer.alloc(1 + SIZE * 4);
  for (let x = 0; x < SIZE; x++) {
    const dx = Math.abs(x + 0.5 - SIZE / 2) - HALF;
    const dy = Math.abs(y + 0.5 - SIZE / 2) - HALF;
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    const inside = Math.min(Math.max(dx, dy), 0);
    const dist = // negative inside
      shape === 'circle'
        ? Math.hypot(x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2) - HALF
        : outside + inside;
    const alpha = Math.max(0, Math.min(255, Math.round(192 - dist * 32)));
    row.set([255, 255, 255, alpha], 1 + x * 4);
  }
  rows.push(row);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr.set([8, 6, 0, 0, 0], 8);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
  chunk('IEND', Buffer.alloc(0)),
]);
fs.writeFileSync(out, png);
console.log(out, png.length, 'bytes');
```
