# Task 14: Now screen and AQI explainer — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Now tab rendering every `NowState` from Task 13 as in the approved mockups (reading, city, no reading, no monitor, loading, error, denied by reason, stale, could not refresh), the `/explainer` screen, and the app part of Q5: accessibility labels, band glyphs and text contrast on band colours, all proven with React Native Testing Library. Folded in: the three findings of the Task 13 device check (location turned on from the quick-settings shade, Google's "Location Accuracy" dialog, the OkHttp disk cache answering offline refetches), the `fetchedAt`/`failedProviders` line from #73, and the optional typed i18n keys from the comment on #14.

**Architecture:** Four layers.

- `@airtruth/aqi` gains one pure rule: `seriesPoints(file)`, the AQI point per `last24h.json` row (D2). The trend tile feeds it to `trendArrow`. Nothing in the app runs `computeAqi` per row.
- `app/src/format.ts` turns numbers into display text (age, distance, clock time, concentration) and `app/src/theme/` gains the band text colours and the warning tokens, with a WCAG contrast helper the tests use. No domain rule lives here.
- `app/src/components/` holds presentational components that take plain props: `AqiBlock`, `BandBar`, `AdviceCard`, `GroupChips`, `Tiles`, `Banner`, `Skeleton`, `NoMonitor`, `PlaceRow`.
- `app/app/(tabs)/index.tsx` reads `useNowReading`, `useStaleAlternative`, `useLocation`, the places and settings stores and the stations query, and picks a layout per state. `app/app/explainer.tsx` is a pushed screen.

**Tech Stack:** Expo SDK 58 (RN 0.88, React 19.3), TypeScript 5.9, TanStack Query 5.104, Zustand 5, i18next 26 + react-i18next 17, `@expo/vector-icons` (Ionicons, already a dependency), React Native core `RefreshControl`, `Pressable` and `Linking`. Jest with `jest-expo`, RNTL 14 (async `render`, `act`), fast-check 4.10.2. Vitest and fast-check in `packages/aqi`. **No new dependency and no native module**: the band bar is drawn with `View`s, not `react-native-svg`, so the Task 12 development build runs this task unchanged.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.1 (Now and its states), §7.9 (explainer), §9 (15-minute vs 24-hour), §10 (advice and disclaimer), §12 (CPCB colours, 44 pt targets, largest font); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Global Constraints, § Review Focus 2, § Task 14; `docs/superpowers/plans/2026-10-26-task-13-location.md` (D2, D4–D7, D15, the device check findings); `docs/superpowers/plans/2026-10-26-task-11b-remote-config.md` D16 (`failed` on the proxy path means "absent", not "failed"); `docs/superpowers/plans/2026-10-25-task-11-api-client.md` D11 (offline detection); `docs/tech/2026-10-22-airtruth-production-readiness.md` Q5; mockups `docs/mockups/all-screens-both-themes.html` (Now, explainer); issues #14, #73, #20.

## Probe findings that shaped this plan

Baseline: `main` at `5571d26` (Task 11b, PR #78, and the Dependabot pins, PR #80). Branch `feat/app-now`, worktree `.claude/worktrees/app-now`. Task 17 (Trend) runs in parallel in `.claude/worktrees/app-trend`.

1. **P1: contrast on the band colours.** The master plan says "white text on Good, Satisfactory, Very Poor, Severe; near-black on Moderate and Poor" and also "meets 4.5:1". Both cannot hold: by the WCAG formula white on `#00b050` is 2.9:1 and white on `#7cc24a` 2.2:1, while `#111318` on them is 7.2:1 and 9.4:1. White on `#e02424` is 4.7:1 and on `#8f0b0b` 9.6:1; near-black on `#d9b800` and `#ff9900` is 10:1 or more. The mockups show white on both greens. See D3.
2. **P2: the mockup's amber banner text fails in light.** `#c67600` on the light amber tint is about 3:1. `#8a5200` gives 5.5:1; the dark theme's `#ffb84d` gives about 9:1. See D21.
3. **P3: typed routes.** `app.json` has `experiments.typedRoutes: true`. CI has no generated `.expo/types`, so `router.push('/search')` type-checks there, but on a machine that has run Metro the generated `Href` union rejects a route with no file. `/search` (Task 15) and `/share` (Task 20) do not exist yet. See D18.
4. **P4: `last24h.json` rows.** `{ meta: { columns }, data: [[timestamp_ist, ...values]] }`, `columns[0]` is `timestamp_ist` with `+05:30`, the other columns vary by provider (Task 5, F3). The trend tile needs AQI points, which means `computeAqi` per row with the same value screening as `concentrationsOf`. Task 17 needs the same conversion. See D2.
5. **P5: AppState `focus`.** React Native 0.88's `AppState.addEventListener('focus' | 'blur', …)` is documented Android-only; on iOS it registers and never fires (iOS sends `inactive` → `active` around Control Centre, which the store already handles). So listening to it needs no `Platform.OS` branch. See D12.
6. **P6: the existing screen tests.** `tabs.test.tsx` asserts the Now tab's placeholder ("Coming soon." and a "Now" header), and `layoutGate.test.tsx` renders the real root layout with every `fetch` rejected. The new Now screen starts the location store and the stations query, so those tests need the Now hooks mocked or must tolerate the error state. The placeholder assertion changes because the behaviour changes, as its own step (CLAUDE.md: a wrong test is fixed separately).
7. **P7: lint.** `react-native/no-inline-styles` and `react-native/no-color-literals` are warnings and `pnpm lint` runs `--max-warnings 0`, so every colour comes from a token and every style from `StyleSheet.create` or a token-derived array.
8. **P8: NetInfo.** Task 11 D11 put wiring `onlineManager` to `@react-native-community/netinfo` "with the development build, at Task 14". NetInfo is a native module, so it needs a new EAS build, which this task must not add. See D8.
9. **P9: `Intl` on Hermes.** `Intl.DateTimeFormat` is used for "7:14 am". i18next's plural suffixes need `Intl.PluralRules`, which this task does not rely on (D15).

## Decisions

The coordinator delegated the calls to the implementer on 26 October 2026 ("make the call yourself using the recommended option, record it as a decision, and keep going"). Rows marked **Owner** are ones the owner should look at in review.

| #   | Question | Options and recommendation |
| --- | -------- | -------------------------- |
| D1  | Where the display rules live | (a) In each component. (b) `app/src/format.ts` for text (age, distance, clock time, concentration, the provider list) and `app/src/theme/` for colours (`BAND_TEXT`, warning tokens, `contrastRatio`). **Recommended (b)**: one place to test with fast-check, and components stay presentational. None of it is a domain rule: bands, AQI, staleness and validity come only from `@airtruth/aqi` and Task 13's `NowState`. D1 — recommended option taken. |
| D2  | AQI points for the trend tile | (a) Map `last24h.json` rows to `computeAqi` in the screen. (b) A pure `seriesPoints(file): Point[]` in `@airtruth/aqi` (`src/series.ts`): each row's columns that name a pollutant, screened like `concentrationsOf` (null, negative and implausible values dropped), `computeAqi`, and `parseTimestamp` on `timestamp_ist`; a row with an unreadable time or no usable value is dropped. **Recommended (b)** (CLAUDE.md: domain rules in `packages/aqi`). `concentrationsOf`'s screening is shared, not copied. **Coordinator:** Task 17 needs the same conversion; whichever branch merges second should consume this one rather than keep its own. D2 — recommended option taken. |
| D3  | Text on band colours (**Owner**) | (a) The master plan's split (white on both greens), which fails 4.5:1 (P1). (b) The colour with the higher contrast per band: near-black `#111318` on Good, Satisfactory, Moderate and Poor; white on Very Poor and Severe. **Recommended (b)**: Q5 and the plan's own 4.5:1 rule win over the mockup's white on green. `BAND_TEXT` lives in `theme/tokens.ts`; a property test checks every AQI 0–500 and capped values against both rules. The band colours themselves are fixed (Global Constraints) and do not change. D3 — recommended option taken; the owner should confirm the dark text on the greens on the device. |
| D4  | Band names and glyphs | Names and glyphs (`G`, `S`, `M`, `P`, `V`, `X`) are `bands.<band>.name` and `bands.<band>.glyph` in `en.json`, so a translation can change them. The glyph is on the `BandBar` marker, the `PlaceRow` square, the stale-alternative square and the explainer swatch; every coloured element also has the band name in text next to it or in its accessibility label. D4 — recommended option taken. |
| D5  | Group chips | (a) A chip tap changes the saved default. (b) A chip tap changes the advice shown on Now only; the default comes from `settings.group` and is changed in Settings (Task 18). **Recommended (b)**: spec §7.1 "the user's default pre-selected", and a tap to peek at the Children advice should not rewrite the setting. When the setting changes, Now follows it. The six chips are `accessibilityRole="button"` with `accessibilityState={{ selected }}`. D5 — recommended option taken. |
| D6  | Stale layout | The mockup drops the advice card on a stale reading. Options: (a) as the mockup; (b) amber banner, the AQI block with "as of 5:10 am" in place of "tap for scale", the "Nearest live monitor" card when `useStaleAlternative` finds one, then the advice card headed "Advice at 5:10 am", then the tiles. **Recommended (b)**: the number stays visible (spec §7.1), and advice for the number shown is still the honest advice; the heading says how old it is. The banner reads "Last reading 2 h 40 min ago. The monitor may be down." plus "Showing the nearest live monitor below." only when there is one. A future-dated `last_seen` (`ageMinutes: Infinity`) reads "This monitor reports a time in the future, so its reading may be wrong." and never shows a number of minutes. D6 — recommended option taken. |
| D7  | "Use this monitor" | `usePlaces.add({ kind: 'station', name, provider, stationId, lat, lon, alerts: false })` then `select(key)` of the returned place (Task 12 D8 returns the existing place for the same station). At 10 places `add` throws `PlacesFullError`; the card then says "You have 10 saved places. Remove one in Places to use this monitor." Options: (a) this; (b) a transient "view this monitor" that saves nothing, which the places store has no slot for. **Recommended (a).** D7 — recommended option taken. |
| D8  | Could not refresh (device check finding 3, P8) | `offline` is true whenever a refresh failed with cached data shown (Task 13 P5), including all feeds answering 500, and React Native's OkHttp cache can answer a refetch from disk until `max-age` lapses. So the grey banner says "Could not refresh. Showing data loaded at 7:14 am. Pull down to retry.", with the time from `fetchedAt`, and no copy anywhere says "offline", "live" or "just fetched". The content under it is dimmed to opacity 0.6 (the mockup's 0.45 drops body text under 4.5:1). Wiring NetInfo is deferred: it is a native module and needs a new EAS build, so it moves to the next task that ships a native change (Task 16 or 19), with the copy unchanged until then. D8 — recommended option taken; follow-up noted in the PR. |
| D9  | The "updated" line (#73) | A muted line under the header: "Checked at 7:14 am" from `fetchedAt`. "Checked", not "Updated", because the readings' own ages (from `last_seen`) say how fresh the air data is, and the fetch may have been served from the HTTP cache (D8). When `failedProviders` is not empty it adds "No new data from AirView+ and CPCB; their monitors show earlier readings." The names come from `useProviders().providers` (live names over the bundled list). On the proxy path `failed` lists providers absent from the worker's response (Task 11b D16), and "no new data from" is true for both. D9 — recommended option taken. |
| D10 | Denied | (a) Auto-select the first saved place. (b) With no place selected, the `denied` state shows its banner, then a place picker: every saved place as a `PlaceRow` with its reading (`resolvePlaceReading(place, snapshot, null, now)` over the shared snapshot, no location), tap to select, and "Search a city" → `/search`. With a place selected and the location denied or services off, the place's reading shows under a compact grey banner "Location is off. Use my location for the nearest monitor." (the mockup), and "Use my location" calls `request()`, then `select(null)` once it resolves `granted`. **Recommended (b)**: spec §7.1 "the place picker opens instead", and Now never changes the saved selection on its own. The location issue for a selected place comes from one exported helper, `locationIssue(location)`, which `subjectOf` also uses, so the two never disagree. D10 — recommended option taken. |
| D11 | Copy per `reason` (device check finding 2) | `denied` with `canAskAgain`: "Location is off. Use my location for the nearest monitor." → `request()`. `denied` without: "Location permission is off for AirTruth." → "Open settings" (`Linking.openSettings()`, both platforms). `services_off`: "Location is turned off on this phone." → "Turn on location" → `request()`, which can show Google's "Location Accuracy" dialog; the copy names no mechanism and never promises device-only location. `no_fix`: "Could not find your location." → "Try again" → `refresh()`. D11 — recommended option taken. |
| D12 | Location turned on from the quick-settings shade (device check finding 1, P5) | The shade does not background the app, so no `change` → `active` arrives and Now stays `services_off`. Options: (a) poll; (b) the location store also re-checks on AppState `focus` (Android fires it when the shade closes), the same `check()` as `active`, with the same guard for an open prompt. **Recommended (b)**: no timer, no `Platform.OS` branch (iOS registers the listener and never fires it). It lives in the store, not the screen, so Places and Map get it too. D12 — recommended option taken. |
| D13 | Tiles | Spec §7.1: PM2.5, PM10 (or the next available pollutant), trend arrow. Options: (a) always PM2.5 and PM10, "—" when missing; (b) the first two usable pollutants in `POLLUTANTS` order (PM2.5 first whenever present), then the trend tile. **Recommended (b)**. The trend tile renders only for a station reading and reads `useLast24h(provider, id)` → `seriesPoints` → `trendArrow(points, now)`; `null` shows "—". A city state has no tiles (a mean of stations has no per-pollutant values and computing one would re-derive the domain), nor has `no_reading`. D13 — recommended option taken. |
| D14 | Pollutant names and units | `pollutants.<p>.name` ("PM2.5", "NO₂") and `pollutants.<p>.unit` ("µg/m³", CO "mg/m³") in `en.json`. Concentrations show as whole numbers, CO with one decimal. D14 — recommended option taken. |
| D15 | Ages | Short form for the screen ("just now", "14 min ago", "2 h 40 min ago", "3 d ago"), long form for screen readers ("14 minutes ago", "1 hour 5 minutes ago"). Minutes are floored. Singular or plural is chosen in code from separate keys, not i18next's `count`, because i18next's plural suffixes need `Intl.PluralRules`, which is unverified on this Hermes build (P9). `Infinity`, `NaN` and negative input give "time unclear", never a number (Task 13: never render Infinity). A fast-check property covers 0 to 10⁷ minutes. D15 — recommended option taken. |
| D16 | Clock times and distances | `Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' })` in the device time zone ("7:14 am"); tests pass `timeZone: 'Asia/Kolkata'`. Distance under 10 km with one decimal ("1.8 km", at least "0.1 km"), else whole km ("96 km"). D16 — recommended option taken. |
| D17 | Explainer (**Owner**, copy) | `app/app/explainer.tsx`, opened from the AQI block, shows its own header through `<Stack.Screen options={{ headerShown: true, presentation: 'modal', title }}>`, so `_layout.tsx` is not edited. Six rows from `BANDS` (swatch with glyph, name, range "0–50" … "401–500+", and the general group's `effects` from the advice file as the one-line meaning, so it is sourced, not new text); a "What is PM2.5?" card; one line each for PM10, NO₂, SO₂, CO, O₃ and NH₃; the note "AirTruth computes the AQI from the latest 15-minute reading. CPCB's official AQI uses 24-hour averages (8 hours for CO and ozone), so the two can differ." and "Readings above the top of the scale show as 500+." The PM2.5 card and the pollutant lines are new descriptive copy (what each pollutant is, no health claims); the owner should review them. D17 — recommended option taken. |
| D18 | `/search` and `/share` (P3) | (a) Navigate to routes that do not exist until Tasks 15 and 20. (b) Minimal placeholder screens `app/app/search.tsx` and `app/app/share.tsx` ("Coming soon."), which Tasks 15 and 20 replace. **Recommended (b)**: links resolve on the device, and `tsc` passes with generated route types. D18 — recommended option taken. |
| D19 | Typed i18n keys (#14 comment) | `app/src/i18n/i18next.d.ts` declares `CustomTypeOptions` with `resources: { translation: typeof en }`, so `t('tabs.nwo')` fails `tsc`. Dynamic keys use template-literal types over `Band`, `Group` and `Pollutant`, which stay checked. Skip if it fights the existing call sites (it does not: four files). D19 — recommended option taken. |
| D20 | The AQI block | One `Pressable` with `accessibilityRole="button"`, the label "AQI 412, Severe, from CRRI Mathura Road, 14 minutes ago" (", partial reading" when `complete` is false; "500+" for `capped`), and the hint "Opens the AQI scale"; it pushes `/explainer`. Visible: the number ("500+" when capped), the band name, "PM2.5 leads · tap for scale" (or "as of 5:10 am" when stale), "partial" when incomplete, and the `BandBar` with its glyph marker at `min(aqi, 500) / 500`. A city reads "AQI 338, Very Poor, average of 38 monitors in Delhi, 14 minutes ago" and shows "range 276 to 412" ("500+" when `maxCapped`). D20 — recommended option taken. |
| D21 | Warning colours (P2) | Tokens `warnBg`, `warnBorder`, `warnText` per theme: the mockup's tint and border, and text `#ffb84d` (dark) / `#8a5200` (light). A test checks 4.5:1 for `warnText` on `warnBg` composited over `bg`, and for `text`/`muted` on `bg` and `surface`, in both themes. D21 — recommended option taken. |
| D22 | Test layout | `now.test.tsx` mocks `useNowReading`, `useStaleAlternative`, `useLocation`, the three query hooks and `expo-router`'s router, and builds every state from Task 13's real resolver over `test/stations.ts` fixtures, so the states are real ones; the places and settings stores are the real singletons (MMKV is in-memory under Jest). `components.test.tsx`, `format.test.ts`, `format.property.test.ts`, `contrast.test.ts` and `explainer.test.tsx` cover the rest. `tabs.test.tsx` stops asserting the Now placeholder (P6) as its own step. D22 — recommended option taken. |
| D23 | No reading | `no_reading` with a station: "No reading" in place of the number, "{station} is not reporting a value right now." and its age when finite; with `station: null`: "This monitor is no longer in the OAQ feeds." Never 0, never Good, no band colour, no advice, no tiles (Review Focus 2). A city with `average: null` reads "No current reading" with the same neutral block. D23 — recommended option taken. |
| D24 | No monitor | Satellite icon, "No monitor within 25 km" ("of you" for the current location, "of {place}" for a point place), "OAQ has no air quality monitor here yet. The closest covered city is:", the nearest city as a `PlaceRow` (band square with AQI and glyph, "Poor · 96 km away"), tap → save `{ kind: 'city', name, city, lat/lon: centroid }` and select it (Task 13 D5); "Search another city" → `/search`; "Want coverage here? Host a monitor" → `Linking.openURL('https://oaq.notf.in/own')`. The row shows no age: the oldest-member rule (Task 13 D14) runs only for a city place, and is not re-derived here. D24 — recommended option taken. |
| D25 | Error and loading | `error` (`errors.noData`): "Could not load air quality data." with "Try again" (`refetch()`) and pull to refresh. `loading`: the skeleton (`accessibilityRole="progressbar"`, label "Finding monitors near you") and the line "Finding monitors near you…", no spinner. D25 — recommended option taken. |
| D26 | Pull to refresh | A `ScrollView` with `RefreshControl` in every state. `onRefresh` runs `refetch()` and `useLocation().refresh()` together and ends the spinner when both settle; `refresh()` never prompts (Task 13 D9). D26 — recommended option taken. |

## Global Constraints

- Domain rules come only from `@airtruth/aqi` and Task 13's `NowState`. Screens re-derive no AQI, band, validity, staleness or distance.
- Every user-visible string is in `app/src/i18n/en.json`. This task's keys are grouped under `now`, `explainer`, `bands`, `groups`, `pollutants`, `age`, `errors` and `placeholders`, so the rebase with Task 17's `trend` block is a clean merge.
- No new dependency, no native module, no `Platform.OS` branch, no edit to `app/android/` or `app/ios/`. `expo-*` only through `app/src/platform/`; `zustand` only in `app/src/store/`.
- Colour never carries meaning alone: every band colour has its name in text or in the accessibility label, and the glyph where only a square is shown.
- No colour literal or inline style outside `theme/tokens.ts` (P7). No fixed heights on text containers, so the largest system font wraps (#20).
- TDD per CLAUDE.md: stubs first, so each new test fails on an assertion, not an import. fast-check where an input range matters. RNTL 14's `render` and `act` are async: await them.
- Commit types and scopes from `commitlint.config.js`; each commit leaves `pnpm check` green and ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Multi-line messages go through a file and `git commit -F`.
- PR title: `feat(app): Now screen with all states and AQI explainer`. The body says `Closes #14`, names the Q5 app part closed, and the merge points with Task 17 (`en.json`, `seriesPoints`).

## Review Focus

1. `aqi: null` shows "No reading", never 0 or Good (master Review Focus 2). Tests: a `no_reading` state and a city with `average: null` render "No reading" / "No current reading", no number, no band name, no advice.
2. Text on a band colour under 4.5:1. Property test over every AQI 0–500 and capped values: `contrastRatio(BAND_TEXT[band], BAND_COLORS[band]) >= 4.5`.
3. A screen reader hears a bare number. Tests: the AQI block's label for a station reading, a capped reading, a partial reading and a city; every chip is a button with its selected state.
4. An `Infinity` age reaches the screen as text. Tests: a future-dated station place shows no minutes in the header, the banner or the label; the age property test covers non-finite input.
5. Location turned on from the shade is not noticed. Test: with services off, an AppState `focus` re-check turns the state `granted` once services report on.

## File structure

```text
packages/aqi/src/station.ts           screen() takes any pollutant record (shared with seriesPoints)
packages/aqi/src/series.ts            seriesPoints, SeriesFile (new)
packages/aqi/src/index.ts             + exports
packages/aqi/test/series.test.ts  series.property.test.ts (new)
app/src/store/location.ts             + AppState focus re-check (D12)
app/src/hooks/useNowReading.ts        + locationIssue (D10)
app/src/i18n/en.json                  + now, explainer, bands, groups, pollutants, age, errors, placeholders
app/src/i18n/i18next.d.ts             typed keys (D19, new)
app/src/theme/tokens.ts               + BAND_TEXT, warn tokens, dim opacity
app/src/theme/contrast.ts             contrastRatio, composite (new)
app/src/format.ts                     ageText, distanceText, clockText, concentrationText, listText (new)
app/src/components/{AqiBlock,BandBar,AdviceCard,GroupChips,Tiles,Banner,Skeleton,NoMonitor,PlaceRow}.tsx (new)
app/app/(tabs)/index.tsx              the Now screen
app/app/explainer.tsx                 the AQI explainer (new)
app/app/search.tsx  app/app/share.tsx placeholders (D18, new)
app/__tests__/{format,format.property,contrast,components,now,explainer}.test.ts(x) (new)
app/__tests__/{locationStore,useNowReading,tabs,layoutGate}.test.ts(x)  updated
docs                                  this plan, master plan Task 14/17 sync, spec §7.1/§7.9
```

## Interfaces

```ts
// packages/aqi/src/series.ts
/** The shape of `last24h.json` the app validates with Last24hSchema (Task 11). */
export interface SeriesFile {
  meta: { columns: readonly string[] };
  data: readonly (readonly (string | number | null)[])[];
}
/**
 * One AQI point per row: the columns that name a pollutant, screened as concentrationsOf
 * screens a station (null, negative and implausible values dropped), through computeAqi.
 * `columns[0]` is the timestamp (parseTimestamp). A row with an unreadable time or no
 * usable value is dropped. Unsorted and uncut: trendArrow and trendDay normalise and cut.
 */
export function seriesPoints(file: SeriesFile): Point[];

// app/src/hooks/useNowReading.ts
/** Why the current location cannot be used, or null when it can (D10); subjectOf uses it too. */
export function locationIssue(
  location: Pick<LocationSnapshot, 'status' | 'servicesEnabled'>,
): 'denied' | 'services_off' | 'no_fix' | null; // denied → 'denied'; unavailable → services_off | no_fix

// app/src/theme/contrast.ts
/** WCAG 2.x contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number;
/** `top` (#rrggbbaa or #rrggbb) composited over the opaque `bottom`, as #rrggbb. */
export function composite(top: string, bottom: string): string;

// app/src/theme/tokens.ts
export const BAND_TEXT: Readonly<Record<Band, string>>; // D3
export interface Tokens { /* + */ warnBg: string; warnBorder: string; warnText: string; }
export const DIM_OPACITY = 0.6; // D8

// app/src/format.ts (t is i18next's TFunction)
export function ageText(t: TFunction, minutes: number | null, style: 'short' | 'long'): string;
export function distanceText(t: TFunction, km: number): string;
export function clockText(ms: number, opts?: { timeZone?: string }): string;
export function concentrationText(t: TFunction, pollutant: Pollutant, value: number): string;
/** "A", "A and B", "A, B and C". */
export function listText(t: TFunction, items: readonly string[]): string;

// app/src/components (props only; every colour from useTheme or BAND_* tokens)
AqiBlock({ aqi: AqiResult; meta: string; label: string; dimmed?: boolean; onPress(): void })
BandBar({ aqi: number; band: Band })                       // six segments, glyph marker
AdviceCard({ band: Band; group: Group; onGroup(g: Group): void; title: string })
GroupChips({ selected: Group; onSelect(g: Group): void })
Tiles({ station: Station | null; trend: ReactNode | null })
Banner({ tone: 'warn' | 'info'; icon; message: string; action?: { label: string; onPress(): void } })
Skeleton()
NoMonitor({ title: string; nearest: { name: string; aqi: AqiResult; distanceKm: number } | null; onOpenCity(): void; onSearch(): void; onHost(): void })
PlaceRow({ name: string; detail: string; aqi: AqiResult | null; onPress(): void; label: string })
```

---

### Task 1: `seriesPoints` in `@airtruth/aqi` (D2)

**Files:** Modify `packages/aqi/src/station.ts`, `packages/aqi/src/index.ts`; create `packages/aqi/src/series.ts`; test `packages/aqi/test/series.test.ts`, `packages/aqi/test/series.property.test.ts`.

- [ ] **Step 1: Stub** `seriesPoints` returning `[]` and export it with `SeriesFile`.
- [ ] **Step 2: Write the failing tests**

```ts
test('one point per row with the AQI of its pollutant columns', ...); // fixture rows of CRRI Mathura Road
test('a row with an unreadable time is dropped', ...);
test('a row with no usable pollutant value is dropped', ...); // all null, negative, implausible
test('non-pollutant columns (temp, humid, rf) are ignored', ...);
test('an implausible value is ignored like concentrationsOf', ...); // pm25 5000 with pm10 100 → AQI of pm10
// property: for random rows, every point's aqi equals computeAqi of the row's screened values,
// and the count equals the rows with a readable time and at least one usable value.
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/aqi exec vitest run test/series.test.ts test/series.property.test.ts` → FAIL on assertions.
- [ ] **Step 4: Implement.** `screen()` in `station.ts` takes `Partial<Record<Pollutant, number | null | undefined>>` (a `Station` still fits), and `series.ts` builds that record per row from `columns`.
- [ ] **Step 5: Run** `pnpm --filter @airtruth/aqi test` → PASS. **Commit** `feat(aqi): AQI points from last24h rows`.

### Task 2: Re-check location on focus (D12)

**Files:** Modify `app/src/store/location.ts`; test `app/__tests__/locationStore.test.ts`.

- [ ] **Step 1:** The fake AppState keeps one handler per event type and gains `focus()`. This changes test plumbing only; every existing test still passes unchanged.
- [ ] **Step 2: Write the failing tests**: "services turned on from the shade: a focus re-check reads granted" (services off → `unavailable`, `servicesEnabled: false`; services on; `focus()` → `granted` with the fix); "a revoke noticed on focus clears the coords"; "focus while the prompt is open does not override it".
- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/locationStore.test.ts` → the new tests FAIL.
- [ ] **Step 4: Implement**: `listen()` also subscribes to `focus` and calls `check()`; `dispose()` removes both.
- [ ] **Step 5: Run** → PASS. **Commit** `fix(app): re-check location when the app regains focus`.

### Task 3: Typed i18n keys (D19)

- [ ] **Step 1:** Add a test-only `// @ts-expect-error` line in `app/__tests__/i18n.test.ts` calling `t('tabs.nwo')`; `pnpm --filter @airtruth/app typecheck` → FAILS ("unused @ts-expect-error").
- [ ] **Step 2:** Add `app/src/i18n/i18next.d.ts`; typecheck → PASS. **Commit** `feat(app): type-check translation keys`.

### Task 4: Formatting, contrast and tokens (D1, D3, D14–D16, D21)

**Files:** create `app/src/format.ts`, `app/src/theme/contrast.ts`; modify `app/src/theme/tokens.ts`, `app/src/i18n/en.json` (`age`, `bands`, `pollutants`, `groups`); tests `format.test.ts`, `format.property.test.ts`, `contrast.test.ts`.

- [ ] **Step 1: Stubs** returning `''`, `1` and placeholder tokens.
- [ ] **Step 2: Write the failing tests**: `ageText` examples (0.4 → "just now", 14 → "14 min ago", 160 → "2 h 40 min ago", 120 → "2 h ago", 4320 → "3 d ago", long 1 → "1 minute ago", long 65 → "1 hour 5 minutes ago", `Infinity`/`NaN`/`-5`/`null` → "time unclear"); property: for any finite minutes in [0, 10⁷] the text has no "NaN" or "Infinity", and under 60 it names exactly `floor(minutes)`; `distanceText` (0.04 → "0.1 km", 1.84 → "1.8 km", 96.4 → "96 km"); `clockText` at 01:44Z with `Asia/Kolkata` → "7:14 am"; `concentrationText` (pm25 296.4 → "296 µg/m³", co 1.26 → "1.3 mg/m³"); `contrastRatio` reference pairs (black/white 21, `#777777`/white 4.48); property: every AQI 0–520 → `BAND_TEXT[bandFor(min(aqi, 500))]` on its colour ≥ 4.5 and is white only on Very Poor and Severe; `text`, `muted` and `warnText` (over `warnBg` on `bg`) ≥ 4.5 in both themes; every band has a one-letter glyph, all six distinct.
- [ ] **Step 3: Run** → FAIL on assertions. **Step 4: Implement.** **Step 5: Run** → PASS. **Commit** `feat(app): display formatting and band text colours`.

### Task 5: Components (D4, D5, D13, D20, D24)

**Files:** create the nine components; `app/src/i18n/en.json` (`now.*` used by them); test `app/__tests__/components.test.tsx`.

- [ ] **Step 1: Stubs** that render `null`.
- [ ] **Step 2: Write the failing tests**: `BandBar` marker shows the band glyph and its label names the band, for each band; `AqiBlock` renders "500+" for a capped result, "partial" for an incomplete one, the band name in text, `BAND_TEXT` as the text colour on `BAND_COLORS` and the label passed in; `GroupChips` renders six buttons in `GROUPS` order with exactly one `selected`, and a tap calls `onSelect`; `AdviceCard` shows Mask, Outdoors, Indoors and Watch for from `getAdvice(band, group)` and "General guidance, not medical advice. Source: …"; `Tiles` shows the first two usable pollutants (PM2.5 first; NO₂ when only PM2.5 and NO₂; nothing for an implausible value); `PlaceRow` shows the AQI and glyph in the square and is a button with the given label, and a null AQI shows no glyph; `Banner` is an `alert` with its action as a button; `Skeleton` is a `progressbar`.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS. **Commit** `feat(app): Now screen components`.

### Task 6: The Now screen (D6–D11, D20, D22–D26)

**Files:** modify `app/app/(tabs)/index.tsx`, `app/src/hooks/useNowReading.ts` (`locationIssue`), `app/src/i18n/en.json`; create `app/app/search.tsx`, `app/app/share.tsx`; test `app/__tests__/now.test.tsx`; update `tabs.test.tsx`, `layoutGate.test.tsx` if needed (P6).

- [ ] **Step 1:** `locationIssue` stub and its failing `useNowReading.test.tsx` cases (`denied` → 'denied'; `unavailable` with and without services → 'services_off' / 'no_fix'; granted → null). Implement, then make `subjectOf` use it (refactor, the state-machine tests stay green).
- [ ] **Step 2: Write the failing screen tests** (the master plan's six, plus):

```tsx
test('renders AQI 412 Severe with Asthma/COPD advice and the disclaimer', ...); // settings.group asthma_copd
test('the AQI block label reads "AQI 412, Severe, from CRRI Mathura Road, 14 minutes ago"', ...);
test('tapping the AQI block opens /explainer', ...);
test('a chip tap changes the advice but not the saved group', ...);
test('renders "No reading" when aqi is null, never 0 or Good', ...);       // and a station that left the feed
test('a city with no current reading shows "No current reading"', ...);
test('a city reading shows the average label and range', ...);
test('stale state shows amber banner and alternative monitor', ...);
test('"Use this monitor" saves and selects the alternative', ...);         // and at 10 places shows the limit
test('a future-dated station shows the future copy and no minutes', ...);
test('could not refresh: grey banner with the fetchedAt time, dimmed content', ...);
test('failedProviders names the networks with no new data', ...);
test('no_monitor state shows nearest city and search button', ...);         // tap city saves + selects it
test('denied state shows the location banner', ...);                       // request() on tap
test.each(['denied blocked → Open settings', 'services_off → Turn on location', 'no_fix → Try again'])(...);
test('denied lists saved places to pick from', ...);
test('a selected place with location denied keeps a compact banner; granting selects the current location', ...);
test('loading shows the skeleton; error shows Try again', ...);
test('pull to refresh calls refetch and location.refresh', ...);
test('the trend tile shows the arrow from the last24h points', ...);
```

- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/now.test.tsx` → FAIL on assertions.
- [ ] **Step 4: Implement** the screen and the placeholders.
- [ ] **Step 5: Update `tabs.test.tsx`** (P6): the Now placeholder test becomes "the Now tab renders the Now screen" with the hooks mocked to `loading`. Run the whole app suite → PASS. **Commit** `feat(app): Now screen with every state`.

### Task 7: The explainer (D17)

**Files:** create `app/app/explainer.tsx`; `en.json` `explainer.*`; test `app/__tests__/explainer.test.tsx`.

- [ ] **Step 1: Stub**, **Step 2: failing tests**: six band rows in order with names, glyphs and ranges "0–50", "51–100", "101–200", "201–300", "301–400", "401–500+"; each row's meaning is the general advice `effects`; the PM2.5 card; the 15-minute vs 24-hour note; reached from the Now screen's AQI block through the router. **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS. **Commit** `feat(app): AQI explainer`.

### Task 8: Docs and the gate

- [ ] **Step 1:** Master plan Task 14: the interfaces as built (D2 `seriesPoints`, D10 picker, D3 contrast, D8 copy, D12); Task 17's consumes line names `seriesPoints`; Task 11's D11 NetInfo note points at the follow-up. Spec §7.1: offline copy "could not refresh", the place picker; §7.9 the 24-hour note.
- [ ] **Step 2:** `pnpm check` → green. **Commit** `docs(docs): sync plan and spec for the Now screen`.
- [ ] **Step 3 (coordinator):** device check in both themes and at the largest font (#20): every state, the shade finding, the Google dialog copy, offline. Push, PR, review.
