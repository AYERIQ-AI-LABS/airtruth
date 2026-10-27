# Task 18: First run and Settings — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The first-run flow (Welcome, Location, Alerts, Group) that a new install sees before the tabs, and the Settings screen (Advice, Alerts, Appearance, Data & privacy) reached from a gear on Places. Issue #23.

**Architecture:** The root layout's `Stack` holds two `Stack.Protected` groups, one guarded by `onboarded` (tabs, Settings, explainer, share) and one by `!onboarded` (`onboarding/*`). Search stays outside both, because the first run opens it. Each onboarding step writes its choice to the settings store as soon as it is made. A pure `finishOnboarding(input, stores)` saves "Home" and sets `onboarded`, so the rules are tested without screens. Settings is a list of `Row`s. Choices open a `ChoiceSheet`, and the digest time opens a JS `TimePicker`. The alert parts that need the worker (`syncAlerts`, the DELETE) are Task 19's. This task creates `app/src/alerts/permissions.ts`, which works now, and `app/src/alerts/register.ts` with a local-only `unregisterAlerts()`, which Task 19 extends.

**Tech Stack:** Expo SDK 58 (RN 0.88, Expo Router 58.0.25 with `Stack.Protected`), Zustand stores from Task 12, `expo-notifications` ~58.1.6 (already a dependency and config plugin), react-native-svg 15.16.0 (already installed, used for the logo gradient), Jest with `jest-expo`, RNTL 14 and `expo-router/testing-library`. **No new native module**, so no new EAS development build is needed (D8).

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.7 (First run), §7.8 (Settings), §11 (registration only after the user turns alerts on; "Delete my alert registration"), §12 (44 pt targets, largest OS font); master plan § Task 18 (its Interfaces block is the contract), § Task 16b (the Settings map-engine row), § Task 19 (`requestNotificationPermission`, `unregisterAlerts`); PRD §149 (the Settings list); the approved mockup `docs/mockups/all-screens-both-themes.html` ("First run" 1–4, "About, settings, explainer" → Settings). Issue #23.

## Probe findings that shaped this plan

Baseline: `main` at `d743d4e`. Branch `feat/app-onboarding-settings`, worktree `.claude/worktrees/task18`.

1. **P1: the settings store is ready.** `useSettings` already has `group`, `theme`, `digestEnabled`, `digestTime` (checked against `DigestTimeSchema`, `HH:MM`), `thresholdBand` (`THRESHOLD_BANDS`), `crashReports`, `onboarded` (default `false`) and `mapEngine`, with `set(key, value)`. There is no `language` key and no threshold on/off key. Threshold pushes are switched per place (`Place.alerts`, `toggleAlerts`), as Task 8 D7 has it.
2. **P2: every current install has `onboarded: false`**, the owner's phone included, and many of them already have saved places. So the first run must work for an install that has places, up to the maximum of `MAX_PLACES` (10). Picking a city adds or selects a place, and "Home" must never take an eleventh slot.
3. **P3: Expo Router 58 has `Stack.Protected`** (`guard`, optional `redirectTo`). The root layout sets `unstable_settings = { anchor: '(tabs)' }` for Search's deep links (Task 15 D15). Task 1 checks that a guarded-off anchor still redirects to the first run, and the plan has a fallback if it does not (D1).
4. **P4: Search already saves a place and closes.** A pick calls `addAndSelect` and then `router.back()`. "Use my current location" calls `select(null)` and then `back()`. Every place Search saves has `alerts: false`.
5. **P5: `useLocation().request()` resolves to the snapshot after the prompt and a fix.** `coords` can still be null: the fix took longer than `FIX_TIMEOUT_MS`, or services are off.
6. **P6: `expo-notifications` is installed and in `app.config.ts` plugins, so the current dev build has it.** On Android 13 and later, the system permission prompt appears only after the app has created a notification channel (Expo's documentation), so the request creates the `alerts` channel first. `setNotificationChannelAsync` does nothing on iOS, so no `Platform` branch is needed.
7. **P7: no time-picker module is installed.** `@react-native-community/datetimepicker` 9.2.1 is the SDK 58 version. It is native, and its Android dialog API differs from its iOS inline view (D8).
8. **P8: nothing in 1.0 sends crash reports.** No task installs Sentry. O5's counter is in 1.1 (#40).
9. **P9: `Screen` has no header action**, and the Now screen's group chips never change `settings.group` (Task 14 D5), so Settings is the only place where the default changes.

## Decisions

Rows marked **(owner)** were the owner's calls. On 27 October the owner took the recommended option for D5, D8 and D11 and chose native execution. D10 follows its recommendation, which the owner has not objected to. Every other row takes its recommended option.

| #   | Question | Options and recommendation |
| --- | -------- | -------------------------- |
| D1  | The first-run gate | (a) A `<Redirect>` in every tab. (b) Two `Stack.Protected` groups in `app/_layout.tsx`: `guard={onboarded}` around `(tabs)`, `settings`, `explainer` and `share`, and `guard={!onboarded}` around `onboarding`, with `redirectTo="/onboarding/welcome"` on the first. `search` stays outside both. The update-required gate (Task 11b) stays above the stack. **Recommended (b):** one place decides, and a deep link to `/settings` before the first run lands on Welcome. `onboarded` comes from `useSettings`, which hydrates from MMKV synchronously, so nothing flashes. If Task 1's router test shows that the `(tabs)` anchor breaks the redirect (P3), the fallback is `<Redirect href="/onboarding/welcome" />` in `(tabs)/_layout.tsx` when `!onboarded`, recorded here. |
| D2  | Where first-run choices live | (a) A draft state committed on Start. (b) Each step writes the settings store as soon as the choice is made: the group on tap, `digestTime` on change, `digestEnabled` on a granted "Turn on". `finishOnboarding` then saves Home and sets `onboarded`. **Recommended (b):** there is no second copy of the state. A user who quits halfway sees Welcome again, with their earlier choices already selected. |
| D3  | "Pick a city instead" | It pushes `/search` unchanged. When the Location step gets focus back (`useFocusEffect`), it moves on to Alerts if a place is selected (`selectedKey !== null`) or location is granted (Search's "Use my current location"). Otherwise it stays, so closing Search without a pick changes nothing. Search needs no change. |
| D4  | When Home is saved | The spec saves one place "so the digest has something to report". **Recommended:** on finish, save `{ kind: 'point', name: t('onboarding.home'), lat, lon, alerts }` only when location is `granted`, `coords` is not null and **no place is saved yet**. A city picked in Search is already a saved place, so "skip Home when a city was picked" follows from the same rule. An upgrading install that already has places (P2) gets no duplicate "Home" and never hits `PlacesFullError`. Any error from `add` is caught, and the first run still finishes. Home is not selected: Now keeps showing the current location, which is the same place. |
| D5  | What "Turn on" turns on **(owner)** | The Alerts screen says "One notification each morning … and a push if any of them turns Very Poor or worse." **Recommended:** a granted "Turn on" sets `digestEnabled = true` now. On finish, the place the first run saved or selected (Home, or the city picked in Search) gets `alerts = true`, so the threshold push in that sentence is real. Places saved before the first run are not changed. A denied permission leaves the digest off, and the flow still moves on to Group, without a second prompt. |
| D6  | No position at finish | `coords` is null after a grant (P5). **Recommended:** save no Home, and finish. Now shows the current location once a fix arrives. In Settings, when `digestEnabled` is on and no place is saved, the digest row says "Add a place to get it in your digest". Task 19 can use the same rule when it sends the registration. |
| D7  | `requestNotificationPermission` now or in Task 19 | The master plan stubs it here. **Recommended: write the real one now** in `app/src/alerts/permissions.ts`, in about ten lines: create the `alerts` channel, then `getPermissionsAsync`, then `requestPermissionsAsync` if the user can still be asked, and return `granted` (P6). A stub returning `false` would make "Turn on" do nothing until Task 19. Task 19 adds the token and the sync beside it and keeps this signature. |
| D8  | The time picker **(owner)** | (a) `@react-native-community/datetimepicker`: a native dialog, but Android's dialog and iOS's inline view need two code paths (app rules) and a new development build (P7). (b) A JS `TimePicker`: a `Modal` with 24 hour rows and four minute chips (`:00`, `:15`, `:30`, `:45`), each a radio with `accessibilityState.selected`. **Recommended (b):** the worker sends a digest within the 15 minutes after its time (spec §11), so quarter hours are all the precision the digest has. It also needs no native change and no `Platform` branch, and Jest can test it. A stored time off the quarter (none exist yet) is shown as stored and selects no minute chip. The schema is unchanged. |
| D9  | Skipping | Spec §7.7: "skippable after the first". **Recommended:** steps 2–4 have a "Skip" text button at the top right (44 pt target) that calls `finishOnboarding` with what has been chosen so far and asks for no permission. Android back goes to the previous step; on Welcome it leaves the app, which is the Stack default. |
| D10 | Language row **(owner)** | The spec lists System, English and Hindi; the owner put Hindi in version 2 (22 October); the PRD says "English, others disabled". **Recommended:** a row that cannot be pressed, "Language: English", with the note "More languages in a later version", and no settings key until a second language exists. |
| D11 | Crash reports row **(owner)** | Nothing sends crash reports in 1.0 (P8). (a) A switch that only stores `crashReports`, which promises something that does not exist. (b) Leave the row out until a reporter ships; keep `crashReports` in the store for it; note it on #40 and tell Task 21 that the privacy policy must not claim opt-in crash reports. **Recommended (b).** |
| D12 | Clear cached data | `clearCachedData(client, kv)` in `app/src/api/cache.ts`, after a confirmation alert. It removes every query from the TanStack client, deletes the MMKV `queryCache` and `session` keys, then refetches the active queries, so the open screens reload. Places, settings, the install id and the signed remote config stay. The row then says "Cached data cleared". |
| D13 | "Delete my alert registration" before Task 19 | `unregisterAlerts(): Promise<void>` in `app/src/alerts/register.ts` turns `digestEnabled` off and every place's `alerts` off, so the sync Task 19 adds cannot register again straight away. Task 19 adds the DELETE and the token clear in the same function. The row asks first ("Delete your alert registration? Your digest and place alerts turn off."), then says "Alert registration deleted". |
| D14 | Threshold rows | As mocked: "Threshold alerts · When a place crosses into" opens a `ChoiceSheet` of `THRESHOLD_BANDS` (Poor, Very Poor, Severe), using the band names from `bands.*`. "Alerts per place · {on} of {total} on" pushes `/settings/place-alerts`, which has one `Switch` per saved place (`toggleAlerts`) and shows "No saved places yet" when there are none. Turning on a digest or a place switch first calls `requestNotificationPermission`; if it is denied, the switch stays off and a line with "Open settings" (`Linking.openSettings`) appears. Turning a switch off never asks. |
| D15 | Routes | `app/settings/index.tsx` (`/settings`) and `app/settings/place-alerts.tsx`, pushed with the stack header (`headerShown: true`, titled from i18n), as `explainer` is. `app/onboarding/_layout.tsx` is a header-less `Stack` with `welcome`, `location`, `alerts` and `group`. |
| D16 | The gear | `Screen` gains `action?: { icon: IoniconName; label: string; onPress(): void }`, drawn at the right of the title with a 44 pt target. Places passes `settings-outline` → `router.push('/settings')`. About's link to Settings belongs to Task 21 (spec §7.8 "from About"), so it is noted in the master plan's § Task 21. |
| D17 | First-run visuals | Following the mockup: the logo is a rounded square with an svg `LinearGradient` from `#1e90ff` to `#00b050` and a white "A". The emoji become Ionicons (`location-outline`, `notifications-outline`, `people-outline`), hidden from screen readers. Four dots form the step indicator, read as "Step 2 of 4". The primary and ghost buttons are 48 pt tall. The group step uses six full-width radio rows (`accessibilityRole="radio"`), not the Now chips. Every layout is in a ScrollView, so the largest font scrolls rather than clips. |
| D18 | Choice and theme rows | `ChoiceSheet<T>({ title, options: { value: T; label: string }[], value, onSelect, onClose })` is a `Modal` of radio rows that closes on a pick. It is used for the group, theme (System, Light, Dark; `useTheme` follows live), threshold band and map engine. The map-engine row (Task 16b) shows only when `availableEngines().length > 1`. Its value is `resolveEngine(settings.mapEngine)`, with the options Google and OpenStreetMap, and it writes `settings.mapEngine`. AQI scale is a row that cannot be pressed, "Indian (CPCB)", with "US EPA scale coming in 1.1". |
| D19 | Digest time text | "7:30 am" for `'07:30'` in the device's clock, because the digest is sent in the registered `tz`. The am/pm part of `clockText` moves into `hourMinuteText(t, hour, minute)` in `app/src/format.ts`, with `clockText` unchanged, and `digestTimeText(t, hhmm)` uses it. |

## Implementation notes (27 October)

Built natively and test-first in this worktree. Where the build differed from the text above, or added to it:

- **The gate (D1) works as planned, with `redirectTo="/"` on the first-run group.** When `onboarded` flips, the guard swaps the first run for the tabs. Under Jest the flip settles only inside an async `act`. The eight existing router tests set `onboarded: true` in their setup; no assertion changed.
- **`expo-notifications` sits behind `app/src/platform/notifications.ts`** (`ensureChannel`, `getPermission`, `requestPermission`), because the lint rule allows `expo-*` imports only under `src/platform/`. `requestNotificationPermission` takes it as an optional dependency and resolves `false` on a native failure.
- **Shared sheet.** `ChoiceSheet` and `TimePicker` share `Sheet` (title, Cancel, an optional Done) and `RadioRow`. The time picker commits on Done and remounts on every open, so a cancelled draft never comes back.
- **`dangerInk`** is a new token for the red "Delete my alert registration" text: `#ff6b6b` dark, `#b42318` light, both 4.5:1 on the background (`contrast.test.ts`). The mockup's `#e02424` is under 4.5:1 on the dark background.
- **The Location step** reads the location store live when it gets focus back, since a grant made in Search can land while the step is hidden. "Allow location" moves on after any answer. "Not now" also turns off a digest that was turned on earlier, if the user came back with Android back.
- **Shared alert switch.** `useAlertSwitch` (ask before on, never before off) and `NotificationsOff` (the reason and "Open settings") serve the digest switch and the per-place screen.
- **Exported keys.** `QUERY_CACHE_KEY` (`persister.ts`) and `SESSION_KEY` (`session.ts`) are exported for `clearCachedData`.
- **Art.** The logo is an svg gradient tile with a white "A" (`src/onboarding/Logo.tsx`) until Task 22 draws the icon. Ionicons replace the mockup's emoji.

## Final review (27 October)

A fresh reviewer read the whole branch and found no Critical issues. The Important findings, and two Minor ones re-graded to Important by their effect on users, were each fixed test-first in one commit:

| Item | Finding | Outcome |
| ---- | ------- | ------- |
| I1 | An upgrading install with a selection or a grant moved on when Search was closed with nothing picked; with the digest on, a leftover place got alerts | The Location step records the selection and the grant when Search opens, and moves on only when Search changed one of them. A new selection is passed on as `picked=1`. Four regression tests cover this |
| I2 | `/settings/place-alerts` was outside the first-run guard (`app/settings` has no layout) | Both `settings/index` and `settings/place-alerts` are listed in the guarded group, and the deep-link test covers it |
| I3 | "Use my current location" in Search with a late first fix left the user on the step | `locationAllowed` in `store/location.ts` is now shared by Search and the step |
| M1 → Important | A double tap on Allow location or Turn on pushed two steps; Skip during the prompt was followed by a push | A busy ref per async handler, and no push once `onboarded` is set |
| M3 → Important | A switch's note was only an accessibility hint | The note is part of the switch's name, as a Row's is |

Deferred minors: M2 (the AQI scale row is not greyed as in the mockup) and M4 (the "Notifications are off" line stays after the user allows notifications in the phone settings, until the next switch tap).

## Device check 1 (27 October)

Run on the owner's OnePlus (Android 13) with the current development build, reloaded through Metro; no new build was needed. The owner's app data was backed up first and restored afterwards.

**What passed:**
- The whole first run with the owner's real data (places saved, location granted, `onboarded` false). No duplicate Home was saved.
- Closing Search with nothing picked stays on Location, which confirms the I1 fix.
- Android back from Group returns to Alerts.
- "Turn on" shows Android 13's notification prompt (the channel-first order works), and Allow turns the digest on.
- The first run in dark mode, and Skip on step 2.
- Settings from the Places gear:
  - the live theme switch;
  - the per-place switches;
  - Clear cached data, after which Now fetched again;
  - Delete my alert registration, which turned the digest off.

The owner asked for all four findings to be fixed:

| Item | Finding | Outcome |
| ---- | ------- | ------- |
| 1 | The hour list opened at 12 am, so an evening time was off-screen | Hours are a grid of six rows of four, so the whole day shows at once (`hours-row-*`) |
| 2 | "Cached data cleared" and "Alert registration deleted" appeared below the last row, out of view | The result is the note of the row that was tapped, and is announced with `announceForAccessibility` |
| 3 | The system confirmation dialog followed the phone's theme, not the app's | `ConfirmSheet`, an in-app `Sheet` in the app's theme, replaces `Alert.alert`. `Sheet` takes an `action` (label, onPress, destructive) in place of `onDone` |
| 4 | Android drew no red button for the delete | The registration delete's confirm button is `dangerBg` with `dangerText`. Clear cached data deletes nothing of the user's, so its button is not red |

**Largest font (27 October).** The owner set the font scale to 1.35, the largest. Everything fits with no clipping:
- The four first-run steps, with the dots and buttons in view.
- Places with the gear.
- Settings: rows wrap and the screen scrolls.
- The time picker shows the whole grid, with "10 pm" and "12 am" still on one line.
- The confirmation sheet.

## Global Constraints

As the master plan's. The ones that matter here: every user-visible string goes in `en.json`, under new `onboarding` and `settings` blocks; no `Platform.OS` branch; colour never carries meaning alone (band names in the threshold sheet); 44 pt minimum touch targets; readable at the largest OS font; no analytics or tracking SDK; `pnpm check` green; every commit ends with the `Co-Authored-By:` trailer for this session's model.

## Review Focus

1. An upgrading install with places already saved, 10 of them included, finishes the first run without a duplicate "Home" and without an error (P2, D4). Test in Task 2.
2. A deep link to `/settings`, `/explainer` or a tab before the first run lands on Welcome, and after it the tabs never show the first run again (D1). Test in Task 1.
3. A denied notification permission never leaves the digest or a place switch shown as on (D5, D14). Tests in Tasks 4 and 5.
4. Closing Search without a pick keeps the user on Location, and a pick moves them on (D3). Test in Task 4.
5. A theme change in Settings applies at once on the open screen and persists (master plan step 1). Test in Task 5.

## File structure

```text
app/app/_layout.tsx                    Stack.Protected groups (D1)
app/app/onboarding/_layout.tsx         header-less Stack
app/app/onboarding/{welcome,location,alerts,group}.tsx
app/app/settings/index.tsx             the Settings screen
app/app/settings/place-alerts.tsx      a switch per place (D14)
app/app/(tabs)/places.tsx              gear → /settings (D16)
app/src/onboarding/finish.ts           finishOnboarding (D4, D5, D6)
app/src/onboarding/StepLayout.tsx      art, title, body, dots, buttons, Skip (D9, D17)
app/src/alerts/permissions.ts          requestNotificationPermission (D7)
app/src/alerts/register.ts             unregisterAlerts, local part (D13)
app/src/api/cache.ts                   clearCachedData (D12)
app/src/components/{Row,Switch,ChoiceSheet,TimePicker}.tsx
app/src/components/Screen.tsx          + action (D16)
app/src/format.ts                      + hourMinuteText, digestTimeText (D19)
app/src/i18n/en.json                   + onboarding, settings blocks
app/__tests__/{onboarding,onboardingFinish,settings,placeAlerts,settingsComponents,alertsPermissions,cache,firstRunGate}.test.ts(x), format.test.ts (extend)
docs                                   this plan; master plan § Task 18, § Task 19, § Task 21; spec §7.7, §7.8
```

## Interfaces

```ts
// app/src/onboarding/finish.ts
export interface FinishInput {
  location: Pick<LocationSnapshot, 'status' | 'coords'>;
  homeName: string;               // t('onboarding.home')
  /** The place picked in Search during the first run (route param picked=1 → selectedKey), else null. */
  pickedKey: string | null;
}
/** Saves Home per D4, sets alerts on the first-run place per D5, then onboarded = true. Never throws. */
export function finishOnboarding(
  input: FinishInput,
  stores?: { places: typeof usePlaces; settings: typeof useSettings },
): void;

// app/src/alerts/permissions.ts
export const ALERTS_CHANNEL = 'alerts';
export function requestNotificationPermission(): Promise<boolean>;

// app/src/alerts/register.ts (Task 19 extends it)
export function unregisterAlerts(
  stores?: { places: typeof usePlaces; settings: typeof useSettings },
): Promise<void>;

// app/src/api/cache.ts
export function clearCachedData(client: QueryClient, kv: KeyValueStore): Promise<void>;

// app/src/format.ts
export function hourMinuteText(t: TFunction, hour: number, minute: number): string;
export function digestTimeText(t: TFunction, hhmm: string): string;

// app/src/components
export function Row(props: { label: string; note?: string; value?: string; onPress?(): void;
  disabled?: boolean; destructive?: boolean; right?: ReactNode }): JSX.Element;
export function Switch(props: { label: string; value: boolean; onChange(v: boolean): void }): JSX.Element;
export function ChoiceSheet<T extends string>(props: { visible: boolean; title: string;
  options: readonly { value: T; label: string }[]; value: T; onSelect(v: T): void; onClose(): void }): JSX.Element;
export function TimePicker(props: { visible: boolean; title: string; value: string;
  onSelect(hhmm: string): void; onClose(): void }): JSX.Element;
export interface ScreenProps { /* … */ action?: { icon: IoniconName; label: string; onPress(): void } }
```

The first-run place for D5 is Home when Home was added, and otherwise `pickedKey`. The Location step sets the route param `picked=1` only when it moved on from Search with a place selected. Alerts and Group pass the param along, and Group reads `selectedKey` into `pickedKey`. A selection left over from before the first run therefore never has its alerts turned on.

---

### Task 1: The first-run gate and routes

- [x] **Step 1: Failing test** `firstRunGate.test.tsx` (`renderRouter('./app')`, as in `layoutGate.test.tsx`): a fresh store (`onboarded: false`) shows "Know the air before you step out."; a deep link to `/settings` and to `/explainer` shows Welcome too; `onboarded: true` shows the five tabs and no Welcome; `/search` opens in both states; setting `onboarded` to true while Welcome is open shows the tabs.
- [x] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/firstRunGate.test.tsx` → FAIL: Welcome not found.
- [x] **Step 3: Implement** D1 and D15: the `Stack.Protected` groups, `onboarding/_layout.tsx`, and the four step routes and `settings/index.tsx` as titled placeholders. If the anchor blocks the redirect (P3), use the D1 fallback and note it in this plan.
- [x] **Step 4: Run** → PASS, and `layoutGate.test.tsx` still passes. Commit `feat(app): first-run gate in the root stack`.

### Task 2: `finishOnboarding`, notification permission, local unregister

- [x] **Step 1: Failing tests.** `onboardingFinish.test.ts` with `createPlacesStore` and `createSettingsStore` over an in-memory store:
  - granted with coords and no places → one `point` "Home" at those coords, `onboarded` true, `selectedKey` unchanged;
  - granted with null coords → no place, `onboarded` true;
  - denied → no place;
  - places already saved (1, and `MAX_PLACES`) → no Home, no throw;
  - `digestEnabled` true → Home has `alerts: true`; `digestEnabled` true and `pickedKey` set → that place's `alerts` turns true and other places stay as they were;
  - `digestEnabled` false → no `alerts` change.

  `alertsPermissions.test.ts`, with `expo-notifications` mocked:
  - the channel `alerts` is created before the request;
  - already granted → `true` with no request;
  - asked and granted → `true`;
  - denied with `canAskAgain: false` → `false` with no request.

  In `onboardingFinish.test.ts`, `unregisterAlerts` turns off `digestEnabled` and every place's `alerts`.
- [x] **Step 2: Run** → FAIL on assertions.
- [x] **Step 3: Implement** `finish.ts`, `permissions.ts` and `register.ts` (D4–D7, D13).
- [x] **Step 4: Run** → PASS. Commit `feat(app): finish the first run and ask for notifications`.

### Task 3: Shared settings components and time text

- [x] **Step 1: Failing tests.**
  - `format.test.ts`: `digestTimeText` gives "7:30 am" for `'07:30'`, "12:00 pm" for `'12:00'`, "12:15 am" for `'00:15'` and "11:45 pm" for `'23:45'`, and `clockText` is unchanged.
  - `settingsComponents.test.tsx`:
    - `Row` is a button only when `onPress` is set, says `disabled` in its accessibility state, and reads the label, value and note;
    - `Switch` calls `onChange(!value)` and has `accessibilityRole="switch"` with `checked`;
    - `ChoiceSheet` marks the current option selected and calls `onSelect` and then `onClose` on a pick;
    - `TimePicker` with `'07:30'` selects hour 7 and `:30`, picking hour 8 then `:15` gives `'08:15'`, and `'07:40'` selects hour 7 and no minute chip;
    - each of these has a touch target of at least 44.
- [x] **Step 2: Run** → FAIL. **Step 3: Implement** D8, D18 and D19. **Step 4: Run** → PASS. Commit `feat(app): settings rows, switch, choice sheet and time picker`.

### Task 4: The first-run screens

- [x] **Step 1: Failing tests** in `onboarding.test.tsx`, with `renderRouter`, `useLocation` and `requestNotificationPermission` mocked:
  - Welcome shows the headline and the OAQ line, and Continue goes to Location;
  - "Allow location" calls `request()` and goes on to Alerts;
  - "Pick a city instead" opens Search; closing Search with nothing picked stays on Location, and picking a city (`addAndSelect`) goes to Alerts with `picked=1`;
  - Alerts shows "Send it at 7:30 am", and the picker writes `digestTime`;
  - "Turn on" with permission granted sets `digestEnabled`, and with it denied leaves it off; both go on to Group;
  - "Not now" asks for nothing;
  - Group has General selected, a tap writes `settings.group`, and Start sets `onboarded` and shows the tabs;
  - the full flow with location granted saves "Home", and the city path saves no Home;
  - Skip on steps 2–4 finishes;
  - the dots read "Step 2 of 4".
- [x] **Step 2: Run** → FAIL. **Step 3: Implement** the four screens with `StepLayout` (D3, D9, D17), with the mockup's copy in `onboarding.*`. **Step 4: Run** → PASS. Commit `feat(app): first-run flow`.

### Task 5: Settings, place alerts, clear cache, the gear

- [x] **Step 1: Failing tests.**
  - `settings.test.tsx`:
    - section headers Advice, Alerts, Appearance and Data & privacy, in that order;
    - the default group sheet writes `group`;
    - the digest switch on with permission granted sets `digestEnabled`; denied keeps it off and shows "Open settings"; off never asks;
    - the digest time row shows and writes the time;
    - the threshold sheet lists Poor, Very Poor and Severe and writes `thresholdBand`;
    - "Alerts per place" reads "1 of 2 on";
    - the theme sheet writes `theme`, the screen's background changes to the light token, and the value persists in a new store over the same storage;
    - the map-engine row is absent with one engine and present with two (`availableEngines` mocked), and writes `mapEngine`;
    - Language and AQI scale cannot be pressed and show their notes;
    - there is no crash-reports row (D11);
    - "Clear cached data" asks, then calls `clearCachedData`, then says it is done;
    - "Delete my alert registration" asks, then calls `unregisterAlerts`, then confirms;
    - with the digest on and no places, it shows "Add a place to get it in your digest".
  - `placeAlerts.test.tsx`: one switch per place; turning one on asks for permission, and when denied it stays off; turning one off asks nothing; with no places it shows "No saved places yet".
  - `cache.test.ts`: after `clearCachedData`, the client has no data for an inactive query, an active query has refetched, `queryCache` and `session` are gone from the KV, and `settings` and `places` are still there.
  - `places.test.tsx` (extend): the gear button "Settings" pushes `/settings`.
- [x] **Step 2: Run** → FAIL. **Step 3: Implement** D10–D16 and D18. **Step 4: Run** → PASS. Commit `feat(app): settings screen`.

### Task 6: Docs, check and device check

- [x] **Step 1: Docs.**
  - Master plan § Task 18: the interfaces as built, D1, D4, D5 and D8.
  - Master plan § Task 19: `permissions.ts` exists and keeps its signature; `register.ts` already has the local part of `unregisterAlerts`; the "no places" note (D6).
  - Master plan § Task 21: the About → Settings link, and the privacy policy must not claim crash reports (D11).
  - Spec §7.7 (Skip, Home only when no place is saved) and §7.8 (Language and Crash reports as decided, the quarter-hour digest times).
  - A comment on #40 about the crash-reports row.
  - Commit `docs(docs): sync the plan and spec with Task 18`.
- [ ] **Step 2: Run** `pnpm check` → green.
- [ ] **Step 3: Device check (coordinator, current dev build, Metro reload only).** Check both themes; the largest font on the owner's phone (the owner changes it); every first-run path (allow, city, skip); the Android 13+ notification prompt on "Turn on"; the theme switching live; Clear cached data reloading Now; Android back through the steps.
- [ ] **Step 4:** Open the PR titled `feat(app): first-run flow and settings`, closing #23.
