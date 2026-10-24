# Task 9: Scheduler: digests, threshold pushes, Expo push — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The 15-minute cron sends:
- each registration's morning digest, once per local day;
- a threshold push when a place's band crosses up into the user's threshold, with hysteresis and a 6-hour gap.

It delivers through the Expo Push API, and says plainly when there is no fresh reading (R4).

**Architecture:** Each module has its I/O passed in.
- `scheduler.ts` holds pure decisions: local clock, `isDigestDue`, `thresholdDecision`, `resolvePlace`, `digestBody`, `thresholdBody`. It also has `runScheduled`, which reads one page of registrations at a time and writes each page's results in one `db.batch`.
- `push.ts` posts to Expo in chunks of 100 and reports one outcome per message. A message's state is recorded only after Expo accepted it, so a failed push is retried on the next tick.

The cron is exported next to the Hono app.

**Tech Stack:** As in Tasks 6–8: TypeScript 5.9, Hono 4.13, zod 4.6, D1, `@cloudflare/vitest-plugin`, Vitest 5, fast-check 4. Nothing new.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §2 (one morning digest covering all saved places, plus a push on crossing into Very Poor or Severe), §7.1 (honest numbers), §10 (sourced advice), §11 (scheduler, hysteresis); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 9 and its neighbours (§ Task 7 feeds, § Task 8 registrations, § Task 9b lock, receipts, metrics and batches, § Task 19 notification tap); `docs/tech/2026-10-22-airtruth-production-readiness.md` R4; issue #16.

## Probe findings that shaped this plan

Baseline: `main` at `3e2ef77` (Tasks 7 and 8 merged), 255 + 105 tests green. Branch `feat/scheduler`, worktree `.claude/worktrees/scheduler`.

1. **P1: Expo Push API** (docs.expo.dev, sending notifications, read 24 October):
   - The endpoint is `POST https://exp.host/--/api/v2/push/send`, taking a JSON array of at most 100 messages.
   - The response is `{ data: tickets[] }`, in message order. A ticket is `{ status: 'ok', id }` or `{ status: 'error', message, details: { error } }`.
   - Request-level failures are 4xx or 5xx with `{ errors: [{ code, message }] }`.
   - Stop sending to a token whose ticket says `DeviceNotRegistered`.
   - `Authorization: Bearer <token>` is needed only when enhanced push security is on.
   - The payload must be at most 4 KiB. Android `channelId` must name a channel the app created (Task 19 creates `alerts`).
   - Retry network errors, 429 and 5xx; never retry a 400.
2. **P2: advice text.** The general `mask` advice is "Not needed." for Good, Satisfactory and Moderate. For Poor it is "Consider a close-fitting N95 or N99 outdoors.". Very Poor and Severe add "Cloth, paper masks and scarves are not effective.". The master plan's example hint "N95 outside today." is not in the sourced file, and `.claude/rules/aqi.md` forbids invented advice.
3. **P3: D1 call budget.** A Worker invocation may make 50 D1 queries on Workers Free and 1,000 on Paid (developers.cloudflare.com/d1/platform/limits, read for Task 7). A per-registration query loop would exhaust Free at about 25 registrations.

## Decisions (need owner sign-off before Task 1 starts)

| #   | Question | Recommended |
| --- | -------- | ----------- |
| D1  | Fresh readings only | `resolvePlace` returns a `StationAqi` only for a reading that is fresh (`!stale`) with a usable AQI; otherwise it returns `null`. Point places already get this from `nearestStation`'s default `accept` (`isReporting`); station places check it explicitly. A push has no stale banner, so a 3-hour-old "Severe" must not arrive as if current. A stale place reads "(no reading)" and never triggers a threshold push. |
| D2  | R4 without `feedsOk` | `digestBody(places)` drops the `feedsOk` parameter. The body is exactly "No fresh air quality reading is available right now. Open AirTruth to retry." whenever no place has a fresh reading, and the digest still counts as sent. Because of Task 7's carry-forward, "every provider failed this round" does not mean "no fresh data": a 20-minute-old reading carried from the last round is honest to send. When some places lack a reading, they are listed as "(no reading)" (R4's "say which places are missing"). The master plan's `feedsOk = set.failed.length < 5` is replaced in its Task 9 text. |
| D3  | Mask hint | The first sentence of `getAdvice(worstBand, 'general').mask`, only for Poor and worse. Nothing is added for the lower bands, whose advice is "Not needed.". The wording is the sourced sentence, never paraphrased (P2). A push has no room for the disclaimer line; tapping it opens Now, whose advice card carries it (Task 19). |
| D4  | Digest format | Places with a reading come first, sorted by AQI descending (ties keep registration order), then places without one, in registration order. The worst place reads `"<Band> at <name>: <n>."` plus the hint. Each further place with a reading reads `" <name> is <Band> (<n>)."`, and each place without one `" <name> (no reading)."`. `<n>` is `500+` when `capped`, and it gains `, partial` when `complete` is false (`.claude/rules/app.md`: label partial results). So: `"Moderate at Office: 141, partial."`, or `"Riya's school is Very Poor (318, partial)."`. The title is `"Morning air quality"`; the data is `{ type: 'digest', placeKey: <worst place key, or the first place's> }`. A registration with no places gets no digest and is not marked sent. |
| D5  | Threshold push | Title `"Air quality alert"`. Body `"<name> is now <Band> (<n>)."` plus the D3 hint for that band. Data `{ type: 'threshold', placeKey }`, `priority: 'high'`. The digest uses `priority: 'default'`. Both use `channelId: 'alerts'`. The band names are `Good`, `Satisfactory`, `Moderate`, `Poor`, `Very Poor` and `Severe`, a worker constant `BAND_NAMES`: push copy, not a rule. |
| D6  | When state is written | A place evaluated without a push writes `last_band` and `armed` at once. A digest writes `last_digest_date`, and a threshold push its `place_state` (`last_band`, `armed: false`, `last_push_at`), only when Expo's ticket is `ok`. If the push failed, nothing is written, so the next tick retries the crossing. The digest's 15-minute window means a failed digest is not retried; that is accepted, and Task 9b's receipts and metrics surface it. |
| D7  | `sendPush` contract | `sendPush(pushes: OutgoingPush[], env, fetchImpl?): Promise<PushOutcome[]>`, where `OutgoingPush = { installId: string; message: PushMessage }` and `PushOutcome = 'ok' \| 'failed' \| 'unregistered'`, aligned with the input. The `installId` is never sent to Expo. Behaviour:<br>• chunks of 100, posted one after another, each aborted after 10 s;<br>• a request-level failure or a timeout marks the whole chunk `failed` and logs `push_failed { status \| reason }`;<br>• a ticket `DeviceNotRegistered` → `deleteRegistration`, `unregistered`, and a `push_unregistered { id }` log (`idTag`);<br>• any other ticket error → `failed`, with a `push_ticket_error { error }` log;<br>• `Authorization: Bearer ${EXPO_ACCESS_TOKEN}` only when it is set.<br>No log carries a token, title, body or place name. |
| D8  | D1 calls per run | Per page of 500 registrations: one `listRegistrations` and one `getPlaceStates` (`WHERE install_id IN (SELECT value FROM json_each(?))`), then one `db.batch` of all that page's writes. Plus the feed refresh's own calls and one `deleteIdleRegistrations`. So the count grows with pages, not registrations (P3). |
| D9  | Nearest-monitor cost | Within one run, `nearestStation` results are memoised by the place's rounded `lat,lon` (`Map`), since many users share a city. A run costs O(distinct points × stations), not O(places × stations). |
| D10 | Forced refresh | `refreshFeeds(env, fetchImpl, now, { force: true })` skips the 15-minute TTL but still honours `feeds_retry_at` (Task 7, D12). Then `fetchAllStations` reads the set; its own refresh is then a no-op. |
| D11 | Local clock | `localClock(tz, now): { date: 'YYYY-MM-DD'; minutes: number }` uses `Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year, month, day, hour, minute })` `formatToParts`. `isDigestDue` holds when `(minutes − digestMinutes + 1440) % 1440 < 15` and `last_digest_date !== date`. The modulo carries a window across midnight: a 23:50 digest fires at the 00:00 tick, dated the new day. A registration whose stored `tz` throws is skipped and logged (`registration_bad_tz { id }`); Task 8's schema makes that unreachable. A missed cron tick means no digest that day; this is accepted, and Task 9b's health check watches `lastCronAgeSec`. |
| D12 | Threshold rule | `thresholdDecision` exactly as the master plan states it: push when `armed && newBand >= threshold && (prevBand === null \|\| prevBand < threshold) && (lastPushAt === null \|\| now − lastPushAt ≥ 6 h)`. After a push, `armed = false`. Re-arm when `newBand <= threshold − 2`. Otherwise `armed` carries over. It runs only for places with `alerts: true` and a fresh reading. A place without one keeps its state untouched. Bands are `bandIndex` values (0 Good … 5 Severe); the threshold is `StoredRegistration.thresholdIndex`. |
| D13 | Overlapping runs | Task 9 has no cron lock. Two overlapping runs could each send a digest. Task 9b's `withCronLock` closes this; it is recorded in `accepted-risks.md` until then. Cron runs every 15 minutes and finishes in seconds, so overlap needs a very slow run. |
| D14 | Wiring and logs | `index.ts` exports `default { fetch: app.fetch, scheduled }`. `scheduled(controller, env, ctx)` calls `ctx.waitUntil(runScheduled(env, new Date(controller.scheduledTime)))`, with a catch that logs `cron_failed { name }`. `runScheduled` logs `cron_run { registrations, digests, thresholdPushes, feedsFailed }` and ends with `deleteIdleRegistrations(now − 90 days)`. |

## Global Constraints

- AQI, band, staleness, nearest monitor and advice come only from `@airtruth/aqi` (`stationAqi` from Task 7, `nearestStation`, `bandIndex`, `getAdvice`). The scheduler re-derives none of them (CLAUDE.md).
- `fetch`, `now` and D1 are parameters, and no test touches the network. Logs are single-line JSON with an `event` field, carrying an install only as `idTag` (Task 8).
- No push token, `EXPO_ACCESS_TOKEN`, place name, coordinate or message text in any log line.
- TDD per CLAUDE.md: stubs first, so new tests fail on assertions. Use fast-check where an input range matters (the clock, the threshold rule).
- Fixture values:
  - `NOW_IST` and `station103` (Task 7) at 17:30 IST. For digest tests, `at('2026-10-25T07:30:00+05:30')`.
  - Registrations built with `RegistrationSchema.parse(rawRegistration(...))` (Task 8).
  - A fake Expo built like Task 7's `oaqServer`: it routes `exp.host` to a responder and everything else to the OAQ fake.
- Every commit leaves `pnpm check` green and ends with the `Co-Authored-By:` trailer of the model that wrote it. On Windows, pass messages as PowerShell `@'…'@` here-strings.
- The PR title is `feat(worker): digest and threshold scheduler with Expo push`, and the body says `Closes #16`.

## Review Focus

1. A 00:05 digest in `Asia/Kolkata` across midnight. Ticks at 23:55, 00:05 and 00:20 give false, true, false, and the next day's 00:05 tick fires again. A 23:50 digest fires once, at 00:00. Test in Task 1.
2. Expo is down at 07:30 for one tick. The threshold push is retried at the next tick and sent once, never twice. The digest is not marked sent. Test in Task 4.
3. A place whose only monitor went stale at 05:00 must say "(no reading)" in the 07:30 digest and must never trigger a threshold push. When every place lacks a fresh reading, the body is the exact R4 sentence. Tests in Tasks 2 and 4.
4. The band oscillates around a Very Poor threshold: 3, 4, 3, 4, 2, 4. Pushes come only at the first 4 and the last 4, and a re-crossing within 6 hours of a push is suppressed. Test in Task 1.
5. A `DeviceNotRegistered` ticket deletes exactly that registration and no other. The 101st message goes in a second request. Test in Task 3.

## File structure

```
worker/src/oaq.ts            refreshFeeds gains { force }
worker/src/scheduler.ts      BAND_NAMES, localClock, isDigestDue, thresholdDecision,
                             resolvePlace, digestBody, thresholdBody, runScheduled
worker/src/push.ts           PushMessage, OutgoingPush, PushOutcome, sendPush, EXPO_PUSH_URL
worker/src/db.ts             + PlaceState, getPlaceStates, digestSentStatement, placeStateStatement
worker/src/index.ts          default export { fetch, scheduled }
worker/test/scheduler.test.ts  worker/test/push.test.ts  worker/test/fixtures.ts (+ expo fake)
docs/... README              (Task 4 sync)
```

---

### Task 1: The clock, `isDigestDue` and `thresholdDecision`

**Files:**
- Create: `worker/src/scheduler.ts`, `worker/test/scheduler.test.ts`

**Interfaces:**
- Consumes: `StoredRegistration` (Task 8).
- Produces: `localClock(tz: string, now: Date): { date: string; minutes: number }`; `isDigestDue(reg: Pick<StoredRegistration, 'tz' | 'digestTime' | 'digestEnabled' | 'lastDigestDate'>, now: Date): boolean` (also `false` when `digestEnabled` is false); `thresholdDecision(prevBand: number | null, armed: boolean, newBand: number, threshold: number, lastPushAt: Date | null, now: Date): { push: boolean; armed: boolean }`; `PUSH_GAP_MS = 6 * 3600_000`; `DIGEST_WINDOW_MINUTES = 15`.

- [ ] **Step 1: Stub** all three to return `{ date: '', minutes: 0 }`, `false` and `{ push: false, armed }`.

- [ ] **Step 2: Write the failing tests:**
  - `'localClock gives the local date and minutes in Asia/Kolkata and America/New_York'`: `2026-10-24T19:00:00Z` gives `{ date: '2026-10-25', minutes: 30 }` in Kolkata, and `{ date: '2026-10-24', minutes: 900 }` in New York (EDT).
  - `'isDigestDue true at 07:30–07:44 Asia/Kolkata, false at 07:45, false when already sent today'`.
  - `'isDigestDue for 00:05 fires once across the midnight boundary'`: ticks at 23:55, 00:05 and 00:20 give false, true, false. After the 00:05 send (set `lastDigestDate` to that date), the next day's 00:05 is true (Review Focus 1).
  - `'a 23:50 digest fires at the 00:00 tick, dated the new day'`.
  - `'isDigestDue is false when the digest is off'`.
  - Property: for any `digestTime` and any day, exactly one of that day's 96 quarter-hour ticks is due when `lastDigestDate` is updated after each due tick (fast-check over hours 0–23 and minutes 0–59).
  - `'thresholdDecision pushes on upward crossing, not again until re-armed at threshold-2'`: with threshold 4, the sequence 3, 4, 4, 3, 2, 4 (state carried through, each tick 7 h apart) pushes at steps 2 and 6 only (Review Focus 4).
  - `'thresholdDecision honours the 6-hour minimum gap'`: a re-armed crossing 5 h 59 min after a push gives `push: false`; at 6 h it gives `true`.
  - `'the first observation above the threshold pushes; at or below it does not'`: `prevBand: null` with 4 gives true, and with 3 gives false.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/scheduler.test.ts`. Expected: every test fails on an assertion.

- [ ] **Step 4: Implement** per D11 and D12. `digestMinutes` is parsed from `'HH:MM'`.

- [ ] **Step 5: Verify.** Worker tests and `pnpm check` are green. Commit `feat(worker): digest timing and threshold hysteresis`.

---

### Task 2: `resolvePlace`, `digestBody`, `thresholdBody`

**Files:**
- Modify: `worker/src/scheduler.ts`, `worker/test/scheduler.test.ts`, `worker/test/fixtures.ts`

**Interfaces:**
- Consumes: `stationAqi`, `StationAqi` (Task 7); `nearestStation`, `getAdvice`, `bandIndex`, `Place`, `Station`.
- Produces:
  - `BAND_NAMES: Readonly<Record<Band, string>>`
  - `resolvePlace(place: Place, stations: Station[], now: Date, nearestCache?: Map<string, StationAqi | null>): StationAqi | null` (D1, D9)
  - `maskHint(band: Band): string | null` (D3)
  - `digestBody(places: Array<{ key: string; name: string; aqi: StationAqi | null }>): { body: string; placeKey: string }` (D2, D4)
  - `thresholdBody(name: string, aqi: StationAqi): string` (D5)
  - `NO_READING_BODY = 'No fresh air quality reading is available right now. Open AirTruth to retry.'`

- [ ] **Step 1: Stub** them to return `null`, `null`, `{ body: '', placeKey: '' }` and `''`. `BAND_NAMES` is real.

- [ ] **Step 2: Write the failing tests:**
  - `'a station place resolves to that station, fresh only'`: `station103` at `NOW_IST` resolves to AQI 141. The same station 3 h old resolves to `null` (Review Focus 3).
  - `'a point place resolves to the nearest fresh monitor within 25 km, else null'`: a point 1 km from 103 resolves to 103, and a point 40 km away to `null`.
  - `'nearest results are memoised per rounded point'`: two places at the same point leave one cache entry.
  - `'maskHint is the first sentence of the general mask advice for Poor and worse'`: `poor` and `severe` give `'Consider a close-fitting N95 or N99 outdoors.'`; `moderate` gives `null`.
  - `'digestBody formats worst-first with the mask hint'`: Severe 412, Very Poor 318 and Poor 276 (all complete) give exactly `"Severe at Home: 412. Consider a close-fitting N95 or N99 outdoors. Riya's school is Very Poor (318). Office is Poor (276)."`, with `placeKey` `'home'`.
  - `'places with no reading come last as (no reading)'`.
  - `'capped shows 500+ and partial readings are labelled'`: `"Severe at Home: 500+. …"` and `"Office is Moderate (141, partial)."`.
  - `'ties keep registration order'`.
  - `'when no place has a fresh reading the body is the exact R4 sentence'`: `body === NO_READING_BODY`, and `placeKey` is the first place's key.
  - `'thresholdBody names the place, band and number, with the hint'`: `"Home is now Very Poor (318). Consider a close-fitting N95 or N99 outdoors."`.
  - `'digest and threshold bodies stay under 1,000 characters for 10 places of 40-character names'` (well inside Expo's 4 KiB, P1).

- [ ] **Step 3: Run to verify failure.** Expected: assertions fail on `null` or `''`.

- [ ] **Step 4: Implement** per D1–D5. Sort with a stable sort on `-aqi`.

- [ ] **Step 5: Verify, then commit** `feat(worker): place resolution and push copy from sourced advice`.

---

### Task 3: `sendPush`

**Files:**
- Create: `worker/src/push.ts`, `worker/test/push.test.ts`
- Modify: `worker/src/env.ts` (no change needed: `EXPO_ACCESS_TOKEN?` exists), `worker/test/fixtures.ts` (`expoServer`)

**Interfaces:**
- Consumes: `deleteRegistration` (Task 8), `idTag` (Task 8).
- Produces:
  - `EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'`; `PUSH_CHUNK = 100`; `PUSH_TIMEOUT_MS = 10_000`.
  - `interface PushMessage { to: string; title: string; body: string; data: Record<string, unknown>; channelId: 'alerts'; priority: 'default' | 'high' }`
  - `interface OutgoingPush { installId: string; message: PushMessage }`; `type PushOutcome = 'ok' | 'failed' | 'unregistered'`
  - `sendPush(pushes: OutgoingPush[], env: Env, fetchImpl?: typeof fetch): Promise<PushOutcome[]>` (D7)
  - `fixtures.ts`: `expoServer(ticketFor: (message, index) => Ticket, status = 200)`, a `fetchMock` that records each request's parsed body and headers.

- [ ] **Step 1: Stub** `sendPush` to return `pushes.map(() => 'ok')` without fetching.

- [ ] **Step 2: Write the failing tests:**
  - `'posts the messages as a JSON array to Expo, without the install id'`: one request to `EXPO_PUSH_URL`, `content-type: application/json`, and a body deep-equal to the messages. The body contains no `installId`.
  - `'101 messages go in two requests of 100 and 1, outcomes in order'` (Review Focus 5).
  - `'DeviceNotRegistered deletes exactly that registration'`: of three registrations, the middle ticket errors. Only its row is gone, and the outcomes are `['ok', 'unregistered', 'ok']`.
  - `'another ticket error is failed and logged by code'`: `MessageTooBig` gives `failed` and `push_ticket_error { error: 'MessageTooBig' }`.
  - `'a 500 or a thrown fetch fails the whole chunk and logs it'`.
  - `'a stalled request is aborted after PUSH_TIMEOUT_MS'` (fake timers, as in Task 7).
  - `'Authorization is sent only when EXPO_ACCESS_TOKEN is set, and the token is never logged'`.
  - `'logs carry no token, title, body or place name'`.

- [ ] **Step 3: Run to verify failure.** Expected: request-count and outcome assertions fail.

- [ ] **Step 4: Implement** per D7.

- [ ] **Step 5: Verify, then commit** `feat(worker): Expo push delivery with DeviceNotRegistered cleanup`.

---

### Task 4: `runScheduled`, the cron export, and docs sync

**Files:**
- Modify: `worker/src/oaq.ts`, `worker/src/db.ts`, `worker/src/scheduler.ts`, `worker/src/index.ts`, `worker/test/scheduler.test.ts`, `worker/test/oaq.test.ts`, `worker/README.md`, `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` (Task 9 Interfaces: D1, D2, D4–D7, D10, D14; Task 9b: the batch writes and `cron_run` already exist, so the lock wraps `runScheduled`), `docs/superpowers/specs/2026-10-22-airtruth-design.md` (§11 scheduler: fresh readings only, the R4 sentence), `docs/governance/accepted-risks.md` (D13 until 9b; R4 closed), `docs/tech/2026-10-22-airtruth-production-readiness.md` (no change unless R4's wording differs)

**Interfaces:**
- Produces:
  - `refreshFeeds(env, fetchImpl?, now?, opts: { force?: boolean } = {})` (D10)
  - `db.ts`:
    - `interface PlaceState { lastBand: number | null; armed: boolean; lastPushAt: string | null }`
    - `getPlaceStates(db, installIds: string[]): Promise<Map<string, Map<string, PlaceState>>>`
    - `digestSentStatement(db, installId, date): D1PreparedStatement`
    - `placeStateStatement(db, installId, placeKey, state): D1PreparedStatement` (an upsert)
  - `runScheduled(env: Env, now: Date, fetchImpl?: typeof fetch): Promise<{ registrations: number; digests: number; thresholdPushes: number }>`
  - `index.ts` default export `{ fetch: app.fetch, scheduled }` (D14).

- [ ] **Step 1: Stub** `runScheduled` to return zeros. Stub the db helpers as no-ops or empty maps. `refreshFeeds` gets the `opts` parameter but ignores it.

- [ ] **Step 2: Write the failing tests** (fake OAQ plus fake Expo in one `fetchMock`; `beforeEach` clears the tables):
  - `oaq.test.ts`, `'force refreshes inside the TTL but not inside the retry lease'`.
  - `'runScheduled sends one digest and one threshold push for the fixture, updates last_digest_date and place_state'`:
    - Setup: one registration at 07:30 IST with `home` (a point at 103, alerts on) and `school` (station 103, alerts off). Station 103 reads Very Poor at that time, and `place_state` for `home` has `last_band: 3`, armed.
    - Result: `{ digests: 1, thresholdPushes: 1 }`.
    - Both messages went to Expo.
    - `last_digest_date` is `'2026-10-25'`, and `home`'s state is `last_band: 4`, `armed: false`, `last_push_at` set.
    - `school` gets no threshold push.
  - `'a second run in the same window sends nothing'`.
  - `'Expo down for one tick: the threshold push is retried next tick and sent once; the digest is not marked sent'` (Review Focus 2).
  - `'a stale place is (no reading) and never pushes; all stale gives the R4 sentence and counts as sent'` (Review Focus 3).
  - `'D1 calls stay per page, not per registration'`: with 30 registrations, wrap `env.DB` in a counting Proxy. The count of `prepare` plus `batch` calls is at most 15 (feeds plus 3 per page plus the idle purge).
  - `'idle registrations are purged at the end of the run'`.
  - `'scheduled() runs runScheduled under waitUntil and logs cron_run'`: call `default.scheduled({ scheduledTime, cron: '*/15 * * * *' }, env, ctx)` with a fake `ctx` that captures the promise.
  - `'logs carry no token or place name'`.

- [ ] **Step 3: Run to verify failure.** Expected: the counts are 0 and nothing is sent.

- [ ] **Step 4: Implement** per D6, D8–D10 and D14.

- [ ] **Step 5: Verify.** `pnpm check` is green. Then a mutation check: write `place_state` before the push outcome is known. The Expo-down test must fail. Revert.

- [ ] **Step 6: Smoke test.**
  1. Delete `worker/.wrangler/state`, apply migrations locally, then run `pnpm --filter @airtruth/worker exec wrangler dev --test-scheduled` in the background.
  2. Insert one registration whose `digest_time` is the current IST quarter-hour, with a fake push token. Do it through `PUT /v1/alerts` with a bearer secret.
  3. `curl "http://localhost:8787/__scheduled?cron=*/15+*+*+*+*"`.
  4. Expected: a `cron_run` log line with `registrations: 1`. Expo answers the fake token with an error ticket, and the log shows `push_ticket_error` or `push_unregistered`, which proves the live Expo path end to end.
  5. Stop the server (and this worktree's `workerd`), then delete the state.

- [ ] **Step 7: Docs.** Make the edits in the Modify list. In accepted-risks, add D13 (no cron lock until 9b), and record that a missed tick or a failed digest is not retried until 9b's receipts and health check exist.

- [ ] **Step 8: Commit and PR.** Commit `feat(worker): runScheduled and the cron export; sync plan, spec and docs`. Push with `git push -u origin feat/scheduler`, and open the PR `feat(worker): digest and threshold scheduler with Expo push` with `Closes #16`. The body lists D1–D14 and P1–P3, and flags D2 (the R4 condition), D3 (the hint wording) and D4 ("partial" in pushes) for the owner. Write the body to a file for `gh pr create --body-file`.
