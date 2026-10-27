# Task 21: About screen and privacy policy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The About tab (live provider attribution, how the number is made, who made it, links) and the first privacy policy, published at `https://airtruth.ayeriq.com/privacy-policy` from this repository. Issue #26.

**Architecture:** About is one scrolling `Screen` of five cards, built from `useProviders` (Task 11, which already falls back to `BUNDLED_PROVIDERS`) and `APP_VERSION` (Task 11b). Every external URL the app opens lives in one module, `app/src/links.ts`. The policy is markdown in `docs/site/`. A workflow builds it with GitHub's Jekyll action on every PR and deploys it to Cloudflare Pages from `main`. It works whether the repository is private or public.

**Tech Stack:** Expo SDK 58, Expo Router, `Linking.openURL` from React Native (no new module, so **no new development build**), Jest with `jest-expo` and RNTL 14, `actions/jekyll-build-pages`, `cloudflare/wrangler-action`.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.6 (About), §7.8 ("Reached from About"), §9 (the 15-minute note), §14 (Privacy), §15; master plan § Task 21 (its Interfaces block is the contract, as amended by the decisions below) and § Task 21b (which revises this policy); mockup `docs/mockups/all-screens-both-themes.html` → "About, settings, explainer" → About. Issue #26.

## Probe findings that shaped this plan

Baseline: `main` at `14f3486`. Branch `feat/app-about-privacy`, worktree `.claude/worktrees/task21`.

1. **P1: the bundled fallback already exists.** `BUNDLED_PROVIDERS` and `mergeProviders` in `app/src/api/providers.ts` (Task 11) give one entry per provider in `PROVIDERS` order. `useProviders()` returns them when the query has no data. The live file lists only cpcb, airnet and aurassure (25 October); airview and oaq are provisional strings until OAQ answers (#50). The master plan's `providers-fallback.json` would be a second copy.
2. **P2: GitHub Pages cannot serve this repository.** It is private on the free org plan, and `GET /repos/…/pages` returns 404. Whether it goes public at 1.0 is undecided (owner, 27 October).
3. **P3: ayeriq.com's DNS is on NS1 (`dns1.p01.nsone.net`), and its mail goes to Google Workspace.** A CNAME for `airtruth` can be added there, and the Workspace groups in Task 21b's contacts can be created.
4. **P4: what leaves the phone today, without alerts.** OAQ feed requests go to `oaq.notf.in` and to OAQ's session service on Google Cloud (`us-central1-oaqdms.cloudfunctions.net`). Map tiles come from `tiles.openfreemap.org`, and the worker on Cloudflare serves the remote config and session signatures. Each request carries the phone's IP address, as any web request does, but none of them carries the location.
5. **P5: what leaves with alerts on (Task 8's `RegistrationSchema`, which Task 19 sends).** The install id, the Expo push token, the time zone, the digest time and on/off, the threshold band, and for each place its key, its label, its alerts flag, and either its coordinates rounded to 3 decimals (about 110 m) or its provider and station id. (Corrected by the final review: `RegistrationSchema` also requires `consentAt`, which the worker stores as `registrations.consent_at`; the server also keeps a secret hash, `last_digest_date`, and per place `last_band` and `last_push_at`. The policy lists them.)
6. **P6: `SECURITY.md` still says there is a crash reporter, "opt-in, off by default".** 1.0 ships none (owner, 27 October; #40).
7. **P7: `HOST_URL` is exported from `app/src/now/NowContent.tsx`.** About needs the same URL.

## Decisions

Rows marked **(owner)** were the owner's calls on 27 October. Every other row takes its recommended option.

| #  | Question | Decision |
| -- | -------- | -------- |
| D1 | Where the policy is published **(owner)** | Cloudflare Pages project `airtruth-site` with the custom domain `airtruth.ayeriq.com`. It serves privately hosted files, so it works while the repository is private (P2), and the URL is ours wherever the files move. The master plan's `pages.yml` becomes `.github/workflows/site.yml`. |
| D2 | Links while it is undecided whether the repository goes public **(owner: "not decided yet")** | Every link must work either way. **Privacy** → `https://airtruth.ayeriq.com/privacy-policy`. **MIT licence** → `https://airtruth.ayeriq.com/licence`, a page with the MIT text and the data licence summary. **Report a problem** → `mailto:airtruth@ayeriq.com`, with the subject `AirTruth {version}: problem report`. When the repository goes public, the site pages can link to GitHub with no app update. |
| D3 | The site's source | `docs/site/` (`_config.yml`, `index.md`, `privacy-policy.md`, `licence.md`), not all of `docs/`: building every plan and spec through Liquid would publish internal notes, and one stray `{{` would fail the build. Task 21b's `terms.md` goes into the same folder (master plan updated). |
| D4 | The policy's structure | Write it in Task 21b's section order now (Who we are, What stays on your phone, What leaves your phone and when, Why, Retention, Your rights, Children, Third parties, Crash reports, Grievance and contact, Changes), with the facts in P4 and P5. 21b then checks the fields against Task 19 as built, records consent and adds Terms; it no longer rewrites the policy. The policy names the consent time `consentAt`, which Task 8 already requires (final review I4); 21b checks that Task 19 sends it when alerts are turned on. |
| D5 | The bundled fallback | Reuse `BUNDLED_PROVIDERS` (P1). No `providers-fallback.json`. |
| D6 | About's content beyond the master plan's five cards | Spec §7.6 also asks for the version, the AQI scale, the advice sources and the 15-minute note (§9). The title's subtitle is `AirTruth {version} · open source` (`AirTruth · open source` when `APP_VERSION` is null). "How the number is made" says the AQI is computed in the app from the latest 15-minute readings, not CPCB's 24-hour average. It names the advice sources (CPCB and the MoHFW air pollution advisory, 2024) and links "See the scale" to `/explainer`, which shows the bands. |
| D7 | Reaching Settings | `Screen`'s `action` gear (`settings-outline`), the same as Places (Task 18, D16). |
| D8 | The provider list | One line per entry of `useProviders().providers`: `{name}: {attribution}`. OAQ's sentence comes before it: "OAQ, India's Open Air Quality Platform, built by Rainmatter Foundation and Aurassure." |
| D9 | Link chips | A `LinkChip` (Pressable, `accessibilityRole="link"`, at least 44 pt tall, the label followed by ` ›`) that calls `Linking.openURL`. A rejected open is caught and shows "Could not open the link." under the card. |
| D10 | Deploy without secrets | `site.yml` builds on every PR and push touching `docs/site/**` or the workflow, so CI proves the Jekyll build. The deploy job runs only on a push to `main`, and only when `CLOUDFLARE_API_TOKEN` is set, so the workflow stays green before the owner adds the secrets. |

**Owner actions** (tracked on #26; the PR can merge before them, but the URL resolves only after them):
1. In Cloudflare, create the Pages project `airtruth-site` (production branch `main`), and an API token with *Account → Cloudflare Pages → Edit*.
2. Add the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. In the project's Custom domains, add `airtruth.ayeriq.com`, then add the CNAME `airtruth` → `airtruth-site.pages.dev` in ayeriq.com's DNS.
4. Create the Workspace groups `airtruth@ayeriq.com` and `privacy@ayeriq.com`. They are already on the Task 22 checklist, but Report a problem uses the first one.

## Review Focus

1. **The provider query fails on a fresh install.** About still lists all five networks, using the bundled strings. *Test: About with `useProviders` returning `BUNDLED_PROVIDERS` and an errored query.*
2. **The phone cannot open a link** (no mail app for `mailto:`, no browser). The app shows a message and does not crash. *Test: `openURL` rejects, and the message appears.*
3. **The largest OS font.** The cards wrap and the screen scrolls; no chip is clipped. *Checked on the device at font_scale 1.35, where the OnePlus allows it, or by the owner.*
4. **The live list has an unknown id or misses one.** `mergeProviders` already drops or fills these, and About renders whatever it returns, so no About test is needed beyond 1.
5. **A Liquid or Jekyll error in a policy edit.** It must fail the PR, not the deploy on `main`. *Covered by D10: the build job runs on PRs.*

---

### Task 1: Links module

**Files:**
- Create: `app/src/links.ts`
- Modify: `app/src/now/NowContent.tsx` (import `HOST_URL` from `links.ts`; delete the local export)
- Test: `app/__tests__/links.test.ts`

**Interfaces:**
- Produces: `SITE_URL = 'https://airtruth.ayeriq.com'`, `PRIVACY_URL` (`https://airtruth.ayeriq.com/privacy-policy`), `LICENCE_URL` (`https://airtruth.ayeriq.com/licence`), both built from `SITE_URL`, `DATA_LICENCE_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/'`, `HOST_URL = 'https://oaq.notf.in/own'`, `SUPPORT_EMAIL = 'airtruth@ayeriq.com'`, and `reportProblemUrl(version: string | null): string`.

- [ ] **Step 1: Write the failing test.** `reportProblemUrl('1.0.0')` is `mailto:airtruth@ayeriq.com?subject=AirTruth%201.0.0%3A%20problem%20report`. `reportProblemUrl(null)` is `mailto:airtruth@ayeriq.com?subject=AirTruth%3A%20problem%20report`. Every exported URL starts with `https://` or `mailto:`.
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/links.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement**, with the subject built through `encodeURIComponent`. Move `HOST_URL` and update the imports in `NowContent.tsx` and in any test that imports it from there (grep for `HOST_URL`).
- [ ] **Step 4: Run** the new test and `__tests__/now.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(app): one module for external links`.

### Task 2: About screen

**Files:**
- Modify: `app/app/(tabs)/about.tsx`, `app/app/explainer.tsx` (it uses the extracted `Card`), `app/src/i18n/en.json` (`about.*`)
- Create: `app/src/components/LinkChip.tsx`, `app/src/components/Card.tsx` (the explainer's card: surface, border, radius 14, padding 14, and a title with `accessibilityRole="header"`)
- Test: `app/__tests__/about.test.tsx`, `app/__tests__/explainer.test.tsx` (unchanged; it must keep passing)

**Interfaces:**
- Consumes: `useProviders()` → `{ providers: ProviderInfo[]; query }` (Task 11), `APP_VERSION` (`src/platform/constants.ts`), `Screen`'s `action` (Task 18), and `links.ts` (Task 1).
- Produces: `LinkChip({ label, url, onError(): void })` and `Card({ title, children })`.

- [ ] **Step 1: Write the failing tests.** Mock `../src/api/queries` and `expo-router` as `now.test.tsx` does, and spy on `Linking.openURL`.
  - `lists every live attribution`: with a mocked `useProviders` returning five entries whose attributions are distinct strings (`'Live A'` … `'Live E'`), each `'{name}: Live X'` line is on screen.
  - `falls back to the bundled list`: with `providers: [...BUNDLED_PROVIDERS]` and `query.status: 'error'`, all five `BUNDLED_PROVIDERS` attributions are on screen.
  - `cards in order`: the headers are, in order, "Where the data comes from", "Sensors vs reference stations", "How the number is made", "Made by AYERIQ AI LABS", "Help the network".
  - `says the number is from 15-minute readings`: text matching `/latest 15-minute readings, not CPCB's 24-hour average/` is present.
  - `version`: with `APP_VERSION` mocked as `'1.0.0'`, the text `AirTruth 1.0.0 · open source` is present; with `null`, `AirTruth · open source`. `APP_VERSION` is a constant read at import, so mock `../src/platform/constants` with a getter over a variable the test sets.
  - `links`: pressing "CC BY-NC-SA 4.0", "MIT licence", "Privacy", "Report a problem" and "Host a monitor in your area" calls `openURL` with `DATA_LICENCE_URL`, `LICENCE_URL`, `PRIVACY_URL`, `reportProblemUrl('1.0.0')` and `HOST_URL`. Each chip has `accessibilityRole` `link`.
  - `a failed open`: when `openURL` rejects, "Could not open the link." appears.
  - `navigation`: "See the scale" pushes `/explainer`, and the gear ("Settings") pushes `/settings`.
- [ ] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/about.test.tsx`. Expected: FAIL on the missing text, because the placeholder renders.
- [ ] **Step 3: Implement.** Extract `Card` from `explainer.tsx` first, and run `__tests__/explainer.test.tsx`: it must pass unchanged. Then About: `Screen` with `title={t('tabs.about')}`, the version subtitle (D6) and the gear (D7). Inside it, a `ScrollView` of `Card`s. The copy is the mockup's, plus D6 and D8. Each card title has `accessibilityRole="header"`. A `useState` holds the link error, which any chip's `onError` sets.
- [ ] **Step 4: Run** the About test, `__tests__/tabs.test.tsx` and `__tests__/i18n.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): about screen with live attribution`.

### Task 3: Privacy policy, licence page and the site workflow

**Files:**
- Create: `docs/site/_config.yml` (`title: AirTruth`, `description`, `theme: jekyll-theme-primer`; the default theme of `jekyll-build-pages`), `docs/site/index.md` (what AirTruth is, links to the policy and the licence page, and the support email), `docs/site/privacy-policy.md`, `docs/site/licence.md` (the MIT text copied from `LICENSE`, then a short data-licence section that matches `DATA-LICENSE.md`), `.github/workflows/site.yml`

- [ ] **Step 1: Write `privacy-policy.md`** in D4's order. It must state each of these facts:
  - Location is used on the device and kept in memory only.
  - What stays on the phone: saved places, settings, cached air data, an install id and the signed app config.
  - The requests every user makes (P4), which carry the phone's IP address and never its location.
  - What leaves only once alerts are turned on: exactly P5's fields, including the place labels the user typed, which appear in their own pushes.
  - Why: to deliver the alerts the user asked for.
  - Registrations untouched for 90 days are deleted.
  - Settings → Delete my alert registration deletes it, and the user can email for a copy of what is held.
  - Not directed at children under 18.
  - Third parties, each with a link to its policy: OAQ (with its Google Cloud session service), Cloudflare, OpenFreeMap, and the push chain. The worker hands each push (its text includes the place label) to Expo's push service, which delivers it through Google's Firebase Cloud Messaging on Android, and through Apple's push service on iOS once that ships. Google Maps applies only when that engine ships (Task 16b).
  - No ads, analytics or crash reports in 1.0.
  - Grievance contact `privacy@ayeriq.com`, acknowledged within 72 hours, under the DPDP Act 2023.
  - Changes are dated at the top.

  Plain sentences, no legal filler; the "last updated" date is the merge date. Every page in `docs/site/` starts with front matter (`title:`), so Jekyll renders it with the theme layout.
- [ ] **Step 2: Write `site.yml`.**
  - Triggers: `pull_request` and `push` to `main`, both with `paths: [docs/site/**, .github/workflows/site.yml]`, plus `workflow_dispatch`. `permissions: contents: read`.
  - Job `build`: `actions/checkout`, then `actions/jekyll-build-pages` with `source: docs/site` and `destination: _site`, then `actions/upload-artifact` of `_site`.
  - Job `deploy` (`needs: build`, `if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'`): it downloads the artifact. `if:` cannot read `secrets` directly, so the job sets `env: CF_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}`. A notice step runs when `env.CF_TOKEN == ''`, and the deploy step runs when `env.CF_TOKEN != ''`. Then `cloudflare/wrangler-action` with `command: pages deploy _site --project-name airtruth-site --branch main` and the worker's wrangler version.
  - Pin third-party actions by commit SHA with a version comment, as `ci.yml` pins `pnpm/action-setup`. First-party `actions/*` keep tags, as in `ci.yml`.
- [ ] **Step 3: Verify the build.** Push the branch. Expected: the `site / build` check is green on the PR, and the artifact has `privacy-policy.html` and `licence.html`. The deploy job does not run on a PR.
- [ ] **Step 4: Commit** `docs(docs): privacy policy, licence page and site workflow`.

### Task 4: Docs in sync

**Files:**
- Modify:
  - `README.md` (privacy policy link to `PRIVACY_URL`; the docs table line)
  - `SECURITY.md` (P6: there is no crash reporter in 1.0; the policy URL)
  - `docs/governance/branch-protection.md` (§ Settings → Pages: replace with a Cloudflare Pages note and the owner actions)
  - the spec §14 third bullet (published on Cloudflare Pages at `airtruth.ayeriq.com` from `docs/site/`) and §7.6 (the Report-a-problem email while it is undecided whether the repository goes public)
  - master plan § Task 21 (D1–D6), § Task 21b (paths under `docs/site/`; "revise", not "rewrite"; the Pages workflow is `site.yml`) and § Task 22 Step 5 (the checklist's "GitHub repo public with Pages live" becomes "the privacy URL `https://airtruth.ayeriq.com/privacy-policy` resolving")

- [ ] **Step 1: Make the edits.** Run `pnpm format`.
- [ ] **Step 2: Commit** `docs(docs): sync the plan and spec with Task 21`.

### Task 5: Verification and PR

- [ ] **Step 1: Run** `pnpm check`. Expected: green, with the app's test count up by the new tests.
- [ ] **Step 2: Device check** on the owner's phone through Metro, with the current development build (no native change). About in light and dark: every link opens its target (`mailto:` opens the mail app), the gear opens Settings, "See the scale" opens the explainer, and the screen scrolls at the largest font.
- [ ] **Step 3: Final review.** One fresh reviewer reads the whole branch. Fix each Critical or Important finding test-first, then record the outcomes in this file.
- [ ] **Step 4: Open the PR** `feat(app): about screen, live attribution, privacy policy` (closes #26) with the owner actions listed. After the owner has done them, confirm that `https://airtruth.ayeriq.com/privacy-policy` returns 200 and note it on #26.
