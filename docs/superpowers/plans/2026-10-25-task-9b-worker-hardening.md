# Task 9b: Worker hardening — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the worker's Tier 0 gaps in one pass:
- a cron lock (A5);
- push receipts (R3);
- Ed25519-signed remote config (A3);
- the proxy feed endpoint (A1);
- health (R2);
- rate limits (S2);
- JSON logs (O1) and Analytics Engine metrics (O2);
- the `/v1` deprecation policy (A6).

**Architecture:** Each concern gets its own small module with its I/O passed in, as in Tasks 6–9.
- **Cron:** the handler runs inside `withCronLock`. It checks receipts first, then runs `runScheduled`, which now records each accepted ticket id in its page batch.
- **New routes:** `/v1/config`, `/v1/feeds/latest` and `/v1/health` join the `/v1` sub-app.
- **Middleware:**
  - one Hono middleware writes the `request` metric;
  - a per-route middleware applies the Workers Rate Limiting binding.
- **Logs:** every log line goes through `log.ts`, and ESLint bans `console` everywhere else in `worker/src`.

**Tech Stack:** As in Tasks 6–9: TypeScript 5.9, Hono 4.13, zod 4.6, D1, `@cloudflare/vitest-plugin`, Vitest 5, fast-check 4. New platform pieces need no new dependencies:
- WebCrypto Ed25519;
- the Workers Rate Limiting binding;
- Workers Analytics Engine;
- Workers Logs (`[observability]`).

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §11 (worker: handshake proxy, widget endpoint, D1, paid-plan fallback). Also:
- `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`: § Task 9b and its neighbours (§ Task 9 scheduler, § Task 11b remote config and data path in the app, § Task 22 staging, § Task 24 secret rotation and uptime check);
- `docs/tech/2026-10-22-airtruth-production-readiness.md` rows A1, A3, A5, A6, R2, R3, S2, O1, O2;
- `docs/governance/accepted-risks.md`;
- issue #17.

## Probe findings that shaped this plan

Baseline: `main` at `a207aa7` (Task 9 merged). 255 package tests and 151 worker tests pass. Branch `feat/worker-hardening`, worktree `.claude/worktrees/worker-hardening`.

1. **P1: Expo push receipts** (docs.expo.dev, sending notifications, read 25 October):
   - **Request:** `POST https://exp.host/--/api/v2/push/getReceipts` with `{ "ids": [...] }`, at most 1,000 ids per request.
   - **Response:** `{ data: { [id]: { status: 'ok' } | { status: 'error', message, details: { error } } } }`. An id with no receipt yet is absent from `data`.
   - **Timing:** check about 15 minutes after sending. Receipts are deleted after 24 hours.
   - **Error codes:** `DeviceNotRegistered` means stop sending to that token. Other codes are `MessageTooBig`, `MessageRateExceeded`, `MismatchSenderId` and `InvalidCredentials`. An `ok` receipt means FCM or APNs accepted the message, not that the device showed it.
2. **P2: these platform pieces run inside the test runtime.** Probed with a throwaway test under `@cloudflare/vitest-plugin` and `wrangler.toml` bindings, reverted afterwards:
   - **Ed25519:** `generateKey({ name: 'Ed25519' })`, PKCS8 export (48 bytes), raw public export (32 bytes), and `sign` and `verify` all work. A signature is 64 bytes.
   - **Rate limiting:** a `[[ratelimits]]` binding at `limit = 3` returned `success: true` three times, then `false`.
   - **Analytics Engine:** an `[[analytics_engine_datasets]]` binding exposes `writeDataPoint`.
3. **P3: Cloudflare platform limits** (developers.cloudflare.com, read 25 October):
   - **Rate Limiting binding:** `period` must be 10 or 60. Counts are per Cloudflare location and eventually consistent. Bindings with the same `namespace_id` share counters.
   - **Analytics Engine:**
     - each `writeDataPoint` takes up to 20 blobs (16 KB in total), 20 doubles and one index of at most 96 bytes;
     - a Worker invocation may write at most 250 data points;
     - data is kept 3 months;
     - the Free plan includes 100,000 data points written and 10,000 read queries a day, and billing is not active yet.
   - **Cache API:** it only works for Workers on custom domains. On `workers.dev` (1.0's host, spec §11) there is no edge cache, so `/v1/feeds/latest` is served from D1 on every miss of the client's own HTTP cache.
4. **P4: tests pass `env` explicitly.** Existing app tests pass `{ DB: env.DB }` (no rate-limit or metrics bindings) to `app.request`. So:
   - a missing binding means "do not limit" and "do not record";
   - a separate test proves that `wrangler.toml` binds all three. That test is the guard against a misconfigured deploy.
5. **P5: Node 22.22 strips TypeScript types unflagged.** So `node worker/scripts/gen-config-key.mjs` can import a `.ts` module and run without a build step or `tsx`.

## Decisions (owner sign-off 25 October: D2 record every request, D8 503 when never run, D9 health limited, D1 no `ts`, D4 re-register guard, D6 app key in this PR after #61)

| #   | Question | Recommended |
| --- | -------- | ----------- |
| D1  | Log format | `log(event, fields = {})` writes `console.log(JSON.stringify({ event, ...fields }))`, the shape every module already uses, from one place. It has **no `ts` field**: Workers Logs and `wrangler tail` stamp every line, and a second clock would only disagree with it. Install ids reach `log` already hashed, as `idTag` (Task 8): `log` stays synchronous, and SHA-256 in WebCrypto is async. ESLint `no-console: 'error'` applies to `worker/src/**` except `log.ts`, which closes O1's "no free-text console.log" for good. `wrangler.toml` gains `[observability] enabled = true` (Workers Logs: 200,000 lines a day on Free, kept 3 days). |
| D2  | Metrics | `metric(env, name, dims = {}, value = 1, durationMs = 0)` writes one data point: `indexes: [name]`, `blobs: [route, status, provider, reason]` (empty string when unset), `doubles: [value, durationMs]`. Blob positions are fixed so queries can name `blob1`…`blob4`; `docs/api/worker-v1.md` lists them. It is a no-op without the binding, and it **swallows any throw**, so a metric never fails a request or the cron. No dimension ever holds an install id, a path or a token. `route` comes from `routeLabel(path)`, a fixed set: `session`, `aqi`, `alerts`, `feeds`, `config`, `health`, `other`. Points per event:<br>• `request`: one per HTTP request, with `route`, `status` and `durationMs`;<br>• `rate_limited`: one per 429, with `route`;<br>• `feed_ok` and `feed_fail`: one per provider per round, with `provider` and, on failure, `reason`;<br>• `cron_run`: one per run, with `durationMs`;<br>• `digest_sent` and `threshold_sent`: one per page, `value` = that page's count;<br>• `push_fail`: one per page per reason, and one per receipt error code per receipts check. Reasons use one spelling across both paths: a dead token is `DeviceNotRegistered` whether the send ticket or the receipt said so; any other send failure is `send_failed`; any other receipt error is its Expo code.<br>The worst case is 5 + 4 per page + a few per receipts check, far under 250 per invocation. **Owner call:** `request` on every request may pass Free's 100,000 points a day at launch (widgets poll). Billing is not active, so everything is recorded and revisited at Task 22 (accepted-risks row, owner decision 25 October). A 429 writes two points (`rate_limited` and `request`), so one abusive IP at the 300/min ceiling alone writes about 860,000 points a day; the row says so. |
| D3  | Cron lock | `withCronLock(db, now, fn, ttlSeconds = CRON_LOCK_TTL_SECONDS)` with `CRON_LOCK_TTL_SECONDS = 840`, returning `'ran' \| 'skipped'`.<br>• **Value:** `meta` key `cron_lock` holds `"<expiry unix s> <random uuid>"`. SQLite's `CAST(value AS INTEGER)` reads the leading expiry.<br>• **Acquire:** one statement, `INSERT … ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE CAST(meta.value AS INTEGER) <= ?nowSec`; `meta.changes === 1` means taken. A live lock skips the run and logs `cron_skipped`, and an expired one is taken over.<br>• **Release:** in `finally`, by `DELETE … WHERE key = 'cron_lock' AND value = ?own`. A lock that was taken over is never deleted by its old owner, and a run that throws still releases.<br>• **Clock:** `now` is `controller.scheduledTime`. A duplicate delivery of one tick shares it and is skipped. A crashed run's lock expires at +14 min, before the next tick at +15. A scheduled invocation has at most 15 minutes of wall time, and on Workers Free 10 ms of CPU, so a run lasts seconds. **Residual:** a run still alive at +14 min (possible only on the paid plan, with a stalled upstream) loses its lock to the next tick, and pages it has sent but not yet batched could be sent again. Recorded in accepted-risks rather than re-checking the lock before every page.<br>`withCronLock` also wraps the receipts check, so it is not run twice either. With the `last_digest_date` gate (Task 9) as the per-digest idempotency key, this closes A5. The 500-row batches that issue #17 lists already exist (Task 9's `listRegistrations` pages), so no new code is needed for them. |
| D4  | Receipts | `push_tickets(ticket_id TEXT PRIMARY KEY, install_id TEXT NOT NULL, created_at TEXT NOT NULL)` plus an index on `created_at`, added to `0001_init.sql`, which is still edited in place before the first deploy.<br>• **Storing:** `runScheduled` adds `INSERT OR IGNORE` for each `ok` outcome to its page batch, except for installs found unregistered in that run. `created_at` is `now.toISOString()`, the same format as `registrations.updated_at`, so the guard below can compare strings.<br>• **Checking:** `checkReceipts(env, now, fetchImpl)` runs first in each locked cron. It reads up to `RECEIPT_BATCH = 1000` tickets with `created_at <= now − 15 min`, oldest first, and makes one `getReceipts` POST, aborted after 10 s. Then one `db.batch`:<br>  – `ok` → delete the ticket;<br>  – `DeviceNotRegistered` → delete the registration and its `place_state` **only if `updated_at <= ticket.created_at`** (a PUT after the push means the app re-registered, perhaps with a new token), then delete the ticket. Each one logs `push_receipt_unregistered { id: idTag }`;<br>  – any other error → log `push_receipt_error { error }` and delete the ticket;<br>  – absent → keep it, unless older than 24 h. Then it is deleted, and logged once as `push_receipts_missing { count }`.<br>• **Failures:** a request failure, or a 200 whose body carries request-level `errors` instead of `data` (such as `PUSH_TOO_MANY_RECEIPTS`), logs `push_receipts_failed { status \| reason }` (`reason: 'errors'` for the latter) and keeps the tickets for the next tick, but tickets older than 24 h are still purged. A throw inside `checkReceipts` is caught and logged as `receipts_failed { name }`, so the scheduler still runs.<br>• **Cost and capacity:** one `getReceipts` request and two D1 calls (a select and a batch) per tick. Capacity is 1,000 receipts per 15 minutes, 96,000 a day. A 07:30 spike of 5,000 digests drains in 5 ticks, well inside the 24 hours. `push_fail` is counted per error code. |
| D5  | Remote config | **Schema:** `RemoteConfigSchema` in `@airtruth/aqi` (`src/config.ts`, exported from the barrel), a `z.object`, so unknown keys are stripped and a newer worker never breaks an older app:<br>  – `version: z.literal(1)`;<br>  – `minAppVersion`: `/^\d+\.\d+\.\d+$/`;<br>  – `dataPath`: `'direct' \| 'proxy'`;<br>  – `defaultMapEngine`: `'google' \| 'maplibre'`;<br>  – `maintenanceMessage`: string of 1–280 characters, or null;<br>  – `flags`: `z.record(z.string(), z.boolean())`.<br>• **Storage:** the `meta` key `config`, seeded by `0001_init.sql` with exactly `{"version":1,"minAppVersion":"1.0.0","dataPath":"direct","defaultMapEngine":"google","maintenanceMessage":null,"flags":{}}`.<br>• **`GET /v1/config`:** reads the row, parses and validates it, and serves **the stored text byte for byte**. It answers with `c.body(text, 200, …)` and the headers `Content-Type: application/json; charset=utf-8`, `X-Config-Signature: <base64url Ed25519 signature of the body bytes>` and `Cache-Control: public, max-age=3600`. A hand edit made with `wrangler d1 execute` is served exactly as written.<br>• **Key:** `CONFIG_SIGNING_KEY` is PKCS8 in standard base64. It is imported once per isolate (memoised on the key string).<br>• **Failures:** a missing row, invalid JSON or a schema failure → `503 { error: 'config unavailable' }` with `no-store`, logged `config_invalid`. A missing or unparseable key → the same 503, logged `config_key_missing` or `config_key_invalid` with no key material. The app keeps its last good config (Task 11b), so serving nothing beats serving an unsigned or invalid body.<br>• **Not covered:** no signed timestamp, so a replayed old config is not detected. That needs a TLS man-in-the-middle, and is out of 1.0's threat model. |
| D6  | Key tooling and the app's key | Two files, because one file cannot be both a Node entry point and a module that workerd tests import (an is-main check needs `process` and `node:url`, which workerd lacks without `nodejs_compat`, and `import.meta.main` arrived only in Node 24.2):<br>  – `worker/scripts/config-key.ts`: `generateConfigKey(): Promise<{ privateKey: string; publicKey: string }>`, WebCrypto only, no Node imports. `privateKey` is PKCS8 in standard base64, for `wrangler secret put CONFIG_SIGNING_KEY`; `publicKey` is the raw 32 bytes in base64url, for the app. `worker/tsconfig.json` adds `scripts/config-key.ts` to `include`, and tests import it, so the format is proven against the route's import format;<br>  – `worker/scripts/gen-config-key.mjs`: the Node entry, `node worker/scripts/gen-config-key.mjs` (P5). It imports `./config-key.ts` (the `.ts` extension is mandatory under type stripping) and prints both keys, labelled. `eslint.config.js` gives `worker/scripts/*.mjs` Node globals.<br>Type stripping does not transform enums, runtime namespaces or parameter properties, so `config-key.ts` uses none. The master plan's `scripts/gen-config-key.ts` moves under `worker/`, the only workspace that uses it.<br>**The app's key (owner decision, 25 October): in this PR, once #61 merges.** PR #61 uses `app/app.json`, so the key goes in `expo.extra.configPublicKey` (Task 8 below). The owner runs the script on their own machine, keeps the private key for `wrangler secret put` at Task 22, and hands over only the public key; the private key never passes through a session or the repo. **Moved to Task 11b:** signature checking in the app. React Native's Hermes has no `crypto.subtle`, so Task 11b verifies with a JS Ed25519 library (for example `@noble/ed25519`) over the raw response bytes. The master plan's Task 11b text is updated to say so. |
| D7  | Feed proxy | `GET /v1/feeds/latest` refreshes when due (as `/v1/aqi` does), then answers `{"generatedAt":"<ISO of refreshedAt>","stations":[…]}`.<br>• **Building:** the body is built by **string concatenation of the five cached rows**, without parsing: each row is a JSON array written by `refreshFeeds`, so its inner text is spliced in. Empty arrays and missing rows are skipped, so the result is always valid JSON. Parsing 1,500 stations would cost the CPU that Free does not have (accepted-risks, Task 7 D9). A row that does not start with `[` and end with `]` is skipped and logged as `feed_row_corrupt { provider }`.<br>• **Response:** `c.body(text, 200, …)` with `Content-Type: application/json; charset=utf-8`.<br>• **CPU:** a request that finds the cache due runs `refreshFeeds`, the exact case the Workers Free CPU row in accepted-risks flags. So proxy mode is viable on Free only if Task 22 step 0 shows the refresh fits; otherwise the paid plan (spec §11).<br>• **Errors:** `refreshedAt === null` (never fetched) → `502 { error: 'upstream' }` with `no-store`.<br>• **Caching:** `Cache-Control: public, max-age=300, stale-while-revalidate=600` (A1). No edge cache exists on `workers.dev` (P3), so only clients and any HTTP cache in between keep it.<br>• **Shape:** the stations are the stored, already validated `Station` objects. Task 11b's proxy path parses them with `FeedSchema`, exactly like the direct path. **Note, 26 October 2026 (Task 11b, P7):** that last sentence was wrong. The body has no `provider` or `generated_at`, so `FeedSchema` rejects it. The app parses it with `ProxyFeedSchema` and `parseProxyFeed` from `@airtruth/aqi`, which check each station as `parseFeed` does, and a worker feeds test pins that. |
| D8  | Health | `GET /v1/health` reads `feeds_state` through `readFeedsState(db)`, which `oaq.ts` now exports (its existing private `readState`, validated by `FeedsStateSchema`), so health never re-derives the shape; and `cron_last_run` through `getMeta`. Two D1 reads on a 5-minute poll.<br>• `runScheduled` writes `cron_last_run` (unix seconds) at the end of each completed run.<br>• **200:** `{ ok: true, d1: 'ok', lastFeedAgeSec, lastCronAgeSec }`.<br>• **503:** `ok: false` when D1 throws (`d1: 'error'`, ages null), when either age is over 1,800 s, or when either is unknown (never fetched or never run).<br>• `Cache-Control: no-store`.<br>Right after a deploy, health reads 503 until the first tick, at most 15 minutes. That is honest, and Task 24's monitor (5-minute checks) will be set to alert after 2 failures. |
| D9  | Rate limits | `rateLimit(binding: 'RL_ALERTS' \| 'RL_READ')` is Hono middleware keyed by `CF-Connecting-IP`, or the literal `unknown` when the header is absent.<br>• **Limits:** `RL_ALERTS` (namespace `"1001"`) allows 60 per 60 s on `/v1/alerts/*`. `RL_READ` (namespace `"1002"`) allows 300 per 60 s on `/v1/session`, `/v1/aqi/*`, `/v1/feeds/*`, `/v1/config` and **`/v1/health`**. Health is added beyond the readiness row: a monitor polls every 5 minutes, far under 300, and the limit keeps D1 reads bounded.<br>• **Over the limit:** `429 { error: 'rate_limited' }` with `Retry-After: 60` and `no-store`, plus the `rate_limited` metric.<br>• **Missing binding:** it passes. P4 explains why, and a test asserts `wrangler.toml` binds both limiters.<br>• **Order:** the limiter runs before the route handler, so a limited request costs no D1 call. On `PUT` it also runs before `bodyLimit`.<br>• **Caveats:** limits are approximate (per location, eventually consistent), and Indian carriers' CGNAT puts many users behind one IP. The limits are abuse ceilings, and `docs/governance/cloudflare-rate-limits.md` records this, plus the WAF option once a custom domain exists. |
| D10 | Request metric | `app.use('*', …)` on the root app times each request and writes `request { route, status, durationMs }` after `next()`. Errors handled by `onError` are counted with status 500. It is the outermost middleware, so 429s are counted too. |
| D11 | Cron wiring | `createScheduled`:<br>• runs `withCronLock(env.DB, now, async () => { await checkReceipts(env, now, doFetch); await runScheduled(env, now, doFetch); })`, where `now = new Date(controller.scheduledTime)`;<br>• keeps the outer catch that logs `cron_failed { name }`.<br>`runScheduled`:<br>• logs `cron_run { registrations, digests, thresholdPushes, feedsFailed, durationMs }`;<br>• writes `cron_run` and the per-page metrics (D2);<br>• then sets `cron_last_run`.<br>`durationMs` is `Date.now()` at the end minus at the start: wall time including I/O, since Workers only advance the clock across I/O. |
| D12 | API docs and A6 | `docs/api/worker-v1.md` lists every route with method, auth, request, response, status codes and cache headers. It also covers:<br>• the config update procedure: put the `UPDATE meta SET value = '<json>' WHERE key = 'config'` statement in a `.sql` file, run `wrangler d1 execute airtruth --remote --file <it>`, then check that `curl -i …/v1/config` answers 200 (the worker validates on every read, so a bad edit shows as 503 at once, and the app keeps its last good config meanwhile);<br>• the metrics blob positions;<br>• the deprecation policy that closes A6. A breaking change ships as `/v2/`. `/v1/` keeps working for at least 6 months after the minimum supported app version moves past it. Deprecated routes send `Deprecation: @<unix seconds>` (RFC 9745) and `Sunset: <HTTP-date>` (RFC 8594). |

## Global Constraints

- `fetch`, `now` and D1 are parameters, and no test touches the network. Bindings (`METRICS`, `RL_ALERTS`, `RL_READ`) and the secret `CONFIG_SIGNING_KEY` come from `env`; tests pass fakes or leave them out (P4).
- Every log line is single-line JSON with an `event` field, through `log()` only. No install id appears except as `idTag`. No push token, signing key, signature, OAQ key, place name or coordinate appears in any log line or metric.
- **`CONFIG_SIGNING_KEY` and `OAQ_API_KEY` never reach the repo or the app** (CLAUDE.md). Tests generate keys at runtime, and no key material is committed, not even a test key.
- Every route stays under `/v1/` (`.claude/rules/worker.md`).
- TDD per CLAUDE.md: stubs first, so new tests fail on assertions. Use fast-check where an input range matters (the feed body splice, the config schema).
- Every commit leaves `pnpm check` green and ends with the `Co-Authored-By:` trailer of the model that wrote it. On Windows, pass messages as PowerShell `@'…'@` here-strings.
- PR title: `feat(worker): cron lock, batches, push receipts, remote config, feed proxy, health, logs, metrics`. The body says `Closes #17`.

## Review Focus

1. A `DeviceNotRegistered` receipt for a ticket sent before the user re-registered must not delete the registration. A PUT after the push sets `updated_at` past the ticket's `created_at`. Only the ticket goes; the registration and its `place_state` stay. Test in Task 3.
2. The same tick delivered twice: the second run sends nothing and logs `cron_skipped`. A lock left by a run that crashed 14 minutes ago is taken over. A run that throws releases its lock, so the next tick runs. Tests in Task 2.
3. Someone hand-edits the config row into broken JSON, a wrong shape or an unknown `dataPath`. `/v1/config` answers 503 `no-store` and never signs or serves an invalid body. The same goes for a missing or garbled `CONFIG_SIGNING_KEY`, which is logged without key material. Tests in Task 4.
4. The feed proxy with a provider whose row is `[]`, a provider never fetched, or all five present: the body is always valid JSON, with exactly the stored stations in provider order. This is a property over any mix of empty, missing and filled rows. Test in Task 5.
5. `/v1/alerts/<installId>` and a throwing `METRICS` binding: no metric carries the id or the path (the route is `alerts`). A binding whose `writeDataPoint` throws never fails the request or the cron. Tests in Tasks 1 and 6.

## File structure

```
worker/src/log.ts            log() — the only console user in worker/src
worker/src/metrics.ts        MetricName, MetricDims, metric(), routeLabel()
worker/src/lock.ts           CRON_LOCK_TTL_SECONDS, withCronLock()
worker/src/receipts.ts       EXPO_RECEIPTS_URL, ticketStatement(), checkReceipts()
worker/src/config.ts         CONFIG_KEY, readConfigBody(), signConfig()
worker/src/feeds.ts          feedsLatestBody()
worker/src/health.ts         healthReport()
worker/src/ratelimit.ts      rateLimit()
worker/scripts/config-key.ts    generateConfigKey() (tests import it)
worker/scripts/gen-config-key.mjs  Node entry that prints the pair
packages/aqi/src/config.ts   RemoteConfigSchema, RemoteConfig
worker/src/{index,scheduler,push,oaq,session,db,env}.ts, worker/migrations/0001_init.sql,
worker/wrangler.toml, worker/tsconfig.json, eslint.config.js, scripts/lint-smoke.mjs
docs/api/worker-v1.md        docs/governance/cloudflare-rate-limits.md   (Task 7)
```

---

### Task 1: `log`, `metrics`, the lint rule and the bindings

**Files:**
- Create: `worker/src/log.ts`, `worker/src/metrics.ts`, `worker/test/metrics.test.ts`
- Modify:
  - `worker/src/{index,oaq,push,scheduler,session,db}.ts`: drop the local `log` copies and the two raw `console.log` calls;
  - `worker/src/env.ts`: `METRICS?: AnalyticsEngineDataset; RL_ALERTS?: RateLimit; RL_READ?: RateLimit; CONFIG_SIGNING_KEY?: string`;
  - `worker/wrangler.toml`: `[observability] enabled = true`, the `METRICS` dataset `airtruth`, and `RL_ALERTS` and `RL_READ` per D9;
  - `worker/src/oaq.ts`: `feed_ok` and `feed_fail` per D2;
  - `eslint.config.js` and `scripts/lint-smoke.mjs`.

**Interfaces:**
- Produces:
  - `log(event: string, fields?: Record<string, unknown>): void` (D1);
  - `type MetricName = 'cron_run' | 'digest_sent' | 'threshold_sent' | 'feed_ok' | 'feed_fail' | 'push_fail' | 'request' | 'rate_limited'`;
  - `interface MetricDims { route?: string; status?: string; provider?: string; reason?: string }`;
  - `metric(env: Pick<Env, 'METRICS'>, name: MetricName, dims?: MetricDims, value?: number, durationMs?: number): void`;
  - `routeLabel(path: string): 'session' | 'aqi' | 'alerts' | 'feeds' | 'config' | 'health' | 'other'`.
  - `fixtures.ts` gains `metricsSpy()`, which returns `{ binding: AnalyticsEngineDataset; points: AnalyticsEngineDataPoint[] }`.

- [ ] **Step 1: Stub** `log` as a no-op, and `metric` and `routeLabel` as a no-op and `'other'`.
- [ ] **Step 2: Write the failing tests:**
  - `'log writes one JSON line with the event and fields'`: `log('x', { a: 1 })` gives exactly `'{"event":"x","a":1}'`.
  - `'metric writes name as index, fixed blob positions and doubles'`: `metric({ METRICS }, 'feed_fail', { provider: 'cpcb', reason: 'timeout' })` gives `{ indexes: ['feed_fail'], blobs: ['', '', 'cpcb', 'timeout'], doubles: [1, 0] }`.
  - `'metric is a no-op without the binding and swallows a throwing one'` (Review Focus 5).
  - `'routeLabel maps every v1 route and never returns the path'`: `/v1/alerts/abc123…` gives `alerts`; `/v1/aqi/cpcb/103` gives `aqi`; `/v1/feeds/latest` gives `feeds`; `/v2/x` and `/` give `other`. Property: for any string, the result is one of the seven labels.
  - `'a refresh round writes feed_ok for each provider that succeeded and feed_fail with its reason'` (in `oaq.test.ts`, using `metricsSpy`).
  - `'wrangler.toml binds METRICS, RL_ALERTS and RL_READ'`: `env.METRICS.writeDataPoint` and `env.RL_ALERTS.limit` are functions (P4).
  - `scripts/lint-smoke.mjs` case: `worker/src/Smoke.ts` with `console.log('hi')` gives `no-console: 1`; `worker/src/log.ts` with the same line gives none.
- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/metrics.test.ts test/oaq.test.ts`, then `pnpm lint:smoke`. Expected: assertion failures, and the smoke case fails.
- [ ] **Step 4: Implement** per D1 and D2. Replace every module's local `log` with the import. The ESLint blocks are `files: ['worker/src/**/*.ts'], ignores: ['worker/src/log.ts'], rules: { 'no-console': 'error' }` and `files: ['worker/scripts/*.mjs'], languageOptions: { globals: { ...globals.node } }`.
- [ ] **Step 5: Verify.** Worker tests (existing log assertions unchanged, since the format is identical), `pnpm lint:smoke` and `pnpm check`. Commit `feat(worker): one log writer, Analytics Engine metrics and the platform bindings`.

---

### Task 2: the cron lock and the run's own metrics

**Files:**
- Create: `worker/src/lock.ts`, `worker/test/lock.test.ts`
- Modify: `worker/src/index.ts` (`createScheduled`, D11), `worker/src/scheduler.ts` (`durationMs`, metrics, `cron_last_run`), `worker/test/run-scheduled.test.ts`

**Interfaces:**
- Consumes: `getMeta`/`setMeta` (Task 6), `log`, `metric` (Task 1).
- Produces:
  - `CRON_LOCK_KEY = 'cron_lock'`;
  - `CRON_LOCK_TTL_SECONDS = 840`;
  - `withCronLock(db: D1Database, now: Date, fn: () => Promise<void>, ttlSeconds?: number): Promise<'ran' | 'skipped'>`;
  - `CRON_LAST_RUN_KEY = 'cron_last_run'` (exported from `scheduler.ts`, read by Task 5's health).

- [ ] **Step 1: Stub** `withCronLock` to run `fn` and return `'ran'` with no lock.
- [ ] **Step 2: Write the failing tests:**
  - `'a second run while the lock is live is skipped and logs cron_skipped'`: an outer `withCronLock` whose `fn` calls `withCronLock` at the same `now` gives `'skipped'`, with the inner `fn` never called (Review Focus 2).
  - `'a lock past its expiry is taken over'`: seed `cron_lock` with an expiry 1 s before `now`. The result is `'ran'`.
  - `'the lock is released after the run, and after a throw'`: after a resolved `fn`, `cron_lock` is gone. After a rejecting `fn`, `withCronLock` rejects, the row is gone, and the next call runs.
  - `'an old owner never deletes a lock taken over from it'`: run A's lock expires mid-run and B takes it. A's release leaves B's row in place.
  - `'scheduled() twice with the same scheduledTime sends once'` (in `run-scheduled.test.ts`): fire two `scheduled()` calls at the same `scheduledTime` without awaiting either, then wait on both contexts. Expo saw exactly the first run's messages, and `cron_skipped` was logged once.
  - `'runScheduled sets cron_last_run and logs durationMs'`: `cron_last_run` equals `now` in unix seconds, and `cron_run` has a numeric `durationMs`.
  - `'a run writes cron_run, digest_sent and threshold_sent metrics with counts'`: the existing fixture run, through `metricsSpy`, writes `digest_sent` with value 1 and `threshold_sent` with value 1.
- [ ] **Step 3: Run to verify failure.** Expected: `'skipped'` and row assertions fail, and the duplicate run sends twice.
- [ ] **Step 4: Implement** per D3 and D11. `crypto.randomUUID()` is the owner token.
- [ ] **Step 5: Verify, then commit** `feat(worker): cron lock, run duration and cron metrics`.

---

### Task 3: push receipts

**Files:**
- Create: `worker/src/receipts.ts`, `worker/test/receipts.test.ts`
- Modify:
  - `worker/migrations/0001_init.sql`: `push_tickets` and its index;
  - `worker/src/scheduler.ts`: ticket rows in the page batch, and the `push_fail` metric;
  - `worker/src/index.ts`: `checkReceipts` inside the lock;
  - `worker/test/fixtures.ts`: `expoServer` also answers `getReceipts` from a `receiptFor(id)` callback;
  - `worker/test/run-scheduled.test.ts`.

**Interfaces:**
- Consumes: `PushOutcome` (Task 9), `registrationDeleteStatements` pattern (Task 9), `idTag`, `log`, `metric`.
- Produces:
  - `EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts'`;
  - `RECEIPT_DELAY_SECONDS = 900`, `RECEIPT_MAX_AGE_SECONDS = 86_400`, `RECEIPT_BATCH = 1000`, `RECEIPT_TIMEOUT_MS = 10_000`;
  - `ticketStatement(db, ticketId: string, installId: string, createdAt: Date): D1PreparedStatement` (`INSERT OR IGNORE`);
  - `checkReceipts(env: Env, now: Date, fetchImpl?: typeof fetch): Promise<{ checked: number; failed: number; unregistered: number }>` (D4).

- [ ] **Step 1: Stub** `checkReceipts` to return zeros without fetching. `ticketStatement` is real SQL, because the schema change is part of this step.
- [ ] **Step 2: Write the failing tests:**
  - `'runScheduled stores one ticket per accepted push, none for failed or unregistered ones'`.
  - `'tickets younger than 15 minutes are not checked'`: no `getReceipts` request.
  - `'ok receipts delete their tickets'`.
  - `'a DeviceNotRegistered receipt deletes the registration, its place_state and the ticket, and counts push_fail'`, with `push_fail` carrying `reason: 'DeviceNotRegistered'`, the same reason the send path uses for an unregistered ticket.
  - `'a 200 with request-level errors keeps the tickets and logs push_receipts_failed'`.
  - `'a DeviceNotRegistered receipt does not delete a registration updated after the push'`: PUT at `created_at + 1 min`. The ticket is gone, and the registration and `place_state` remain (Review Focus 1).
  - `'another receipt error is logged by code and its ticket deleted'`.
  - `'a ticket with no receipt is kept until 24 hours, then purged and counted'`.
  - `'a failed getReceipts request keeps the tickets for the next tick'` (500 and thrown fetch). Tickets older than 24 h are still purged.
  - `'at most 1000 ids per request, oldest first'`: with 1,001 due tickets, the request has 1,000 ids and the newest one is left.
  - `'a throwing checkReceipts does not stop the scheduler'` (through `scheduled()`): `receipts_failed` is logged and the digest is still sent.
  - `'logs carry no ticket id, token or install id'`.
- [ ] **Step 3: Run to verify failure.** Expected: ticket counts are 0 and the row assertions fail.
- [ ] **Step 4: Implement** per D4. The re-register guard is `DELETE FROM place_state WHERE install_id IN (SELECT install_id FROM registrations WHERE install_id = ? AND updated_at <= ?)`, followed by the matching `DELETE FROM registrations … AND updated_at <= ?`, both bound to the ticket's `created_at`.
- [ ] **Step 5: Verify, then commit** `feat(worker): push receipts with DeviceNotRegistered cleanup`.

---

### Task 4: signed remote config

**Files:**
- Create: `packages/aqi/src/config.ts`, `packages/aqi/test/config.test.ts`, `worker/src/config.ts`, `worker/scripts/config-key.ts`, `worker/scripts/gen-config-key.mjs`, `worker/test/config.test.ts`
- Modify: `packages/aqi/src/index.ts` (export), `worker/migrations/0001_init.sql` (seed row), `worker/src/index.ts` (route), `worker/tsconfig.json` (`include` adds `scripts/config-key.ts`), `eslint.config.js` (Node globals for `worker/scripts/*.mjs`)

**Interfaces:**
- Produces:
  - `@airtruth/aqi`: `RemoteConfigSchema`, `type RemoteConfig = z.infer<typeof RemoteConfigSchema>` (D5);
  - `worker/src/config.ts`:
    - `CONFIG_KEY = 'config'`;
    - `readConfigBody(db): Promise<string | null>` (the stored text when it validates, otherwise `null` with `config_invalid` logged);
    - `signConfig(body: string, pkcs8Base64: string): Promise<string>` (base64url signature; throws `ConfigKeyError` on a bad key);
  - `worker/scripts/config-key.ts`: `generateConfigKey(): Promise<{ privateKey: string; publicKey: string }>` (D6).

- [ ] **Step 1: Stub** the schema as `z.any()`, `readConfigBody` → `null`, `signConfig` → `''`, and `generateConfigKey` → empty strings.
- [ ] **Step 2: Write the failing tests:**
  - aqi:
    - `'RemoteConfigSchema accepts the seeded default'`;
    - `'rejects a wrong version, a bad minAppVersion, an unknown dataPath or map engine, and a 281-character message'`;
    - `'strips unknown keys'`.
  - Property: any valid config survives `parse(JSON.parse(JSON.stringify(c)))` unchanged.
  - Worker (each test generates its key pair with `generateConfigKey()`; there are no committed keys):
    - `'GET /v1/config serves the seeded default byte for byte with a signature that verifies'`: import `publicKey` raw into WebCrypto, then `verify('Ed25519', …, body)` is true. `Cache-Control` is `public, max-age=3600` and `Content-Type` is `application/json; charset=utf-8`.
    - `'a signature from a different key fails verification'`.
    - `'one changed byte in the body fails verification'`.
    - `'a hand-edited row is served exactly as stored'`: a row with extra whitespace is served with that same whitespace, and the signature still verifies.
    - `'an invalid row is 503 no-store and is never signed'`. Covers broken JSON, `dataPath: 'cdn'` and a missing row (Review Focus 3).
    - `'a missing or garbled CONFIG_SIGNING_KEY is 503 no-store and logs no key material'`.
    - `'generateConfigKey makes a key pair in the formats the route and the app use'`: 64 base64 characters for the 48-byte PKCS8, 43 base64url characters for the public key.
  - Manual check in Step 5: `node worker/scripts/gen-config-key.mjs` prints both keys, labelled (do not paste its output anywhere).
- [ ] **Step 3: Run to verify failure.**
- [ ] **Step 4: Implement** per D5 and D6. base64url is `btoa` plus the `+/=` replacements, as in Task 8's bearer secret.
- [ ] **Step 5: Verify, then commit** `feat(worker): Ed25519-signed remote config`.

---

### Task 5: feed proxy and health

**Files:**
- Create: `worker/src/feeds.ts`, `worker/src/health.ts`, `worker/test/feeds.test.ts`, `worker/test/health.test.ts`
- Modify: `worker/src/index.ts` (two routes), `worker/src/oaq.ts` (export `readFeedsState`)

**Interfaces:**
- Consumes: `refreshFeeds`, `PROVIDERS`, the `feed:{provider}` rows (Task 7); `readFeedsState(db): Promise<FeedsState | null>`, newly exported from `oaq.ts`; `CRON_LAST_RUN_KEY` (Task 2).
- Produces:
  - `FEEDS_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=600'`;
  - `feedsLatestBody(db: D1Database): Promise<string | null>` (`null` when `refreshedAt` is null, D7);
  - `HEALTH_MAX_AGE_SECONDS = 1800`;
  - `healthReport(db, now): Promise<{ status: 200 | 503; body: { ok: boolean; d1: 'ok' | 'error'; lastFeedAgeSec: number | null; lastCronAgeSec: number | null } }>` (D8).

- [ ] **Step 1: Stub** both to return `null` and a 200 with nulls.
- [ ] **Step 2: Write the failing tests:**
  - `'GET /v1/feeds/latest returns generatedAt and every cached station, with the A1 cache header and a JSON content type'`: after Task 7's `allOk` refresh, `JSON.parse(body).stations` deep-equals `fetchAllStations(...).stations`.
  - `'within 15 minutes the feed is served from the cache, without refetching'`: the second call makes no OAQ fetch.
  - Property (Review Focus 4): for any assignment of each provider to missing, `[]` or 1–3 stations, the body parses and the stations equal the stored ones in `PROVIDERS` order.
  - `'never fetched is 502 no-store'`.
  - `'a corrupt row is skipped and logged'`.
  - `'GET /v1/health is 200 with both ages when feeds and cron are fresh'`.
  - `'health is 503 when the last cron is 31 minutes old'`.
  - `'health is 503 when the feeds are 31 minutes old'`.
  - `'health is 503 when the cron has never run'`.
  - `'health is 503 with d1: error when D1 throws'`: the env's `DB` is a Proxy that throws.
  - `'health is no-store'`.
- [ ] **Step 3: Run to verify failure.**
- [ ] **Step 4: Implement** per D7 and D8. Health reads `readFeedsState` and `getMeta(db, CRON_LAST_RUN_KEY)`.
- [ ] **Step 5: Verify, then commit** `feat(worker): feed proxy endpoint and health check`.

---

### Task 6: rate limits and the request metric

**Files:**
- Create: `worker/src/ratelimit.ts`, `worker/test/ratelimit.test.ts`
- Modify: `worker/src/index.ts` (middleware on each route, the request metric on the root app)

**Interfaces:**
- Consumes: `metric`, `routeLabel` (Task 1).
- Produces:
  - `rateLimit(binding: 'RL_ALERTS' | 'RL_READ'): MiddlewareHandler<{ Bindings: Env }>`;
  - `RETRY_AFTER_SECONDS = 60`;
  - `fixtures.ts` gains `fakeLimiter(limit: number)`, a `RateLimit` that counts per key in memory.

- [ ] **Step 1: Stub** `rateLimit` as pass-through.
- [ ] **Step 2: Write the failing tests:**
  - `'the 61st /v1/alerts request in a minute from one IP is 429 with Retry-After: 60 and no-store'`: run 60 DELETEs with no bearer (each 401), then the 61st gives `{ error: 'rate_limited' }`.
  - `'a request under the limit passes'`.
  - `'another IP has its own bucket; requests without CF-Connecting-IP share the unknown bucket'`.
  - `'the alerts and read limits are separate'`: exhausting `RL_READ` leaves `/v1/alerts` working.
  - `'every read route is limited'`: one 429 each from `/v1/session`, `/v1/aqi/cpcb/103`, `/v1/feeds/latest`, `/v1/config` and `/v1/health` once `RL_READ` is exhausted.
  - `'a limited request makes no D1 call'`: `DB` is a Proxy that throws, and the response is still 429.
  - `'a 429 writes rate_limited and request metrics with the route label only'` (Review Focus 5): the points contain no install id and no `/`.
  - `'a request is counted with its status and a duration'`, including a route that throws, which is counted with status 500 (D10).
  - `'a throwing METRICS binding does not fail the request'`.
- [ ] **Step 3: Run to verify failure.**
- [ ] **Step 4: Implement** per D9 and D10. The limiter goes first on each route. On `PUT /alerts/:installId` it comes before `bodyLimit`.
- [ ] **Step 5: Verify, then commit** `feat(worker): per-IP rate limits and request metrics`.

---

### Task 7: docs, sync and the local smoke run

**Files:**
- Create: `docs/api/worker-v1.md` (D12), `docs/governance/cloudflare-rate-limits.md` (D9)
- Modify:
  - `worker/README.md`: routes, the secrets list with `CONFIG_SIGNING_KEY` and how to make it, and local commands;
  - `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`:
    - Task 9b Interfaces: D1's no-`ts` rule, D3's `withCronLock` signature, D6's script path, D7's splice;
    - Task 11b: verification without `crypto.subtle`, and the public key's home;
    - Task 24: the health monitor alerts after 2 failures;
  - `docs/superpowers/specs/2026-10-22-airtruth-design.md` §11: one bullet each for config, the feed proxy, health and rate limits;
  - `docs/governance/accepted-risks.md`: remove the "no cron lock" row; close A6; add rows for D2's `request` volume against Free's 100,000 points (including the 429 doubling), D3's lost-lock residual, and A3's remainder (signature checking in the app → Task 11b); note on the D11 digest-timing row that receipts and health now surface misses;
  - `docs/tech/2026-10-22-airtruth-production-readiness.md`: A1's "edge-cached feed" becomes "client-cached feed (`max-age=300, stale-while-revalidate=600`); `workers.dev` has no edge cache";
  - `docs/tech/2026-10-22-airtruth-1.0-technology.md`: the `meta` keys `config`, `cron_lock`, `cron_last_run`, and the `push_tickets` table.

- [ ] **Step 1: Write the docs** above. `docs/api/worker-v1.md` is checked against the routes in `index.ts`, one row per route.
- [ ] **Step 2: Local smoke run.**
  1. Delete `worker/.wrangler/state`, then run `wrangler d1 migrations apply DB --local`.
  2. Put a key from `node worker/scripts/gen-config-key.mjs` in `worker/.dev.vars` (gitignored).
  3. Run `pnpm exec wrangler dev --test-scheduled`.
  4. `curl -i` `/v1/health` (503 before the first cron), `/__scheduled?cron=*/15+*+*+*+*`, then `/v1/health` (200), `/v1/config` (verify the signature with the public key in a one-line Node script), and `/v1/feeds/latest` (real OAQ, about 1,500 stations).

  Then stop workerd and delete `.dev.vars` and the state.
- [ ] **Step 3: Verify** with `pnpm check`. Run `git grep -n "console\." worker/src`, which may match only `log.ts`, and `git grep -nE "PRIVATE|BEGIN|MC4CAQ"`, which must find no key material.
- [ ] **Step 4: Commit** `docs: worker v1 API, rate limits, and Task 9b plan and spec sync`.

---

### Task 8: the app's config public key (after #61 merges)

**Blocked on:** PR #61 merged, and the owner's public key (D6). Tasks 1–7 can be reviewed in the PR meanwhile; it is merged only after this task.

**Files:**
- Modify: `app/app.json` (`expo.extra.configPublicKey`)
- Test: `app/__tests__/config-key.test.ts`

- [ ] **Step 1: Merge `origin/main`** into the branch once #61 is in, and run `pnpm install --frozen-lockfile`.
- [ ] **Step 2: Write the failing test** `'app.json carries the config public key as 43 base64url characters'`: `require('../app.json').expo.extra.configPublicKey` matches `/^[A-Za-z0-9_-]{43}$/`.
- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/app test`. Expected: the value is undefined.
- [ ] **Step 4: Add the owner's public key** to `app.json`. Never a private key: it is 64 standard-base64 characters starting `MC4CAQ`, and Step 5's grep catches it.
- [ ] **Step 5: Verify** with `pnpm check` and `git grep -n MC4CAQ` (no match). Commit `feat(app): ship the remote config public key`.
