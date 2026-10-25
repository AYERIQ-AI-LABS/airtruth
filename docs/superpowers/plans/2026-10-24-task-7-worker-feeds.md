# Task 7: Worker feed fetch, merge and `GET /v1/aqi/:provider/:stationId` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The worker fetches the five OAQ station feeds with its signed session, validates and caches them in D1 for 15 minutes, and serves the computed AQI of one station at `GET /v1/aqi/:provider/:stationId` (for the 1.1 widgets; Task 9's scheduler reuses the same feed cache).

**Architecture:** One new module, `oaq.ts`, with its I/O passed in. `refreshFeeds` fetches the five feeds in parallel, parses each with `parseFeed` from `@airtruth/aqi`, and writes one `meta` row per provider. A provider that fails keeps its previous row. `fetchAllStations` returns the merged set. `stationAqi` turns one `Station` into the widget payload by calling `computeAqi`, `concentrationsOf`, `ageMinutes` and `isStale`, so it derives no rule of its own. The route reads only the one provider row it needs.

**Tech Stack:** As in Task 6: TypeScript 5.9 strict, Hono 4.13, zod 4.6, `@cloudflare/vitest-plugin` 1.4.7, Vitest 5.0.5. New: `@airtruth/aqi` (`workspace:*`) as a dependency, `fast-check` ^4.10.2 as a dev dependency (the same range as `packages/aqi`).

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.10 (widget data path), §8 (feeds, validity), §11 (the widget read endpoint), §17 (API changes fail loudly in one place); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 7, and § Tasks 9 and 9b (the consumers of `fetchAllStations`); issue #8. No readiness id is cited by this task. R4 (Task 9) and A1 (Task 9b) build on `StationSet.failed` and the cache.

## Probe findings that shaped this plan

Baseline: `main` at `e7a447a`. Branch `feat/worker-feeds`, worktree `.claude/worktrees/worker-feeds`. The probes ran on 24 October against live OAQ (keyless) and the installed `@airtruth/aqi`. Nothing from them is committed.

1. **P1: feed sizes.** The live feeds are cpcb 624 stations (243 KB), airview 784 (189 KB), oaq 30 (7 KB), airnet 47 (10 KB) and aurassure 21 (6 KB): 1,506 stations and 404 KB as parsed JSON. Each fetch took 0.2–1.1 s. No station id appears in two providers, and every id is a string.
2. **P2: error shapes.** A data URL without a signature returns `403` with an XML `AccessDenied` body. An unknown provider path returns `404`. The envelope is exactly `{ provider, generated_at, stations }`, and `parseFeed` rejected 0 stations on all five.
3. **P3: D1 limits** (developers.cloudflare.com/d1/platform/limits): a row or value may be at most 2,000,000 bytes, and a SQL statement at most 100,000 bytes. The page does not say whether bound values count toward the 100 KB. SQLite's own limit is on the SQL text, so the 243 KB CPCB row should be fine as a bound value, but this cannot be checked without a real D1 (local D1 does not enforce the limits).
4. **P4: CPU.** On this laptop (Node 22, V8), one refresh of the live feeds took 20–50 ms of `parseFeed` (zod) and about 15 ms of `JSON.parse` and `JSON.stringify`. Reading back the CPCB row alone takes about 3–5 ms of `JSON.parse`. Workers Free allows 10 ms of CPU per invocation, so on the Free plan a refresh is likely to be killed. Spec §11 already names the fix: the paid Workers plan at about USD 5 a month.
5. **P5: a fixture for AQI 141.** The live station 103 record (`CRRI Mathura Road, Delhi - IITM`, all CPCB fields including `rf`, `sr` and `nox`), with `pm25: 52, pm10: 161`, gives `computeAqi` → `{ aqi: 141, band: 'moderate', dominant: 'pm10', capped: false, complete: true }`. Live it reads 190, so the fixture sets the values itself.

## Decisions (need owner sign-off before Task 1 starts)

| #   | Question | Recommended |
| --- | -------- | ----------- |
| D1  | Cache layout | One `meta` row per provider, key `feed:{provider}`, holding that provider's `Station[]` as JSON. Plus `feeds_state` = `{ refreshedAt: number; failed: ProviderId[] }` (Unix seconds) and `feeds_retry_at` (Unix seconds). This replaces the master plan's single `stations` row plus `stations_at`. Each row stays far under the 2 MB limit (P1, P3), and the route parses one provider instead of all five (P4). |
| D2  | A provider that fails | It keeps its previous row (carry-forward). Its stations carry their own `last_seen`, so `isStale` still fades them out after 2 hours. A single CPCB 500 then cannot make Delhi's alerts vanish for 15 minutes. With no previous row, the provider simply has no stations, which is the issue's "skipped, the other four are served". A feed that parses but leaves no station (an empty `stations` array, or every record rejected) also counts as a failure (`reason: 'empty'`), so a maintenance-time empty feed cannot wipe the row. A provider that failed in a round that still wrote `feeds_state` is retried at the next round, 15 minutes later, not sooner. That is acceptable with carry-forward, and the per-provider breaker (R5) is 1.1. |
| D3  | Return type | `fetchAllStations` returns `StationSet = { stations: Station[]; refreshedAt: number \| null; failed: ProviderId[] }` instead of `Station[]`. Task 9 needs `feedsOk` for R4 (`failed.length < PROVIDERS.length`), Task 9b logs `feedsFailed` and reports `lastFeedAgeSec`, and the feed proxy needs `generatedAt`. The master plan's Tasks 7, 9 and 9b are updated to match. Later note (Task 9, D2): the digest no longer uses `feedsOk`; it falls back to the R4 sentence when no place has a fresh reading, and `failed` feeds logs and metrics only. |
| D4  | Every provider fails (or no session) | No `feed:*` row is written. `feeds_state` becomes `{ refreshedAt: <its previous value, or null>, failed: [all five] }`, so Task 9 sees `feedsOk: false` (R4) for as long as the outage lasts, not the previous round's `[]`. `feeds_retry_at` becomes `now + 60`. Until then no feed is fetched, and the last rows are served. Without the backoff, a dead OAQ would get five fetches on every request. This mirrors `session_retry_at` from Task 6. Since `6fa7130`, the same key is also written as a lease at the start of every round (step 0 of `refreshFeeds`). `feeds_state` is validated with zod on read, and a corrupt row counts as missing. `feeds_retry_at` is read with `Number()` as `session.ts` does, so a corrupt value never blocks a refresh (Task 6, D7). |
| D5  | Signature revoked mid-day | When every provider that answered returned `403`, the worker deletes its stored `session` row, takes one new session through `getSession`, and retries those providers once, never more. If `getSession` throws (the 60 s handshake backoff is still running, or the handshake fails), the 403 providers stay failed and nothing is retried. Otherwise a revoked signature would break alerts for up to 24 hours, and the app's own 403 recovery (Task 11, `getSignature(true)`) would keep receiving the same revoked signature from `GET /v1/session`. That route serves the stored row while it is fresh, and nothing else invalidates it. Recovery happens only when the worker itself fetches feeds: before Task 9, on a `/v1/aqi` request; after it, at the next cron tick. Add up to 5 minutes for `/v1/session`'s `max-age`, so up to 20 minutes in all. When the re-handshake fails, the row is gone, so `/v1/session` answers 502 and the app goes keyless. That is also correct. Under a persistent 403, the worker makes one handshake and ten feed fetches per 60 s, bounded by D4. |
| D6  | `StationAqi` fields | The master plan's fields, plus `capped`, `complete` and `stale` (from `isStale`). The 1.1 widgets are written in Swift and Kotlin and cannot run `@airtruth/aqi`, so the worker must say "500+", "partial" and "stale" itself rather than leave them to re-derive it (CLAUDE.md: domain rules live in `packages/aqi` only). `ageMinutes` is whole minutes (`Math.floor`). It is `null` only when `last_seen` is more than 10 minutes in the future: `ageMinutes()` returns `Infinity` there, and `JSON.stringify(Infinity)` would silently send `null` anyway. The AQI is computed even when the reading is stale, as Now keeps the number visible under its stale banner (spec §7.1). |
| D7  | Route statuses | `200 StationAqi` with `public, max-age=300`. `404 { error: 'unknown station' }` with `no-store` for a provider not in `ProviderId`, or a station absent from a provider row that exists. `502 { error: 'upstream' }` with `no-store` when that provider has no row at all, because the worker cannot know whether the station exists. The route refreshes the feeds when they are due, so it works before Task 9's cron exists. After that the cron keeps the cache warm (spec §11, "served from the scheduler's last fetch"). |
| D8  | Feed fetch details | Each feed fetch is aborted after `FEED_TIMEOUT_MS = 10_000`, like the handshake. A non-200 body is cancelled. A feed whose envelope fails, or whose `provider` is not the one requested, is a failure for that provider. Logs, all single-line JSON: `feed_failed { provider, reason, status? }` with reason `network`, `timeout` (the 10 s deadline, in the headers or the body; added after the second review of PR #60), `http`, `invalid_body`, `wrong_provider` or `empty` (D2). A timeout, like a network error, is not an answer for D5, and cancelling a non-200 body is best effort; `feed_rejected_stations { provider, rejected }` when `rejected > 0`; `feeds_refreshed { stations, failed }`. No log line contains a URL or the signature. |
| D9  | CPU on Workers Free (P4) | Owner decision, not code. Deploy staging on Workers Free at Task 22 step 0 and measure. Move to the paid plan (about USD 5 a month, spec §11) only if the staging cron or a `/v1/aqi` refresh logs "Exceeded CPU limit". Only the refresh path is heavy: a cache-hit route read is 3–5 ms and fits Free. Recorded in `docs/governance/accepted-risks.md`, revisited at Task 22 step 0. |
| D10 | D1 statement size (P3) | Bound values are sent separately from the SQL text, so the risk is low. A failed `feed:{p}` write counts that provider as failed for the round: its old row is kept, `p` goes into `failed`, and `feed_cache_write_failed { provider }` is logged. A size limit therefore shows up as a failing provider, never as stations silently missing behind `failed: []`. Recorded in accepted-risks, to verify at Task 22 step 0 by writing the live CPCB row to the staging D1. |
| D11 | Concurrent refreshes | Two requests that both find the cache due may each fetch the five feeds once. This is accepted for the same reason as the concurrent handshakes in Task 6: the result is identical and last write wins. Task 9b's cron lock covers the scheduler. The 60 s lease (step 0 of `refreshFeeds`) narrows the window: only requests that read the state before the first round wrote its lease can fetch. |
| D12 | TTL equal to the cron period | `FEED_TTL_SECONDS = 900` stays: issue #8 fixes 15 minutes. With a `*/15` cron, though, a request-triggered refresh at 12:00:30 would make the 12:15 cron a no-op, and alert data could then be about 30 minutes old against spec §11's "never older than 15 minutes". The master plan's Task 9 therefore records that the cron forces the refresh: Task 9 adds `refreshFeeds(env, fetch, now, { force: true })`, which skips the TTL but still honours `feeds_retry_at`. Task 7 does not add the option (YAGNI). |

## Global Constraints

- Every route lives under the `/v1` sub-app. Logs are single-line JSON with an `event` field (`.claude/rules/worker.md`).
- `OAQ_API_KEY` never leaves the handshake URL (CLAUDE.md hard rule). The signature is not secret, but no data URL is logged either.
- AQI, band, staleness and the usable concentrations come only from `@airtruth/aqi` (`computeAqi`, `concentrationsOf`, `ageMinutes`, `isStale`, `parseFeed`). `oaq.ts` re-derives none of them.
- `fetch`, `now` and the D1 handle are parameters. The injected fetch is called through a local `const` (Task 6, D4).
- TDD per CLAUDE.md: each task first adds stubs that return the wrong value, so the new tests fail on an assertion, never on an import error. Each test file clears `meta` in `beforeEach` (D1 is shared per file).
- Data URLs are exactly `${session.baseUrl}provider=${p}/live/global/all_stations_latest.json?${session.signature}`.
- Fixture clock: `NOW_IST = '2026-10-24T17:30:00+05:30'` (`NOW_SEC = 1792843200`), and station 103's `last_seen` is `'2026-10-24T17:00:00+05:30'` (P5). Task 6's `EXP` and `EXP2` are expired at that clock (22 and 23 October), so feed tests use new constants in `fixtures.ts`: `FEED_EXP = NOW_SEC + 63146` and `FEED_EXP2 = FEED_EXP + 86400`. They are `oaqServer`'s default handshake. Every mocked call returns a fresh `Response`.
- Every commit leaves `pnpm check` green and ends with a `Co-Authored-By:` trailer naming the Claude model that wrote it. Never copy it from an earlier commit. On Windows, pass messages as PowerShell `@'…'@` here-strings.
- The PR title is `feat(worker): fetch and merge OAQ feeds, station AQI endpoint`, and the body says `Closes #8`.

## Review Focus

1. CPCB answers `200` with an HTML maintenance page, `{}`, or a feed whose `provider` is `airview`. Only CPCB must fail, its previous stations must still be served, and the other four must be unaffected. Test in Task 2.
2. Every provider is down for an hour. Sequential requests must cause at most one round of five fetches per 60 s, and must keep serving the last stations. Test in Task 2.
3. The signature is revoked (every feed `403`). There must be exactly one re-handshake and one retry per refresh, never a loop, even when the new signature is also refused. Test in Task 2.
4. A station whose `last_seen` is 3 hours old, or 20 minutes in the future, must come back with `stale: true` and its number, never as fresh. One with every pollutant null must give `aqi: null`, never 0 or Good. Tests in Task 1.
5. `GET /v1/aqi/cpcb/103` while CPCB has never been fetched successfully must be `502 upstream`, not a `404` that tells a widget the station does not exist. Test in Task 3.

## File structure

```
worker/
  package.json            + @airtruth/aqi workspace:*, + fast-check (dev)
  src/oaq.ts              PROVIDERS, constants, StationAqi, stationAqi, StationSet,
                          readStations, refreshFeeds, fetchAllStations
  src/session.ts          + clearSession (D5)
  src/db.ts               + deleteMeta
  src/index.ts            + GET /v1/aqi/:provider/:stationId
  test/fixtures.ts        + station103, feed(), oaqServer()
  test/oaq.test.ts        stationAqi and the feed cache
  test/app.test.ts        + route tests
  README.md               + the route
pnpm-lock.yaml
docs/... (Task 3 sync)
```

---

### Task 1: `stationAqi` and the `@airtruth/aqi` dependency

**Files:**
- Create: `worker/src/oaq.ts`, `worker/test/oaq.test.ts`
- Modify: `worker/package.json`, `pnpm-lock.yaml`, `worker/test/fixtures.ts`

**Interfaces:**
- Consumes: `Station`, `ProviderId`, `Band`, `Pollutant`, `computeAqi`, `concentrationsOf`, `ageMinutes`, `isStale` from `@airtruth/aqi`.
- Produces (from `src/oaq.ts`):
  - `PROVIDERS: readonly ProviderId[] = ProviderId.options` (`['cpcb','airview','oaq','airnet','aurassure']`, the app's fetch order)
  - `interface StationAqi { provider: ProviderId; id: string; name: string; aqi: number | null; band: Band | null; dominant: Pollutant | null; capped: boolean; complete: boolean; stale: boolean; ageMinutes: number | null; lastSeen: string }`
  - `stationAqi(s: Station, now: Date): StationAqi`. With no usable pollutant: `aqi`, `band` and `dominant` are `null`, and `capped` and `complete` are `false`.
  - `fixtures.ts`: `station103: Station` (P5; `pm25: 52, pm10: 161`, `no2: 16.71`, `co: 0.25`, `o3: 51.09`, the rest `null`, plus `rf`, `sr` and `nox` as `null`) and `NOW_IST`.

- [ ] **Step 1: Dependencies.** `pnpm --filter @airtruth/worker add @airtruth/aqi@workspace:*`, then `pnpm --filter @airtruth/worker add -D fast-check@^4.10.2`. Then `git diff pnpm-workspace.yaml` must be empty (the release-age trap from Task 6).

- [ ] **Step 2: Stub** `oaq.ts` with the real `PROVIDERS` and types, and a `stationAqi` that returns `{ provider: s.provider, id: s.id, name: s.name, aqi: 0, band: 'good', dominant: null, capped: false, complete: false, stale: false, ageMinutes: 0, lastSeen: s.last_seen }`.

- [ ] **Step 3: Write the failing tests** in `test/oaq.test.ts`:
  - `'station 103 is AQI 141, Moderate, dominant PM10, 30 minutes old'`: `stationAqi(station103, new Date(NOW_IST))` deep-equals `{ provider: 'cpcb', id: '103', name: 'CRRI Mathura Road, Delhi - IITM', aqi: 141, band: 'moderate', dominant: 'pm10', capped: false, complete: true, stale: false, ageMinutes: 30, lastSeen: '2026-10-24T17:00:00+05:30' }`.
  - `'every pollutant null gives no reading, not Good'`: `aqi`, `band` and `dominant` are `null`; `capped` and `complete` are `false`.
  - `'PM2.5 900 is capped at 500'`: `{ aqi: 500, band: 'severe', capped: true }` (`toMatchObject`).
  - `'a 3-hour-old reading keeps its number and is stale'`: `last_seen` `'2026-10-24T14:30:00+05:30'` gives `aqi: 141`, `stale: true`, `ageMinutes: 180`.
  - `'last_seen 20 minutes ahead is stale with no age; 5 minutes ahead is fresh at age 0'`.
  - `'ageMinutes is whole minutes'`: a `last_seen` 30 min 59 s before `NOW_IST` gives `30`.
  - Property (fast-check): `fc.record` over the seven pollutants, each `fc.option(fc.double({ min: -10, max: 3000, noNaN: true }), { nil: null })`, is spread over `station103` to make a `Station` (`{ ...station103, ...pollutants }`). Then `stationAqi(s, now).aqi === (computeAqi(concentrationsOf(s))?.aqi ?? null)`, and `band` and `dominant` match likewise. This pins "no re-derivation".

- [ ] **Step 4: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/oaq.test.ts`. Expected: every test fails on an assertion (`0 ≠ 141`, `'good' ≠ null` and so on).

- [ ] **Step 5: Implement `stationAqi`.** `const r = computeAqi(concentrationsOf(s)); const age = ageMinutes(s, now);`. `ageMinutes` in the result is `age == null || !Number.isFinite(age) ? null : Math.floor(age)`. `stale` is `isStale(s, now)`.

- [ ] **Step 6: Verify.** `pnpm --filter @airtruth/worker test`, then `pnpm check`. Expected: both green.

- [ ] **Step 7: Commit** `feat(worker): station AQI from @airtruth/aqi` (`git add worker pnpm-lock.yaml`).

---

### Task 2: The feed cache: `refreshFeeds`, `fetchAllStations`, `readStations`

**Files:**
- Modify: `worker/src/oaq.ts`, `worker/src/session.ts`, `worker/src/db.ts`, `worker/test/fixtures.ts`, `worker/test/oaq.test.ts`

**Interfaces:**
- Consumes: `getSession`, `Session` (Task 6); `getMeta`, `setMeta`; `parseFeed`, `Station`, `ProviderId`.
- Produces:
  - `db.ts`: `deleteMeta(db: D1Database, key: string): Promise<void>`
  - `session.ts`: `clearSession(db: D1Database): Promise<void>` (deletes the `session` row only; `session_retry_at` stays)
  - `oaq.ts`: `FEED_TTL_SECONDS = 900`, `FEED_RETRY_SECONDS = 60`, `FEED_TIMEOUT_MS = 10_000`; `feedUrl(session: Session, p: ProviderId): string`; `interface StationSet { stations: Station[]; refreshedAt: number | null; failed: ProviderId[] }`
  - `refreshFeeds(env: Env, fetchImpl: typeof fetch = fetch, now: Date = new Date()): Promise<void>`. It is a no-op when `feeds_state.refreshedAt > now − 900`, or when `now < feeds_retry_at`. Otherwise it runs one round:
    0. Write `feeds_retry_at = now + 60` as a lease before any fetch, so a round that never finishes (killed for CPU on Workers Free) still holds off the next one for 60 s. Added by the final review (`6fa7130`). A successful round sets `refreshedAt`, which governs from then on.
    1. Take a session with `getSession`. If it throws `SessionUnavailableError`, every provider counts as failed.
    2. Fetch all five feeds with `Promise.all`.
    3. If every provider that answered gave `403` (and at least one answered), call `clearSession` and then `getSession`, and refetch only the 403 providers once (D5). If that `getSession` throws, they stay failed.
    4. Write `feed:{p}` for each provider that succeeded (a failed write moves `p` to `failed`, D10). Then write `feeds_state = { refreshedAt: now, failed }`. If every provider failed, write `feeds_state = { refreshedAt: previous ?? null, failed: [all five] }` and `feeds_retry_at = now + 60` instead (D4).
    5. Log `feeds_refreshed`.
  - `readStations(db: D1Database, p: ProviderId): Promise<Station[] | null>`. Rows are trusted JSON, written only by `refreshFeeds` after `parseFeed`, and not re-validated with zod (P4). A row that does not `JSON.parse` to an array counts as missing (`null`).
  - `fetchAllStations(env: Env, fetchImpl?: typeof fetch, now?: Date): Promise<StationSet>`. It is `refreshFeeds`, then the five rows concatenated in `PROVIDERS` order. `refreshedAt` and `failed` come from `feeds_state`, which is zod-validated on read. When there is no valid `feeds_state`, they are `null` and all five providers.
  - `fixtures.ts`:
    - `feed(provider, stations)`, the live envelope with `generated_at: '2026-10-24T17:16:25+05:30'`.
    - `oaqServer(routes: Partial<Record<ProviderId, Responder>>, handshakeResponder = handshake(FEED_EXP))`, a `fetchMock` that dispatches on the URL. The handshake URL goes to `handshakeResponder`. A data URL is matched by its `provider=` segment and must end with `?` + the current signature; otherwise the server answers `403`, as live does (P2). A provider with no route answers `404`.
    - `ok(provider, stations)` = `respond(feed(provider, stations))`.

- [ ] **Step 1: Stub** `refreshFeeds` as a no-op, `readStations` returning `null`, `fetchAllStations` returning `{ stations: [], refreshedAt: null, failed: [...PROVIDERS] }`, `clearSession` and `deleteMeta` as no-ops.

- [ ] **Step 2: Write the failing tests** (`beforeEach` clears `meta`; `t0 = new Date(NOW_IST)`):
  - `'fetches the five feeds with the signature appended'`: with all five `ok`, the data-URL calls are exactly the five `feedUrl(session, p)`, one handshake is made, `stations.length` is the sum, and `failed` is `[]`.
  - `'a provider answering 500 is skipped and the other four are served'`: `airview` gives 500. `failed` is `['airview']`, and a `feed_failed` log line has `{ provider: 'airview', reason: 'http', status: 500 }`.
  - `'a second call within 15 minutes does not refetch; at 15 minutes it does'`: the data fetch count is 5 after `t0`, still 5 at `t0 + 899 s`, and 10 at `t0 + 900 s`.
  - `test.each` over `[500, 200 '<html>', 200 {}, a feed whose provider is 'airview', a valid feed with stations: [], fetch throwing]`: `'a broken CPCB feed (%s) keeps its previous stations'`. Round 1 is all ok. In round 2 at `t0 + 900 s` CPCB is broken: `failed` is `['cpcb']`, `station103` is still in `stations`, and the airview stations are the round-2 ones (Review Focus 1).
  - `'rejected stations are logged and the rest kept'`: a CPCB feed with `station103` and `{ id: 7 }` logs `feed_rejected_stations { provider: 'cpcb', rejected: 1 }`, and `station103` is served.
  - `'every provider failing backs off 60 s and serves the last stations'`: round 1 ok. At `t0 + 900 s` all give 500: `station103` is served, `failed` lists all five, and `refreshedAt` is still `t0`. At `t0 + 959 s` there are no new fetches, and `failed` still lists all five. At `t0 + 960 s` there is exactly one more round (Review Focus 2).
  - `'a failed cache write fails that provider and keeps its old row'`: round 1 ok. Round 2 runs with an env whose `DB` wraps the real one, so that `prepare` throws for a statement binding `feed:cpcb`. Then `failed` is `['cpcb']`, `station103` is still served from round 1, and `feed_cache_write_failed { provider: 'cpcb' }` is logged (D10).
  - `'corrupt feeds_state and feeds_retry_at never block a refresh'`: with `setMeta('feeds_state', '{oops')` and `setMeta('feeds_retry_at', 'abc')`, one call runs a full round.
  - `'no session and no cache gives an empty set, not an error'`: the handshake gives 503. The result is `{ stations: [], refreshedAt: null, failed: [all five] }`, the handshake was called exactly once, and no `feed:*` row exists. The stub makes no fetch at all, so the fetch-count assertion fails against it.
  - `'a revoked signature re-handshakes once and retries once'`: the first handshake gives `FEED_EXP` and the second `FEED_EXP2`; the server accepts only `signature(FEED_EXP2)`. There are 2 handshakes and 10 data fetches, and `failed` is `[]`.
  - `'a second refusal does not loop'`: the server refuses both signatures. There are 2 handshakes and 10 data fetches, and all five are failed (Review Focus 3).
  - `'a stalled feed is aborted after FEED_TIMEOUT_MS'`: use fake `setTimeout` and `clearTimeout`, as in the Task 6 handshake test (`session.test.ts`). CPCB never resolves, unless aborted through `init.signal`. Before advancing, `await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(6))` (one handshake plus five feeds), so the CPCB timer exists. After `advanceTimersByTimeAsync(FEED_TIMEOUT_MS)` the call settles with `failed: ['cpcb']`.
  - `'feed rows round-trip, and a corrupt one reads as missing'`: after an ok round, `readStations(db, 'cpcb')` deep-equals `[station103]`. Then, after `setMeta(db, 'feed:cpcb', '{oops')`, it returns `null`.
  - `'logs carry no URL or signature'`: across a success round and a 500 round, no `console.log` argument contains `oaq.notf.in`, `Signature=` or `Expires=`.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/oaq.test.ts`. Expected: the new tests fail on assertions (empty `stations`, a fetch count of 0, a missing log line). The Task 1 tests still pass.

- [ ] **Step 4: Implement** `deleteMeta`, `clearSession` and the `oaq.ts` functions as specified. Write a per-provider `fetchFeed(fetchImpl, url, p): Promise<{ stations: Station[]; rejected: number } | Failure>` modelled on Task 6's `handshake`: an `AbortController` with the timeout, `res.body?.cancel()` on non-200, and `parseFeed` inside `try`. Wrap each `setMeta('feed:…')` in its own `try`/`catch` that logs `feed_cache_write_failed` (D10).

- [ ] **Step 5: Verify.** `pnpm --filter @airtruth/worker test` and `pnpm check` are green. Then check that the carry-forward test catches a regression: temporarily make `refreshFeeds` write `feed:{p}` = `[]` for failed providers. The `test.each` cases must fail. Revert.

- [ ] **Step 6: Commit** `feat(worker): cached OAQ feed fetch with carry-forward and backoff`.

---

### Task 3: `GET /v1/aqi/:provider/:stationId` and docs sync

**Files:**
- Modify: `worker/src/index.ts`, `worker/test/app.test.ts`, `worker/README.md`, `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` (Task 7 Interfaces; Task 9 Consumes and `runScheduled`'s `feedsOk`; Task 9b `feeds.ts` and health), `docs/superpowers/specs/2026-10-22-airtruth-design.md` (§11 widget bullet: the extra fields and the carry-forward wording), `docs/tech/2026-10-22-airtruth-1.0-technology.md` (line 119 `meta` contents: `feed:{provider}`, `feeds_state`, `feeds_retry_at`), `docs/governance/accepted-risks.md` (D9, D10)

**Interfaces:**
- Consumes: `refreshFeeds`, `readStations`, `stationAqi` (Tasks 1–2); `ProviderId`.
- Produces: route `GET /v1/aqi/:provider/:stationId`. It calls `refreshFeeds(c.env, doFetch, t)`, then `readStations(c.env.DB, provider)`, then answers per D7. `provider` is checked with `ProviderId.safeParse` before any D1 read.

- [ ] **Step 1: Stub** the route to return `503 {}`.

- [ ] **Step 2: Write the failing tests** in `test/app.test.ts` (`appAt(t, oaqServer({...}))`; `meta` is cleared in `beforeEach`):
  - `'GET /v1/aqi/cpcb/103 returns the station AQI with a 5-minute public cache'`: `200`, the body deep-equals the Task 1 station-103 object, and `cache-control` is `'public, max-age=300'`.
  - `'an unknown station is 404 no-store'`: `/v1/aqi/cpcb/999999` gives `404 { error: 'unknown station' }` with `no-store`.
  - `'an unknown provider is 404 and reads nothing'`: `/v1/aqi/nope/103` gives `404`, and the fetch mock was never called.
  - `'a provider never fetched is 502 upstream, not 404'`: CPCB gives 500 on the first ever round. `/v1/aqi/cpcb/103` gives `502 { error: 'upstream' }` with `no-store` (Review Focus 5).
  - `'two requests within 15 minutes fetch the feeds once'`: the data fetch count is 5 after both.
  - `'GET /aqi/cpcb/103 is 404'`.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/app.test.ts`. Expected: the new status assertions fail (`503`), the unversioned 404 passes, and the Task 6 session tests still pass.

- [ ] **Step 4: Implement the route** per D7.

- [ ] **Step 5: Smoke-test against live OAQ.**
  1. `pnpm --filter @airtruth/worker exec wrangler d1 migrations apply DB --local`, then `pnpm --filter @airtruth/worker dev`.
  2. `curl -i http://localhost:8787/v1/aqi/cpcb/103`. Expected: `200`, with a live AQI and an `ageMinutes` under 120.
  3. `curl -i http://localhost:8787/v1/aqi/cpcb/999999` gives `404`.
  4. In the `wrangler dev` output, a `feeds_refreshed` line shows about 1,500 stations and `failed: []`.
  5. Stop the server and delete `worker/.wrangler/state`.

- [ ] **Step 6: Docs.**
  - Make the edits in the Modify list. The master plan's Task 7 Interfaces take D1, D3, D6 and D7 verbatim. Task 9's `runScheduled` derives `feedsOk = set.failed.length < PROVIDERS.length`, `resolvePlace` takes `set.stations`, and the cron forces the refresh (D12). Task 9b's `/v1/feeds/latest` maps `refreshedAt` to `generatedAt` (ISO), and `/v1/health` reads `lastFeedAgeSec` from `feeds_state.refreshedAt`.
  - `worker/README.md` lists the route.
  - `accepted-risks.md` gets two rows. Id `—` (owner decision), for D9, revisited at Task 22 step 0. Id `—`, for D10, revisited at Task 22 step 0.

- [ ] **Step 7: Verify.** `pnpm check` is green. `git grep -n "stations_at\|key .stations." -- docs` should list nothing outside dated task plans.

- [ ] **Step 8: Commit** `feat(worker): GET /v1/aqi/:provider/:stationId; sync plan, spec and docs`. Push with `git push -u origin feat/worker-feeds`, and open the PR titled `feat(worker): fetch and merge OAQ feeds, station AQI endpoint` with `Closes #8`. The body lists D1–D11 and probes P1–P5, and flags D9 for the owner. Write the body to a file for `gh pr create --body-file`.
