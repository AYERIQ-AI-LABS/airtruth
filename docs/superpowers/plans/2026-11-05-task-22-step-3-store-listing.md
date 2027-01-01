# Task 22 Step 3: Relicence to AGPL-3.0 and the Play Store Listing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Relicense AirTruth's code from MIT to AGPL-3.0 so the repository can go public before launch, then write everything Google Play needs from step 3: the listing text with its "Privacy and security" paragraph, the content-rating answers, a feature graphic, eight screenshots, and the same privacy promise, shortened, in the About screen and the README. Issue #29.

**Architecture:** Two PRs. **PR A** (`chore/relicense-agpl`) changes the licence everywhere it is stated and the three About strings that name it, plus a Node test that fails if "MIT" comes back anywhere user-facing. **PR B** (`feat/store-listing`, branched from `main` after A merges) adds the About "Your privacy" card and "Source code" link (Jest, TDD), the listing in `docs/store/play-listing.md`, the store graphics under `docs/store/`, and a Node test that checks the listing's character limits and every store image's size and alpha channel. Screenshots come from a Maestro flow on a 1080×1920 emulator running the preview build against live data.

**Tech Stack:** Jest + React Native Testing Library (app), `node:test` (repo scripts, run by root `pnpm test`), Maestro 2.12.0 on the local emulator, sharp (already in the lockfile through Expo; used from a scratch script, not added as a dependency).

**Spec:** master plan `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 22 Step 3 and Step 5; design spec `docs/superpowers/specs/2026-10-22-airtruth-design.md` §2 (code licence), §7.6 (About), §15 (repository), §16 (store listings); Task 21b plan D4 (reversed here); `docs/store/play-listing.md` (data safety, Task 21b); `docs/site/privacy-policy.md`. Readiness ids: none closed here (E2–E5, S6, Q5, Q8 belong to later steps).

## Owner calls (5 November 2026)

| #   | Question | Decision |
| --- | -------- | -------- |
| O1  | Repository public at 1.0? | **Yes, public before 15 November.** Reverses Task 21b D4: About, the site, the README and the listing say "open source" and link the repository. "Repo public" is a hard gate in the Step 5 checklist. |
| O2  | Code licence | **AGPL-3.0**, replacing MIT, decided while AYERIQ AI LABS is the only copyright holder. Copies, including a hosted copy of the worker, must publish their source. |
| O3  | The personal email in ~392 commits | **Accept it.** No history rewrite; future commits use a GitHub no-reply address (owner's git config, not a repo change). |
| O4  | What contributors grant | **A licence grant to AYERIQ AI LABS**, so the project may also release contributions under other terms (keeps dual licensing and an iOS App Store release possible once others contribute). Written into `CONTRIBUTING.md`. |

## Decisions (my calls; the owner can overrule any)

| #   | Question | Decision |
| --- | -------- | -------- |
| D1  | SPDX id | `AGPL-3.0-only`. With O4 the project can relicense anyway, so "or later" adds nothing but trust in future FSF versions. |
| D2  | Copyright line | `Copyright (C) 2026 AYERIQ AI LABS`, as in today's MIT `LICENSE`. |
| D3  | Site licence page | `docs/site/licence.md` gives a plain summary (what AGPL allows and requires, including the network clause), the copyright line, and links to the full text at `https://www.gnu.org/licenses/agpl-3.0.html` and to `LICENSE` in the repository. It does not inline the 34 KB text. The data section stays as it is, with "MIT" changed to "AGPL-3.0". |
| D4  | About wording (PR A) | `about.subtitle` `AirTruth {{version}} · Open source`; `about.subtitleNoVersion` `AirTruth · Open source`; `about.madeBody` `Free. No ads, no tracking. Open source under the AGPL-3.0.`; key `about.mit` renamed `about.codeLicence`, text `AGPL-3.0 licence`, still opening `LICENCE_URL`. Main is never released before the repo is public (O1 gate), so "open source" on `main` before the flip is acceptable. |
| D5  | "Your privacy" card (PR B) | A new About card titled `Your privacy`, placed between "How the number is made" and "Made by AYERIQ AI LABS". Body is the short paragraph in Task 3. Its one chip, `Privacy policy`, opens `PRIVACY_URL`; the "Made by" card drops its `Privacy` chip so the policy has one link. |
| D6  | "Source code" link (PR B) | `REPO_URL = 'https://github.com/AYERIQ-AI-LABS/airtruth'` in `app/src/links.ts`; a `Source code` chip in "Made by", after the licence chip. "Report a problem" stays an email (users need no GitHub account). |
| D7  | Screenshot size | **1080×1920**, not the master plan's 1080×2340. Play rejects a screenshot whose long side is more than twice its short side (2340/1080 = 2.17), and 9:16 at 1080 px is what Play needs for promoted placements. |
| D8  | Screenshot set | Play takes at most 8 phone screenshots, not 12. In this order: `1-now-severe-light`, `2-now-satisfactory-dark`, `3-places-light`, `4-map-dark`, `5-trend-light`, `6-about-dark` (with the privacy card in view), `7-now-severe-dark`, `8-map-light`. Severe and Satisfactory cities are whichever live cities are in those bands on capture day; real readings only. |
| D9  | How screenshots are made | On an emulator AVD `airtruth-shots` (1080×1920, 420 dpi, API 34) on D:, from the preview APK (staging worker, live OAQ), by `.maestro/screenshots.yaml`, with the status bar in demo mode (09:30, full battery, full Wi-Fi, no notifications). Not from the OnePlus: its screen is 1080×2400 and it blocks `pm clear`. |
| D10 | Feature graphic | Play requires one (1024×500, opaque). Master `docs/store/feature-graphic.svg`, export `docs/store/feature-graphic.png`: the icon's `#1e90ff → #00b050` gradient, the white A-and-band-bar mark from `docs/store/icon/icon.svg` on the left, "AirTruth" and "India's air, honestly." (spec §16) in white on the right, nothing within 64 px of the edges. |
| D11 | Listing title | `AirTruth` (spec §16), not a keyword title. |
| D12 | Store copy wording | No third-party trademarks beyond the required data attributions (so the share line says "family and friends", not WhatsApp), no all-caps headings, no emoji. |
| D13 | Content rating | Recorded in `play-listing.md` as the answers the owner gives in the IARC questionnaire: category "Reference, News, or Educational"; no violence, sexual content, language, controlled substances, crude humour or gambling; users cannot interact or exchange content; the app does not share the user's location with other users; no digital purchases; no unrestricted web access. Expected result: Everyone / IARC 3+. |

## Global Constraints

- Non-commercial: no ads, purchases or analytics SDKs (CLAUDE.md hard rule; OAQ data is CC BY-NC-SA 4.0).
- Every user-facing privacy claim must match `docs/site/privacy-policy.md` and the data safety answers in `docs/store/play-listing.md` line for line.
- App code builds for Android and iOS; nothing here is `Platform.OS`-guarded.
- TDD for code: the failing test first, seen failing on an assertion. Wording changes to existing tests are owner decisions (O1, D4–D6), not weakened tests.
- `pnpm check` green before a PR; PR titles and commits are Conventional Commits; every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Plan and spec change in the same PR as the behaviour they describe.

## Review Focus

1. **A privacy claim that overstates.** The listing, About and README say "the only locations sent are your saved places"; with alerts on the install id, push token and place names are sent too, so no sentence may read as "nothing else is sent". A reviewer reads each sentence against `privacy-policy.md` § What leaves your phone and the data safety table (Task 3, Step 5).
2. **Play rejects an asset at upload.** A screenshot over 2:1, with alpha, or a ninth screenshot; a feature graphic not 1024×500 or with alpha. Pinned by `store assets` tests (Task 4, Task 5).
3. **Listing over Play's limits** (title 30, short 80, full 4,000 characters). Pinned by `play listing` tests (Task 3).
4. **"MIT" left somewhere a user or forker reads it.** Pinned by the `licence` test over the app strings, site, README, DATA-LICENSE, CONTRIBUTING and the listing (Task 1, extended in Task 3).
5. **The new card at the largest font size.** About scrolls, but the card's chip must stay reachable and the body unclipped. Device check at the largest font (Task 2, Step 6).

---

## PR A: `chore(release): relicense the code under AGPL-3.0`

Worktree `.claude/worktrees/relicense`, branch `chore/relicense-agpl`, from `origin/main` at `7be1314`.

### Task 1: Relicense to AGPL-3.0

**Files:**
- Create: `scripts/licence.test.mjs`
- Modify: `LICENSE`; `package.json`, `app/package.json`, `worker/package.json`, `packages/aqi/package.json` (`license`); `DATA-LICENSE.md` (lines 3, 39); `README.md` (Licences table and the paragraph below it); `docs/site/licence.md`; `docs/site/terms.md` (§ The app's code); `CONTRIBUTING.md` (new § Licensing of contributions); `app/src/i18n/en.json` (`about.subtitle`, `about.subtitleNoVersion`, `about.madeBody`, `about.mit` → `about.codeLicence`); `app/app/(tabs)/about.tsx` (the key rename); `app/__tests__/about.test.tsx`; spec §2, §7.6, §15; master plan lines 5, 24, 127, Task 22 Step 3 and Step 5 text
- Test: `scripts/licence.test.mjs`, `app/__tests__/about.test.tsx`

**Interfaces:**
- Produces: i18n key `about.codeLicence` (Task 2 places the Source code chip after it); `scripts/licence.test.mjs` exports nothing, but Task 3 adds `docs/store/play-listing.md` to its file list.

- [ ] **Step 1: Write the failing licence test** (`node:test`, `assert/strict`)

```js
test('every workspace package is AGPL-3.0-only', ...)
  // for each of package.json, app/, worker/, packages/aqi/: JSON.parse(...).license === 'AGPL-3.0-only'
test('LICENSE is the GNU AGPL v3', ...)
  // first non-blank line === 'GNU AFFERO GENERAL PUBLIC LICENSE'; contains 'Version 3, 19 November 2007'
test('no user-facing file still says MIT', ...)
  // for README.md, DATA-LICENSE.md, CONTRIBUTING.md, docs/site/licence.md, docs/site/terms.md, app/src/i18n/en.json:
  //   assert.doesNotMatch(text, /\bMIT\b/, file)
test('the site names the AGPL and links the full text', ...)
  // docs/site/licence.md matches /AGPL-3\.0/ and includes 'https://www.gnu.org/licenses/agpl-3.0.html'
```

- [ ] **Step 2: Change the About tests first** (owner wording, O1/D4): `shows the version` expects `AirTruth 1.0.0 · Open source`; `leaves the version out` expects `AirTruth · Open source`; the link table row `['MIT licence', LICENCE_URL]` becomes `['AGPL-3.0 licence', LICENCE_URL]`; add `test('says the code is open source under the AGPL', …)` expecting `Free. No ads, no tracking. Open source under the AGPL-3.0.`

- [ ] **Step 3: Run both and see them fail on assertions**

Run: `node --test scripts/licence.test.mjs` → FAIL (license is `MIT`). Run: `pnpm --filter @airtruth/app exec jest __tests__/about.test.tsx` → FAIL on the three strings.

- [ ] **Step 4: Make the change**

`LICENSE`: the verbatim AGPL-3.0 text from `https://www.gnu.org/licenses/agpl-3.0.txt`, preceded by `AirTruth` / `Copyright (C) 2026 AYERIQ AI LABS` and a blank line. Package `license` fields → `AGPL-3.0-only`. `DATA-LICENSE.md`, `README.md`, `terms.md`: "MIT" → "AGPL-3.0" with the same meaning (the code licence does not cover the data; forks keep the code open and the data non-commercial). `docs/site/licence.md` per D3; its summary also says that anyone who runs a modified copy as a service must offer its source to that service's users. `CONTRIBUTING.md` § Licensing of contributions: by opening a PR you license the contribution under AGPL-3.0-only and grant AYERIQ AI LABS a perpetual, worldwide, royalty-free licence to use it and to release it under other licence terms; you confirm you have the right to do so (O4). i18n and `about.tsx` per D4. Spec §2 "Code licence. AGPL-3.0 …", §7.6 drops the "MIT licensed until" sentences, §15 `LICENSE (AGPL-3.0)`. Master plan: line 5 "open-source" stays; lines 24 and 127 say AGPL-3.0; Step 3 text points to this plan for D7/D8; Step 5's "repository's public status decided" becomes "repository public (owner, 5 November; required)".

- [ ] **Step 5: Run and see them pass**

Run: `node --test scripts/licence.test.mjs` and `pnpm --filter @airtruth/app exec jest __tests__/about.test.tsx` → PASS. `pnpm check:licenses` → PASS (it walks our packages' dependencies, never lists our own packages).

- [ ] **Step 6: `pnpm check`, commit, push, PR**

```bash
git add -A
git commit   # chore(release): relicense the code under AGPL-3.0  + Co-Authored-By trailer
git push -u origin chore/relicense-agpl
gh pr create --title "chore(release): relicense the code under AGPL-3.0" --body-file <scratch>/pr-a.md
```

The PR body lists O1–O4 and D1–D4 and says #29 stays open.

---

## PR B: `feat(release): Play listing, About privacy card and store graphics`

Worktree `.claude/worktrees/store-listing`, branch `feat/store-listing`, from `origin/main` after PR A merges.

### Task 2: About "Your privacy" card and Source code link

**Files:**
- Modify: `app/src/links.ts`, `app/src/i18n/en.json` (`about.privacyTitle`, `about.privacyBody`, `about.privacyPolicy`, `about.source`), `app/app/(tabs)/about.tsx`, `app/__tests__/about.test.tsx`, `app/__tests__/links.test.ts`
- Test: same two test files

**Interfaces:**
- Consumes: `about.codeLicence` (Task 1).
- Produces: `export const REPO_URL = 'https://github.com/AYERIQ-AI-LABS/airtruth'` from `app/src/links.ts` (Task 3's listing and README use the same URL as text).

- [ ] **Step 1: Write the failing tests**

`links.test.ts`: `expect(REPO_URL).toBe('https://github.com/AYERIQ-AI-LABS/airtruth')`.
`about.test.tsx`:
- `cards in order` expects `['About', 'Where the data comes from', 'Sensors vs reference stations', 'How the number is made', 'Your privacy', 'Made by AYERIQ AI LABS', 'Help the network']`.
- `test('the privacy card states the promise', …)`: `getByText` of the exact `privacyBody` below.
- Link table: replace `['Privacy', PRIVACY_URL]` with `['Privacy policy', PRIVACY_URL]`; add `['Source code', REPO_URL]`.
- `test('the policy has one link', …)`: `getAllByRole('link', { name: /privacy/i })` has length 1.

- [ ] **Step 2: Run and see them fail on assertions**

Run: `pnpm --filter @airtruth/app exec jest __tests__/about.test.tsx __tests__/links.test.ts` → FAIL (no "Your privacy" header; `REPO_URL` undefined is an import-time `undefined`, so the links test fails on `toBe`, not on import).

- [ ] **Step 3: Implement**

Strings (exact copy):
- `about.privacyTitle`: `Your privacy`
- `about.privacyBody`: `AirTruth asks for location and notifications, and works without either. Your exact location stays on this phone unless you turn on alerts; then the only locations sent are your saved places, rounded to about 110 m. No account, no analytics, no ads, no trackers. "Delete my alert registration" in Settings removes everything the server holds about you. The code is open, so anyone can check.`
- `about.privacyPolicy`: `Privacy policy`
- `about.source`: `Source code`

`about.tsx`: a `Card` with `testID="about-privacy"` per D5, failure key `'privacy'` added to `CardKey`; Made-by chips become: `codeLicence`, `source` (`REPO_URL`), `terms`, `licences`, `report`. Delete the now-unused `about.privacy` key.

- [ ] **Step 4: Run and see them pass**, then the whole app suite: `pnpm --filter @airtruth/app test` → PASS.

- [ ] **Step 5: Commit** — `feat(app): About privacy card and source code link`

- [ ] **Step 6: Device check (preview or dev build on the OnePlus):** About in both themes at default and largest font: the card reads in full, its chip is reachable, nothing clips. Note the result in the PR.

### Task 3: Listing text, content rating and README privacy paragraph

**Files:**
- Create: `scripts/play-listing.test.mjs`
- Modify: `docs/store/play-listing.md` (new sections above "Target audience and content"), `README.md` (new § Your privacy after the opening paragraph), `scripts/licence.test.mjs` (add `docs/store/play-listing.md` to the no-MIT list)
- Test: `scripts/play-listing.test.mjs`

**Interfaces:**
- Produces: `play-listing.md` sections `## Store listing` → `### Title`, `### Short description`, `### Full description`, each holding exactly one fenced `text` block (the test reads the first fenced block after each heading); `## Store settings`; `## Content rating`.

- [ ] **Step 1: Write the failing test**

```js
// helper: block(md, heading) → contents of the first ```text fence after `### ${heading}`
test('title fits 30 characters and is AirTruth', ...)          // block === 'AirTruth'
test('short description fits 80 characters', ...)              // length <= 80, equals the plan's text
test('full description fits 4,000 characters', ...)            // length <= 4000
test('full description carries the privacy paragraph and links', ...)
  // includes 'Privacy and security', 'https://airtruth.ayeriq.com/privacy-policy',
  //          'https://github.com/AYERIQ-AI-LABS/airtruth', 'CC BY-NC-SA 4.0', 'AGPL-3.0'
test('no emoji or all-caps headings', ...)
  // doesNotMatch /\p{Extended_Pictographic}/u ; no line matching /^[A-Z ]{6,}$/
```

- [ ] **Step 2: Run** `node --test scripts/play-listing.test.mjs` → FAIL (no `### Title`).

- [ ] **Step 3: Write the listing** in `play-listing.md`:

`### Title`: `AirTruth`

`### Short description`: `Live air quality near you, from India's open monitors, with health advice.`

`### Full description` (exact copy; the owner reviews it in the PR):

```text
AirTruth shows the air quality where you are, right now, and what it means for you.

Open the app to see the Indian National AQI from the monitor nearest to you: the band and its colour, the pollutant driving it, how far away the monitor is and how old the reading is. Below it is plain advice, taken from CPCB's health statements and the MoHFW air pollution advisory, for the people it matters to: children, older adults, people with asthma, COPD or a heart condition, and pregnant women.

What you get
• Now: the AQI near you and what to do about it
• Places: home, office or a parent's city, side by side
• Map: every reporting monitor around you, with reference stations and community sensors marked apart
• Trend: the last 24 hours, and the best window of the day to be outdoors
• Morning digest and alerts, if you want them: one push at the time you choose, and an alert when a saved place gets worse than your limit
• Share: a clean image of the reading to send to family and friends

Honest numbers
AirTruth computes the AQI on your phone with CPCB's breakpoints, from the latest 15-minute readings rather than CPCB's 24-hour average, and says so. It always tells you whether you are reading a regulatory reference station or a nearby community sensor, and it tells you when a reading is old instead of hiding it.

Privacy and security
AirTruth asks for two permissions only: your location while you use the app, and notifications. It works without either; you can pick a city instead. Your exact location never leaves your phone unless you turn on alerts, and then the only locations sent are your saved places, each rounded to about 110 m. There are no analytics, no advertising and no trackers. There is no account and no email sign-up. Everything the AirTruth server holds about you is deleted with one tap in Settings. The code is open source, so anyone can check these claims: https://github.com/AYERIQ-AI-LABS/airtruth

Where the data comes from
OAQ, India's Open Air Quality Platform, built by the Rainmatter Foundation and Aurassure, with readings from CPCB (State & Central Pollution Control Board, Government of India), Google AirView+ community sensors, OAQ Bengaluru, Airnet (Center for Study of Science, Technology and Policy) and Aurassure's University Clean Air Network. The data is published under CC BY-NC-SA 4.0.

Free, for good
No ads, no in-app purchases, no subscriptions. Made by AYERIQ AI LABS. Open source under the GNU AGPL-3.0.
Privacy policy: https://airtruth.ayeriq.com/privacy-policy

AirTruth's advice is general guidance, not medical advice. If you have a heart or lung condition, are pregnant, or care for a child or an older person, ask your doctor what is right for you.
```

`## Store settings`: app category Weather; tags (owner picks in Console, suggest Weather, Health & fitness); contact email `airtruth@ayeriq.com`; website `https://airtruth.ayeriq.com`; privacy policy `https://airtruth.ayeriq.com/privacy-policy`; contains ads: No; app access: all functionality available without sign-in; in-app purchases: none; news app: no; government app: no; financial features: none; health: if Console asks for the Health apps declaration, "general health and wellness information (air quality advice)", not a medical device.

`## Content rating`: D13's answers as a table, and "Expected rating: Everyone / IARC 3+ (record the certificate's actual rating here after submission)".

`README.md` § Your privacy: the About `privacyBody` text, then "Full policy: <https://airtruth.ayeriq.com/privacy-policy>."

- [ ] **Step 4: Run** `node --test scripts/play-listing.test.mjs scripts/licence.test.mjs` → PASS.

- [ ] **Step 5: Policy cross-read (Review Focus 1).** Read every sentence of the listing's privacy paragraph, `about.privacyBody` and the README section against `docs/site/privacy-policy.md` and the data safety table. Fix any sentence that claims more than the policy. Record "cross-read against privacy-policy.md at <commit>" in the PR body.

- [ ] **Step 6: Commit** — `docs(docs): Play listing text, store settings and content rating`

### Task 4: Feature graphic

**Files:**
- Create: `docs/store/feature-graphic.svg`, `docs/store/feature-graphic.png`, `scripts/store-assets.test.mjs`
- Modify: `docs/store/icon/README.md` (one row for the feature graphic, or a sibling `docs/store/README.md` listing all store assets)

**Interfaces:**
- Produces: `png(path) → { width, height, colorType }` helper inside `store-assets.test.mjs` (Task 5 adds tests to the same file). Read the IHDR as `appConfig.test.ts` does: width at byte 16, height at 20 (big-endian uint32), colour type at 25 (2 = RGB, 6 = RGBA).

- [ ] **Step 1: Write the failing test** — `test('feature graphic is 1024×500 with no alpha', …)` expecting `{ width: 1024, height: 500, colorType: 2 }`.
- [ ] **Step 2: Run** `node --test scripts/store-assets.test.mjs` → FAIL (file missing → the test reads it inside the test body and asserts `existsSync` first, so it fails on the assertion).
- [ ] **Step 3: Draw the SVG per D10; export at 1024×500 and flatten to RGB** (sharp from the lockfile, in a scratch script under the session scratchpad: `sharp(svg).flatten({ background: '#1e90ff' }).png().toFile(...)`).
- [ ] **Step 4: Run** → PASS. Show the PNG to the owner; adjust until approved.
- [ ] **Step 5: Commit** — `feat(release): Play feature graphic`

### Task 5: Screenshots

**Files:**
- Create: `.maestro/screenshots.yaml`, `docs/store/screenshots/README.md`, `docs/store/screenshots/{1-now-severe-light,2-now-satisfactory-dark,3-places-light,4-map-dark,5-trend-light,6-about-dark,7-now-severe-dark,8-map-light}.png`
- Modify: `scripts/store-assets.test.mjs`, `README.md` (two screenshots, `1-now-severe-light` and `2-now-satisfactory-dark`, side by side under the opening paragraph)

**Interfaces:**
- Consumes: `png()` from Task 4; the preview APK and `.maestro/smoke.yaml`'s onboarding steps (Task 22 step 2).

- [ ] **Step 1: Write the failing tests**

```js
test('eight phone screenshots, named in listing order', ...)
  // readdirSync('docs/store/screenshots').filter(f => f.endsWith('.png')).sort() deepEquals the 8 names (D8)
test('every screenshot is 1080×1920 with no alpha', ...)
  // each png(...) deepEquals { width: 1080, height: 1920, colorType: 2 }
```

- [ ] **Step 2: Run** → FAIL (folder empty).

- [ ] **Step 3: Make the AVD** (once): `avdmanager create avd -n airtruth-shots -k "system-images;android-34;google_apis;x86_64" -d pixel`, then in its `config.ini` set `hw.lcd.width=1080`, `hw.lcd.height=1920`, `hw.lcd.density=420`; AVD home on D: like `airtruth-api34`. Boot it, `settings put global hide_error_dialogs 1`, install the preview APK.

- [ ] **Step 4: Write `.maestro/screenshots.yaml`.** Parameters `SEVERE_CITY`, `CLEAN_CITY`, `THEME` (`Light` | `Dark`). It reuses the smoke flow's onboarding with `SEVERE_CITY`, sets the theme through About → Settings → Theme → `${THEME}`, saves `CLEAN_CITY` as a second place through search, and takes one screenshot each of Now (severe city), Now (clean city), Places, Map, Trend and About (scrolled so "Your privacy" is in view) into a scratch folder outside the repo, named `<screen>-${THEME}`. `docs/store/screenshots/README.md` records the AVD, the demo-mode commands below, the run command and the date and cities of each capture.

```bash
adb shell settings put global sysui_demo_allowed 1
adb shell am broadcast -a com.android.systemui.demo -e command enter
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0930
adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false
adb shell am broadcast -a com.android.systemui.demo -e command network -e wifi show -e level 4 -e mobile hide
adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false
maestro test -e SEVERE_CITY=<city> -e CLEAN_CITY=<city> -e THEME=Light .maestro/screenshots.yaml
maestro test -e SEVERE_CITY=<city> -e CLEAN_CITY=<city> -e THEME=Dark  .maestro/screenshots.yaml
```

- [ ] **Step 5: Pick the cities and capture.** Choose a live city in Severe (or Very Poor if none is Severe that day; then the file is still named `now-severe` and the README records the band) and one in Satisfactory. Run both themes. Copy the eight D8 files into `docs/store/screenshots/`, flattened to RGB with sharp as in Task 4.

- [ ] **Step 6: Run** `node --test scripts/store-assets.test.mjs` → PASS. Show the eight to the owner; recapture any they reject.

- [ ] **Step 7: Commit** — `feat(release): store screenshots and the Maestro capture flow`

### Task 6: Sync, check and PR

**Files:**
- Modify: master plan § Task 22 Step 3 (tick, with an "As built" line naming this plan, D7, D8, D10), spec §7.6 (privacy card, Source code link), spec §16 (screenshot set per D8, feature graphic), `docs/store/play-listing.md` intro (Step 3 done)

- [ ] **Step 1: Sync the plan and spec** as listed.
- [ ] **Step 2: `pnpm check`** → green. Paste the summary line in the PR body.
- [ ] **Step 3: Push and open the PR** with title `feat(release): Play listing, About privacy card and store graphics`; body: what changed, D5–D13, the device check (Task 2 Step 6), the policy cross-read (Task 3 Step 5), screenshot cities and date, and the owner actions below.
- [ ] **Step 4: Comment on #29**: Step 3 done in PR B; the remaining owner actions.

---

## Owner track: going public (outside both PRs)

1. **Secret scan (me, before the flip).** Install gitleaks on D: (`D:\gitleaks`), run `gitleaks git --log-opts="--all" -v` over the full history and `gitleaks dir` over the working tree; report findings. Any finding blocks the flip until it is rotated and, if needed, removed from history.
2. **Skim the issues and docs (owner)** for anything not meant to be public.
3. **Flip (owner):** Settings → General → Danger Zone → Change visibility → Public, after PR A merges.
4. **Then (owner, #51):** the `main` ruleset from `branch-protection.md`, required checks `ci` and `codeql`, secret scanning with push protection, private vulnerability reporting, Actions "require approval for first-time contributors". Follow-ups for me in a later PR: #46 (CodeQL upload, remove the gate), the E6 accepted-risks row (environments with a required reviewer), and the CLAUDE.md "Never push to main" note.
5. **Git identity (owner):** set the GitHub no-reply address as `user.email` for future commits (O3).
