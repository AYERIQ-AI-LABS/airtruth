# Task 20: Share image — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The `/share` screen opened from Now's header. It shows a card with the monitor or city, the reading time, the AQI, the band, a one-line headline and the attribution, plus two buttons: "Share image" captures the card as a PNG and opens the share sheet, and "Copy text" copies a one-line summary. Issue #25.

**Architecture:** A pure `shareContent(t, state, providers)` in `app/src/share/content.ts` turns Now's state into everything the card and the copied text show, or `null` when there is nothing honest to share. `ShareCard` draws it with a fixed palette, so the image looks the same in either theme. The native work sits behind `app/src/platform/share.ts` (view-shot, sharing, clipboard), so the screen test mocks one module.

**Tech Stack:** Expo SDK 58. New native modules: `react-native-view-shot` 6.1.1, `expo-sharing` ~58.0.20 and `expo-clipboard` ~58.0.4, the SDK 58 versions, so **a new EAS development build is needed**. Also Jest with `jest-expo`, RNTL 14 and fast-check.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §6 (the family group forwarder), §7.1 (the Share button "renders the AQI block and advice headline as an image with AirTruth and OAQ attribution baked in"), §10 (advice), §12 (react-native-view-shot); master plan § Task 20 (its Interfaces block is the contract, as amended below); mockup `docs/mockups/all-screens-both-themes.html` → "Share image"; `.claude/rules/app.md` (show the band name next to its colour, 500+ for capped, label partial readings). Issue #25.

## Probe findings that shaped this plan

Baseline: `main` at `14f3486`. Branch `feat/app-share`, worktree `.claude/worktrees/task20`.

1. **P1: Now's Share button already pushes `/share`,** and only when the state is `reading`, or `city` with an average (`headerFor` in `NowContent.tsx`). `app/app/share.tsx` is a placeholder inside the onboarded `Stack.Protected` group.
2. **P2: `useNowReading()` gives the same state Now renders.** For `reading`, that is the station, `aqi`, `ageMinutes` and `stale`. For `city`, it is `city`, `group` and `average`, and `ageMinutes` is the oldest member's.
3. **P3: the general headline per band.** `getAdvice(band, 'general').outdoors`, first sentence: Good and Satisfactory "No special precautions.", Moderate "Do less prolonged or strenuous outdoor physical exertion.", Poor "Avoid outdoor physical exertion.", Very Poor "Avoid outdoor physical activities, especially in the morning and late evening.", Severe "Avoid outdoor physical activities."
4. **P4: the text helpers exist.** `aqiNumber` (500+ when capped), `bandName`, `readAt`, `clockText` (the IST clock) and `listText`. `istClock(t).day` counts IST days since 1970, so a date line needs a weekday and a month name, which no helper gives yet.
5. **P5: band colours and their text.** `BAND_COLORS` (`@airtruth/aqi`) and `BAND_TEXT` (`theme/tokens.ts`; near-black on Good–Poor, white on Very Poor and Severe, owner, 26 October).
6. **P6: the lint rule allows `expo-*` imports only under `app/src/platform/`.** Its message already lists `sharing`.
7. **P7: `airtruth.in` does not resolve** (NXDOMAIN, 27 October).

## Decisions

Rows marked **(owner)** were the owner's calls on 27 October. Every other row takes its recommended option.

| #   | Question | Decision |
| --- | -------- | -------- |
| D1  | The footer's left side **(owner)** | `AirTruth · free on Google Play`. No URL: `airtruth.in` is unregistered (P7), and an image on WhatsApp cannot be recalled. The right side is `Data: OAQ, {networks}`. |
| D2  | The name on the card and in the copied text **(owner)** | The monitor and its city, never the user's own label. For a station reading: `{station.name}, {station.city}`, or the name alone when the city is empty or the name already contains it (case-insensitive). For a city place: `{city} (city average)`. This holds for the current location and for saved places alike. |
| D3  | The time | The reading's time, not the fetch time: `readAt(station)`, or for a city the earliest finite `last_seen` among `group.stations`, which matches the age Now shows (Task 13, D14). The format is `Tue 16 Dec, 7:40 am` in IST, through a new `dateText(t, ms)` beside `clockText`. A stale reading gets no extra line, because the date and time are always on the card. With no readable time, `shareContent` returns `null`. |
| D4  | The headline | The first sentence of `getAdvice(band, 'general').outdoors` (P3): the text up to and including the first `.` that is followed by a space or ends the string. It always uses the general group, since the image is for a group of people. |
| D5  | The copied text | `{name}: AQI {aqi} ({band}) at {when}. {headline} Shared via AirTruth, data by OAQ.` The master plan has `… {headline} via AirTruth …`, which puts a lowercase "via" after the headline's full stop. A partial reading's band reads `Severe, partial reading`. For example: `CRRI Mathura Road, Delhi: AQI 412 (Severe) at Wed 16 Dec, 7:40 am. Avoid outdoor physical activities. Shared via AirTruth, data by OAQ.` |
| D6  | The networks | The station's provider `name` from `useProviders()`. For a city, every distinct provider among the stations in the average, in `providers` order. These are the `group.stations` whose `computeAqi(concentrationsOf(s))` is not null, the same filter `cityAverage` uses, so a silent monitor's network is not credited. They are joined with `format.listSeparator`, so the result reads `Data: OAQ, CPCB, Aurassure`. |
| D7  | The card | A fixed width of 320 dp and rounded corners of 16. The top is `BAND_COLORS[band]` with `BAND_TEXT[band]` and holds the name and time line (13), the AQI (48, weight 800), the band name (18, weight 700), "Partial reading" when the reading is partial, and the headline (13). The footer uses the **light** theme's `surface` and `muted` tokens whatever the app theme, so a shared image looks the same from any phone. Card text has `maxFontSizeMultiplier={1.3}`, so the image keeps its layout at the largest font. The buttons below it scale freely. The card is one accessible element labelled with the copied text. |
| D8  | The capture | `captureRef(ref, { format: 'png', result: 'tmpfile' })` at the phone's own resolution (2x or more on current phones), then `shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle })`. When `isAvailableAsync()` is false, the screen shows the error from D10. *As built (final review, Minors 1–2):* the planned fixed size of twice the layout (`width: 2 * w`) meant final pixels on Android, rescaled to that size, and points on iOS. It also blurred a phone below 2x, and did nothing when tapped before layout, so it was dropped. |
| D9  | The route | *As built:* `presentation: 'modal'` and `headerShown: true` are set on `share` in `app/_layout.tsx`, as Search's are. Only the title (`t('share.title')`) is set in `share.tsx` with `<Stack.Screen options>`. Setting `presentation` from inside the screen, as the explainer does, remounted it after every state change, so "Copied" was lost. |
| D10 | Busy and errors | One busy ref shared by both actions (Task 18's double-tap fix), so a Copy tap while a share is opening is ignored. A failed capture or share shows "Could not share the image. Try Copy text instead." A failed copy shows "Could not copy the text." A dismissed share sheet shows nothing. Each message is shown and announced with `AccessibilityInfo.announceForAccessibility`. There is no live region, because iOS ignores live regions and both together make TalkBack say it twice (final review, Minor 4). |
| D11 | Nothing to share | A deep link, or a reading that is gone by the time the screen opens: "Nothing to share yet. Open a place with a current reading.", with no card and no buttons. |
| D12 | The platform wrapper | `app/src/platform/share.ts`: `captureView(ref: ViewRef): Promise<string>`, with `ViewRef = RefObject<ComponentRef<typeof View> \| null>`, `shareImage(uri: string, dialogTitle: string): Promise<void>` (it throws `ShareUnavailableError` when sharing is unavailable) and `copyText(text: string): Promise<void>`. There is no `Platform` branch: the three modules support iOS. |
| D13 | One rule for when sharing is possible | `canShare(state: NowState): boolean` in `content.ts` is `shareContent`'s first gate. Now's `headerFor` uses it in place of its own `shareable` rules. So Now never shows a Share button that opens D11's message. Today it would, for a `reading` whose age is `Infinity`. |

## Review Focus

1. **A capped or partial reading.** The card and the text say `500+` and `partial reading`, never a bare number that hides it. *Tests in Task 2.*
2. **A city place.** It shares with `Delhi (city average)`, every network in the group and the oldest member's time. *Tests in Task 2.*
3. **Opening `/share` with no reading** (loading, denied, no monitor, or a deep link before data). D11's message, and no capture. *Test in Task 4.*
4. **A double tap on Share image, or a second tap while the sheet is opening.** One capture and one share. *Test in Task 4.*
5. **The largest OS font.** The card keeps its layout (D7), and the screen scrolls to the buttons. *Device check in Task 5.*

---

### Task 1: Date line

**Files:**
- Modify: `app/src/format.ts`, `app/src/i18n/en.json` (`format.weekdays` Sun–Sat, `format.months` Jan–Dec, `format.dateTime`: `{{date}}, {{time}}`)
- Test: `app/__tests__/format.test.ts`, `app/__tests__/format.property.test.ts`

**Interfaces:**
- Produces: `dateText(t: TFunction, ms: number): string` ("Tue 16 Dec", IST) and `dateTimeText(t: TFunction, ms: number): string` ("Tue 16 Dec, 7:40 am").

- [ ] **Step 1: Write the failing tests.**
  - `dateTimeText(t, Date.parse('2026-12-16T02:10:00Z'))` is `Wed 16 Dec, 7:40 am`.
  - Just before and after IST midnight: `Date.parse('2026-10-27T18:29:00Z')` gives `Tue 27 Oct, 11:59 pm`, and `Date.parse('2026-10-27T18:30:00Z')` gives `Wed 28 Oct, 12:00 am`.
  - A fast-check property: for any instant from 2020 to 2035, `dateText` equals the weekday, day and month of `new Date(ms + 330 * 60_000)` read with UTC getters.
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/format`. Expected: FAIL, because `dateText` is not a function.
- [ ] **Step 3: Implement** from `istClock(new Date(ms)).day`: the weekday is `(day + 4) % 7`, since 1 January 1970 was a Thursday, and the day of the month and the month come from `new Date(day * 86_400_000)` read with UTC getters. No `Intl` is used, as in `clockText`.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): IST date line for the share card`.

### Task 2: Share content

**Files:**
- Create: `app/src/share/content.ts`
- Modify: `app/src/i18n/en.json` (`share.*`: `title`, `cityName`, `partial`, `bandPartial`, `text`, `footer`, `data`, `shareImage`, `copyText`, `copied`, `failed`, `nothing`)
- Test: `app/__tests__/shareContent.test.ts`, `app/__tests__/shareContent.property.test.ts`

**Interfaces:**
- Consumes: `NowState` (`hooks/useNowReading.ts`), `ProviderInfo[]` (`useProviders`), `getAdvice`, `aqiNumber`, `bandName`, `readAt`, `parseTimestamp`, `dateTimeText` (Task 1), `listText`'s separator.
- Produces:
  ```ts
  export interface ShareContent {
    name: string; when: string; aqi: string; band: Band; bandName: string;
    partial: boolean; headline: string; networks: string; text: string;
  }
  export function canShare(state: NowState): boolean;
  export function shareContent(t: TFunction, state: NowState, providers: readonly ProviderInfo[]): ShareContent | null;
  export function firstSentence(s: string): string;
  ```

- [ ] **Step 1: Write the failing tests.** Use the fixtures in `test/stations.ts`.
  - `station reading`: a station named "CRRI Mathura Road" in city "Delhi" (provider cpcb), AQI 412 Severe, read at `2026-12-16T02:10:00Z`. The content has `name: 'CRRI Mathura Road, Delhi'`, `when: 'Wed 16 Dec, 7:40 am'`, `aqi: '412'`, `bandName: 'Severe'`, `headline: 'Avoid outdoor physical activities.'` and `networks: 'OAQ, CPCB'`. Its `text` is exactly `CRRI Mathura Road, Delhi: AQI 412 (Severe) at Wed 16 Dec, 7:40 am. Avoid outdoor physical activities. Shared via AirTruth, data by OAQ.`
  - `name already has the city`: "Lajpat Nagar, Delhi - DPCC" in Delhi stays as it is. An empty city gives the name alone.
  - `capped`: `aqi.capped` gives `aqi: '500+'`, and the text contains `AQI 500+`.
  - `partial`: `complete: false` gives `partial: true`, and the text contains `(Severe, partial reading)`.
  - `city`: a city state for Delhi whose group has cpcb and aurassure stations read at two times gives `name: 'Delhi (city average)'`, `networks: 'OAQ, CPCB, Aurassure'`, and the earlier time in `when`.
  - `city networks`: a group with a cpcb station that has a reading and a silent aurassure station (`silent()`) gives `networks: 'OAQ, CPCB'`.
  - `nothing honest to share`: `loading`, `denied`, `error`, `no_reading`, `no_monitor`, a `city` with `average: null`, and a `reading` whose `ageMinutes` is `Infinity` each give `null`, and `canShare` is false for each. For the station and city states above, `canShare` is true.
  - `firstSentence`: `'Avoid outdoor physical exertion. Stay indoors where you can.'` gives `'Avoid outdoor physical exertion.'`; `'No special precautions.'` stays as it is; `'PM2.5 is high. Stay in.'` gives `'PM2.5 is high.'`, because the full stop in `2.5` is not followed by a space.
  - The property test: for any band, any AQI from 0 to 500, `capped` and `complete` (fast-check), the text starts with the name, contains `aqiNumber` and the band name, and ends with `Shared via AirTruth, data by OAQ.`; the headline ends with `.` and contains no `. `.
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/shareContent`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement** with D2–D6.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): share content from the Now reading`.

### Task 3: Native modules and the platform wrapper

**Files:**
- Modify: `app/package.json`, `pnpm-lock.yaml`, `app/jest.setup.js` (a `react-native-view-shot` mock, if Step 3 shows that its import throws)
- Create: `app/src/platform/share.ts`
- Test: `app/__tests__/platformShare.test.ts`

`renderRouter('./app')` loads every route, so once `share.tsx` imports the wrapper, every router test imports the three native modules. This task finds out now whether they load under Jest, not in Task 4.

- [ ] **Step 1: Install** with `EXPO_OFFLINE=1 pnpm --filter @airtruth/app exec expo install react-native-view-shot expo-sharing expo-clipboard`. Expected: 6.1.1, ~58.0.20 and ~58.0.4. Check that `pnpm-workspace.yaml` has no new `minimumReleaseAgeExclude` entry (CLAUDE.md). Then run `EXPO_OFFLINE=1 pnpm --filter @airtruth/app exec expo install --check`. Expected: no mismatches.
- [ ] **Step 2: Write the failing test.** It imports `src/platform/share` unmocked, after `jest.mock('expo-sharing')` and `jest.mock('expo-clipboard')` with jest functions.
  - `shareImage('file:///x.png', 'Share')` rejects with `ShareUnavailableError` when `isAvailableAsync` resolves false.
  - When `isAvailableAsync` resolves true, `shareAsync` is called with `('file:///x.png', { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share' })`.
  - `copyText('hi')` calls `setStringAsync('hi')`.
- [ ] **Step 3: Run** `pnpm --filter @airtruth/app exec jest __tests__/platformShare.test.ts`. Expected: FAIL, because the module is missing. If it then fails on importing `react-native-view-shot`, add a mock to `jest.setup.js` with `captureRef: jest.fn()`, as the setup does for nitro modules.
- [ ] **Step 4: Write the wrapper** with D12's signatures, then run the test again. Expected: PASS.
- [ ] **Step 5: Start the EAS development build** (`eas build --profile development --platform android`) in the background. Task 5 needs it, and Task 4 does not.
- [ ] **Step 6: Run** `pnpm --filter @airtruth/app typecheck` and `pnpm lint`. Expected: PASS.
- [ ] **Step 7: Commit** `build(app): view-shot, sharing and clipboard`.

### Task 4: Share screen and card

**Files:**
- Create: `app/src/share/ShareCard.tsx`
- Modify: `app/app/share.tsx`, `app/src/now/NowContent.tsx` (`headerFor` uses `canShare`, D13)
- Test: `app/__tests__/share.test.tsx`, `app/__tests__/now.test.tsx`

**Interfaces:**
- Consumes: `useNowReading`, `useProviders`, `shareContent` (Task 2), `src/platform/share.ts` (Task 3, mocked in the test), and `useTheme` only for the screen around the card.
- Produces: `ShareCard({ content }: { content: ShareContent })`, a `forwardRef` to its root `View`, with `collapsable={false}` so that Android can capture it.

- [ ] **Step 1: Write the failing tests.** Mock `useNowReading`, `useProviders` and `../src/platform/share`.
  - `card`: with a station reading, the screen shows the name, the time line, `412`, `Severe`, the headline, `AirTruth · free on Google Play` and `Data: OAQ, CPCB`. The card's accessibility label is the copied text.
  - `partial label`: a partial reading shows `Partial reading` on the card.
  - `share`: pressing "Share image" after a layout event (`fireEvent(card, 'layout', { nativeEvent: { layout: { width: 320, height: 240 } } })`) calls `captureView` with `{ width: 640, height: 480 }`, then `shareImage` with the returned uri.
  - `double tap`: two presses while `captureView` is pending lead to one call of each.
  - `failure`: when `shareImage` rejects, "Could not share the image. Try Copy text instead." appears.
  - `copy`: "Copy text" calls `copyText` with `shareContent(...).text`; "Copied" then appears and `announceForAccessibility` is called with it.
  - `nothing to share`: with `{ kind: 'loading' }`, the D11 message shows, and there is no "Share image" button.
  - In `now.test.tsx`: `no share button for a reading with no readable time`. A `reading` state with `ageMinutes: Infinity` shows no "Share this reading" button. The existing share-button tests keep passing.
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/share.test.tsx`. Expected: FAIL on the missing text.
- [ ] **Step 3: Implement** `ShareCard` (D7) and the screen: a `ScrollView` holding the card, the primary "Share image" button and the secondary "Copy text" button (48 pt, styled like the first run's buttons), then the status line, with D9's `Stack.Screen` options. In `headerFor`, replace the `shareable` literals with `canShare(state)`.
- [ ] **Step 4: Run** the share test, `__tests__/layoutGate.test.tsx`, `__tests__/firstRunGate.test.tsx` and `__tests__/now.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): share image and text`.

### Task 5: Docs, verification and PR

- [ ] **Step 1: Sync the docs.**
  - Master plan § Task 20: D1, D2 and D5, the files as built (`content.ts` and `platform/share.ts` in place of `renderCard.tsx`), and `expo-clipboard`.
  - Spec §7.1, the Share bullet: the monitor and city are named, not the user's label.
  - Spec §12: add `expo-sharing` and `expo-clipboard`.
  - `app/README.md`: a new dev build is needed after this change.

  Run `pnpm format`, then commit `docs(docs): sync the plan and spec with Task 20`.
- [ ] **Step 2: Run** `pnpm check`. Expected: green.
- [ ] **Step 3: Device check** on the owner's phone, after installing the new development build with `adb install`:
  - Share from a station reading and from a city place, in light and dark.
  - Share to WhatsApp. The owner confirms that the image arrives sharp, with the footer readable.
  - Copy text, then paste it into WhatsApp.
  - The largest font (font_scale 1.35, or the owner sets it).

  Record the results in this file.
- [ ] **Step 4: Final review.** One fresh reviewer reads the whole branch. Fix each Critical or Important finding test-first, then record the outcomes here.
- [ ] **Step 5: Open the PR** `feat(app): share image and text` (closes #25).

## Implementation notes (27 October)

Built natively and test-first in this worktree. Where the build differed from the text above, or added to it:

- **expo-sharing's config plugin is not added.** `expo install` suggests it, but it only sets up receiving shares from other apps (a share extension and intent filters), and it is off by default. Sending needs no plugin.
- **No `jest.setup.js` mock.** react-native-view-shot imports under Jest without throwing.
- **The dependency commit is `chore(app)`.** commitlint has no `build` type.
- **Handlers return `void`.** RNTL 14 awaits a promise returned by `onPress`, and React Native ignores it anyway.
- **The share file is named `AirTruth-AQI-<digits>.png` on Android** (view-shot's `fileName`). The owner saw view-shot's default "ReactNative-snapshot-image…" in the share sheet. iOS names the file with a random UUID.

## Final review (27 October)

A fresh reviewer read the whole branch and found no Critical issues. These findings were each fixed test-first in one pass:

| Item | Finding | Outcome |
| ---- | ------- | ------- |
| I1 | The PNG had transparent rounded corners, which WhatsApp's JPEG re-encode turns black | The captured view is square and opaque, with the rounded card inside. On the device the PNG has a minimum alpha of 255 |
| M1–M2 → Important | The fixed 640 px capture meant different things on Android and iOS, blurred a phone below 2x, and did nothing before layout | The card is captured at the phone's own density, with no size (D8) |
| M3 → Important | A failed copy said "Try Copy text instead" | It now says "Could not copy the text." |
| M4 → Important | TalkBack announced "Copied" twice, and VoiceOver never heard a failure | Every status is announced once, with no live region (D10) |
| M5 → Important | D9 and D10 had drifted from the code | Both are amended |

Deferred minors:
- Stronger property assertions for the partial and capped text, a city example with a capped or partial reading, and a double-tap test that holds `shareImage` pending.
- The unused `placeholders.share` key.
- view-shot's cache cleaner deletes only its own "ReactNative-snapshot" files, so `AirTruth-AQI-*.png` files (about 55 KB each) stay in the app cache until Android trims it.

## Device check (27 October)

Run on the owner's OnePlus (Android 13) with the new development build (EAS `890743da`; iOS simulator compile check `31618b88` passed), reloaded through Metro.

- The share screen renders a live Severe 442 reading as mocked: the monitor and city, the IST date and time, the band named, the headline and both footer lines.
- "Copied" shows and stays, which confirms the D9 remount fix outside Jest.
- The share sheet opens with the PNG. Pulled from the cache, it is 1008×689 px and fully opaque.
- The owner checked the substitute share and the largest font.
- WhatsApp is not on the device phone, so the WhatsApp share moved to Task 22's release checklist (owner).
