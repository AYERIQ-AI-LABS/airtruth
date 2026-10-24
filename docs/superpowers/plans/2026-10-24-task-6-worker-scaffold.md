# Task 6: Worker scaffold and `GET /v1/session` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up `worker/` as the `@airtruth/worker` workspace (Hono + D1, tested in the Workers runtime), with the D1 schema, the `meta` helpers and a cached, failure-safe OAQ handshake served at `GET /v1/session`.

**Architecture:** Three small modules, each with its I/O passed in. `db.ts` reads and writes the `meta` key-value table. `session.ts` owns the handshake: it caches the session in `meta`, refreshes it 30 minutes before `Expires`, backs off 60 s after a failure, and never puts the key anywhere but the handshake URL. `index.ts` is a `createApp({ fetch, now })` factory that mounts a `/v1` sub-app, so the route tests inject a fake OAQ and a fixed clock. Tests run inside workerd through `@cloudflare/vitest-plugin`, against a real local D1 built from `migrations/`.

**Tech Stack:** TypeScript 5.9 strict, Hono 4.13, zod 4.6, wrangler 4.152, `@cloudflare/vitest-plugin` 1.4.7, `@cloudflare/workers-types` 5.20261023 (the newest build pnpm's one-day release-age policy allowed), Vitest 5.0.5 (the same major as `packages/aqi`).

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §11 (handshake proxy), §17 (key handling); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 6 (interfaces, as merged in PR #57), § Task 11 (the app's `getSignature` consumes this route); `docs/tech/2026-10-22-airtruth-production-readiness.md` A6; issue #7 (acceptance criteria). Readiness ids: A6 (the `/v1` half; the deprecation policy is Task 9b).

## Probe findings that shaped this plan

Baseline: `main` at `4db4498`, 221 tests green. Branch `feat/worker-scaffold`, worktree `.claude/worktrees/worker-scaffold`. Probes ran on 24 October in a scratch project and in this worktree; nothing from them is committed.

1. **P1: `@cloudflare/vitest-pool-workers` is deprecated.** Its README says it "has been renamed to `@cloudflare/vitest-plugin`" and will get no updates. The successor, `@cloudflare/vitest-plugin` 1.4.7 (22 October), peers on `vitest ^4.1.0 || ^5.0.0`. So the vitest 4 pin that PR #57 wrote into the master plan is not needed.
2. **P2: the toolchain works on this Windows machine.** A scratch worker with Hono, Vitest 5.0.5 and the plugin passed a route test and a D1 query. `readD1Migrations` (package root) plus `applyD1Migrations` (`cloudflare:test`) in a setup file applied a multi-line `CREATE TABLE`. `app.request('/session')` on a `/v1`-mounted sub-app returned 404.
3. **P3: D1 storage is isolated per test file, not per test.** A row inserted in one test was visible to the next test in the same file, but not in another file. Tests that need an empty `meta` must clear it in `beforeEach`.
4. **P4: `wrangler types --include-env=false` writes a 625 KB file.** `@cloudflare/workers-types` 5.20261024.1 (current, not deprecated) typechecks the same code, including `cloudflare:workers` and a `Cloudflare.Env` augmentation, with no generated file.
5. **P5: pnpm 12 fails the install on blocked build scripts, and holds back packages under a day old.** `pnpm install` stopped with `ERR_PNPM_IGNORED_BUILDS` for `esbuild@0.28.2` and `workerd@1.20261019.1`. Adding `allowBuilds: { esbuild: true, workerd: true }` to `pnpm-workspace.yaml` made it pass. `pnpm audit --prod --audit-level=high` with `hono` and `zod` added: no known vulnerabilities. pnpm 12's default one-day `minimumReleaseAge` rejects `@cloudflare/workers-types@5.20261024.1` (published 24 October), and `pnpm install` then quietly appends a `minimumReleaseAgeExclude` entry to `pnpm-workspace.yaml`. A floor of `^5.20261019.1` (the bundled workerd's date) lets pnpm pick the newest build that passes the policy.
6. **P6: the live keyless handshake** returns `{"baseUrl":"https://oaq.notf.in/v1/","signature":"URLPrefix=aHR0cHM6Ly9vYXEubm90Zi5pbi92MS8=&Expires=1792912318&KeyName=prod-key-1&Signature=niWUxWyCtO3PIEAx5TqjAuCA8sE="}`. `Expires` is Unix seconds, 24 hours ahead.

## Decisions (need owner sign-off before Task 1 starts)

| #   | Question | Recommended |
| --- | -------- | ----------- |
| D1  | Test integration | `@cloudflare/vitest-plugin` ^1.4.7 with `vitest` ^5.0.5, matching `packages/aqi`; no vitest pin (P1). This supersedes the master plan's pool-workers and vitest 4 pin, which this PR updates. |
| D2  | Runtime types | `@cloudflare/workers-types` in `tsconfig` `types`, not a committed `wrangler types` file (P4). The 625 KB file would bloat the repo and CodeQL scans, and Dependabot updates the package anyway. The hand-written `Env` in `src/env.ts` stays the one source of truth for bindings. This drops the `.prettierignore` change the master plan listed. |
| D3  | pnpm build scripts | `allowBuilds` for `esbuild` and `workerd` in `pnpm-workspace.yaml` (P5). Both are Cloudflare's or esbuild's own platform-binary installers. |
| D4  | Injecting `fetch` and the clock into the route | `createApp(deps: { fetch?: typeof fetch; now?: () => Date } = {})` returns the Hono app, and `export default createApp()`. This is a factory because the route has real I/O to inject (CLAUDE.md allows one in that case). Call the injected fetch through a local `const`, never as `deps.fetch(...)`: in workerd, calling `fetch` as a method of another object throws "Illegal invocation". |
| D5  | A handshake whose `Expires` is already inside the refresh margin | It counts as a failure (reason `expires_too_soon`), with the same backoff. Otherwise a skewed OAQ clock would make every request re-handshake. |
| D6  | Logging before Task 9b's `log.ts` exists | One inline `console.log(JSON.stringify({ event, ...fields }))` per event: `session_refreshed` `{ expiresAt }`, `session_handshake_failed` `{ reason, status? }`, `unhandled_error` `{ name }`. Fields never include a URL, an error `message` or the key. 9b swaps these for `log()`. |
| D7  | Corrupt `meta.session` row (for example, a hand-run `d1 execute`) | It is treated as missing: it is re-validated with zod on every read, then a fresh handshake overwrites it. |
| D8  | A6 | Task 6 closes the `/v1` half. The deprecation policy is recorded in `docs/governance/accepted-risks.md` as open until Task 9b. |

## Global Constraints

- Every route lives under the `/v1` sub-app; nothing is unversioned (master plan Global Constraints, A6).
- `OAQ_API_KEY` appears only in the handshake URL. It is never in a response, header, log line, `meta` row or error message (CLAUDE.md hard rule).
- Logs are single-line JSON with an `event` field (`.claude/rules/worker.md`).
- `fetch`, `now` and the D1 handle are parameters; tests never touch the network.
- TDD per CLAUDE.md: each task first adds stubs that return the wrong value, so the new tests fail on an assertion, never on an import error.
- Every commit leaves `pnpm check` green and ends with a `Co-Authored-By:` trailer naming the Claude model that wrote it. Never copy it from an earlier commit. On Windows, pass messages as PowerShell `@'…'@` here-strings (CLAUDE.local.md).
- Fixture constants used in every test: `T0 = 1792600000`, `EXP = 1792663146`, `EXP2 = 1792749546` (Unix seconds), and the live-shaped `signature(expires)` from the master plan. Each mocked call returns a fresh `Response`.
- The PR title is `feat(worker): scaffold, D1 schema and OAQ session proxy`, and the body says `Closes #7`.

## Review Focus

1. OAQ answers 200 with something that is not the expected JSON (an HTML error page, `{}`, a signature with no `Expires` or `Expires=abc`, an `http:` base URL). This must never produce a session, a `NaN` expiry or a stored row. Test in Task 2.
2. A refresh exactly at `EXP − 1800` must refresh, and the route must treat that same instant as "inside the last 30 minutes". `getSession` and the route share `isFresh`, so they cannot disagree. Tests in Tasks 2 and 3.
3. OAQ is down for an hour. Sequential requests must cause at most one handshake per 60 s, and must keep serving the stored session to the worker while it is unexpired. Test in Task 2. Concurrent requests that arrive before `session_retry_at` is written may each handshake once. That is accepted: the duplicates are harmless (last write wins, and every session is valid), and an in-isolate lock would add shared module state to the tests for little gain.
4. A runtime `fetch` error whose message contains the full URL with `&token=` must not leak the key through the thrown error or the logs. Test in Task 2.
5. A key containing `+`, `&` or `=` must reach OAQ intact (`encodeURIComponent`), not split the query string. Test in Task 2.

## File structure

```
pnpm-workspace.yaml            + allowBuilds (D3)
pnpm-lock.yaml
worker/
  package.json                 @airtruth/worker; scripts typecheck, test, dev
  tsconfig.json                extends base; types: workers-types, vitest-plugin/types
  wrangler.toml                name airtruth, D1 binding DB, migrations_dir, cron */15
  vitest.config.ts             cloudflareTest + readD1Migrations → TEST_MIGRATIONS
  migrations/0001_init.sql     meta, registrations, place_state
  src/env.ts                   type Env (hand-written, canonical)
  src/db.ts                    getMeta, setMeta
  src/session.ts               getSession, isFresh, constants, SessionUnavailableError
  src/index.ts                 createApp, default export
  test/apply-migrations.ts     setup file: applyD1Migrations
  test/env.d.ts                Cloudflare.Env augmentation for tests
  test/db.test.ts  test/session.test.ts  test/app.test.ts
  README.md                    replaces the placeholder
README.md  .claude/rules/worker.md  CLAUDE.md (Layout)  docs/...  (Task 3 sync)
```

---

### Task 1: Workspace, D1 schema and `meta` helpers

**Files:**
- Create: `worker/package.json`, `worker/tsconfig.json`, `worker/wrangler.toml`, `worker/vitest.config.ts`, `worker/migrations/0001_init.sql`, `worker/src/env.ts`, `worker/src/db.ts`, `worker/test/apply-migrations.ts`, `worker/test/env.d.ts`
- Modify: `pnpm-workspace.yaml`, `pnpm-lock.yaml`
- Test: `worker/test/db.test.ts`

**Interfaces:**
- Produces:
  - `src/env.ts`: `export type Env = { DB: D1Database; OAQ_API_KEY?: string; EXPO_ACCESS_TOKEN?: string }`
  - `src/db.ts`: `getMeta(db: D1Database, key: string): Promise<string | null>`; `setMeta(db: D1Database, key: string, value: string): Promise<void>` (an upsert: `INSERT … ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
  - `migrations/0001_init.sql`: the three tables exactly as in the master plan's Task 6 Interfaces (`meta`, `registrations`, `place_state`)
  - `test/env.d.ts`: `declare global { namespace Cloudflare { interface Env extends WorkerEnv { TEST_MIGRATIONS: D1Migration[] } } }`, with type imports of `Env as WorkerEnv` from `../src/env` and `D1Migration` from `cloudflare:test` (form verified in the probe)

- [ ] **Step 1: Scaffold the workspace**
  - `package.json`: `name` `@airtruth/worker`, `private`, `"type": "module"`, `license` MIT. Scripts: `"typecheck": "tsc --noEmit"`, `"test": "vitest run"`, `"dev": "wrangler dev"`. Dependencies: `hono ^4.13.13`, `zod ^4.6.7`. Dev dependencies: `@cloudflare/vitest-plugin ^1.4.7`, `@cloudflare/workers-types ^5.20261019.1`, `typescript ^5.9.3`, `vitest ^5.0.5`, `wrangler ^4.152.0`.
  - `tsconfig.json`: extends `../tsconfig.base.json`; `noEmit: true`; `types: ["@cloudflare/workers-types", "@cloudflare/vitest-plugin/types"]`; `include: ["src", "test", "vitest.config.ts"]`.
  - `wrangler.toml`: `name = "airtruth"`, no `main` yet, `compatibility_date = "2026-10-15"` (not after the installed workerd's 2026-10-19). One `[[d1_databases]]`: `binding = "DB"`, `database_name = "airtruth"`, `database_id = "00000000-0000-0000-0000-000000000000"` with a comment saying to replace it with the id `wrangler d1 create` prints. Then `migrations_dir = "migrations"` and `[triggers] crons = ["*/15 * * * *"]`.
  - `vitest.config.ts`: `defineConfig(async () => ({ plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.toml' }, miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations('./migrations') } } })], test: { setupFiles: ['./test/apply-migrations.ts'] } }))`.
  - `test/apply-migrations.ts`: `await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)`, with `env` from `cloudflare:workers`.
  - `wrangler.toml` gets `main = "src/index.ts"` in Task 3, together with that file. The plugin imports `main` eagerly, so a `main` pointing at a missing file makes every test fail with `Cannot find module …/src/index.ts` (verified in review).
  - Write `0001_init.sql` now, and stub `db.ts` so that `getMeta` always returns `null` and `setMeta` does nothing.
  - Append `allowBuilds:` with `esbuild: true` and `workerd: true` to `pnpm-workspace.yaml`, then run `pnpm install`. Expected: it ends with `Done`, with no `ERR_PNPM_IGNORED_BUILDS` or `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`. Afterwards, `git diff pnpm-workspace.yaml` must show only the `allowBuilds` block. If pnpm added a `minimumReleaseAgeExclude` entry, lower that dependency's floor instead of committing the exclusion.

- [ ] **Step 2: Write the failing tests** in `test/db.test.ts`, with `beforeEach(() => env.DB.prepare('DELETE FROM meta').run())` (P3). Every test file imports `env` from `cloudflare:workers` (the `cloudflare:test` `env` is deprecated):
  - `'migration creates meta, registrations and place_state'`: `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (…)`, sorted, equals `['meta', 'place_state', 'registrations']`.
  - `'getMeta returns null for a missing key'`: `expect(await getMeta(env.DB, 'nope')).toBeNull()`.
  - `'setMeta stores and then overwrites a value'`: `setMeta(…, 'k', 'a')`, then `setMeta(…, 'k', 'b')`; `getMeta` gives `'b'`, and `SELECT count(*)` for that key is `1`.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker test`. Expected: the migration test passes, and the two `setMeta`/`getMeta` assertions FAIL (`null` ≠ `'b'`; the count is `0`).

- [ ] **Step 4: Implement `getMeta` and `setMeta`** with prepared statements (`.bind()`, `.first<{ value: string }>()`, `.run()`).

- [ ] **Step 5: Verify.** `pnpm --filter @airtruth/worker test`, then `pnpm check`. Expected: both green. `lint:smoke` still passes on its synthetic worker file.

- [ ] **Step 6: Commit** `feat(worker): scaffold the workspace, D1 schema and meta helpers` (`git add pnpm-workspace.yaml pnpm-lock.yaml worker`).

---

### Task 2: `getSession`: handshake, cache, backoff and key secrecy

**Files:**
- Create: `worker/src/session.ts`
- Test: `worker/test/session.test.ts`

**Interfaces:**
- Consumes: `Env`, `getMeta`, `setMeta` (Task 1).
- Produces (all exported from `src/session.ts`):
  - `HANDSHAKE_URL = 'https://us-central1-oaqdms.cloudfunctions.net/brokerData?action=api_session'`
  - `REFRESH_MARGIN_SECONDS = 1800`, `RETRY_BACKOFF_SECONDS = 60`
  - `type Session = { baseUrl: string; signature: string; expiresAt: number }`
  - `class SessionUnavailableError extends Error`, whose message is always `'OAQ session unavailable'`
  - `isFresh(session: Session, now: Date): boolean`, which is true when `session.expiresAt - floor(now / 1000) > REFRESH_MARGIN_SECONDS`
  - `getSession(env: Env, fetchImpl: typeof fetch = fetch, now: Date = new Date()): Promise<Session>`
  - `meta` keys: `session` (the `Session` as JSON) and `session_retry_at` (Unix seconds as a decimal string)

`getSession` decides in this order:

1. Read `session` and validate it with zod (D7). If it is fresh, return it.
2. If `now < session_retry_at`, skip the handshake. Return the stored session if it is still unexpired (`expiresAt > now`); otherwise throw `SessionUnavailableError`.
3. Fetch `HANDSHAKE_URL`, plus `&token=${encodeURIComponent(key)}` only when `OAQ_API_KEY` is a non-empty string. Any of these counts as a failure:
   - `fetch` throws (reason `network`)
   - the response is not `ok` (reason `http`, plus `status`)
   - the body is not valid JSON (reason `invalid_body`)
   - zod rejects `{ baseUrl: z.url({ protocol: /^https$/ }), signature: z.string() }` (reason `invalid_body`)
   - `new URLSearchParams(signature).get('Expires')` does not match `/^\d+$/` (reason `no_expires`)
   - the parsed session is not `isFresh` (reason `expires_too_soon`, D5)
4. On success, `setMeta('session', …)`, log `session_refreshed`, and return the session. On failure, `setMeta('session_retry_at', now + 60)`, log `session_handshake_failed`, then return the stored session if it is unexpired, or throw `SessionUnavailableError`.

- [ ] **Step 1: Stub** `session.ts` with the real constants, types and error class. `isFresh` returns `false`, and `getSession` resolves `{ baseUrl: '', signature: '', expiresAt: Number.NaN }` without fetching. That way every new test, including the malformed and failure cases that expect a rejection, fails on an assertion.

- [ ] **Step 2: Write the failing tests** (`beforeEach` clears `meta`; `env` is `{ DB: env.DB }` or `{ DB: env.DB, OAQ_API_KEY: 'sec+r&t=' }`):
  - `'getSession performs handshake, stores it, and reuses it until 30 min before expiry'`: the master plan's test as written, ending with `s3.expiresAt === EXP2`.
  - `'refreshes at exactly T-30 min, not one second earlier'`: after a session for `EXP`, a call at `EXP − 1801` makes no new fetch; a call at `EXP − 1800` makes one.
  - `'handshake URL carries token only when OAQ_API_KEY set, URL-encoded'`: the first fetch argument is `HANDSHAKE_URL` without a key, and `HANDSHAKE_URL + '&token=sec%2Br%26t%3D'` with one (Review Focus 5). An empty-string key counts as no key.
  - `test.each` over `[500 with valid body, 200 '<html>', 200 {}, signature without Expires, 'Expires=abc', baseUrl 'http://oaq.notf.in/v1/']`: `'malformed handshake (%s) never yields a session'`. Each rejects with `SessionUnavailableError`, and `getMeta(…, 'session')` stays `null` (Review Focus 1).
  - `'a handshake expiring within 30 minutes is a failure'`: `Expires = T0 + 1800` rejects and sets `session_retry_at` to `String(T0 + 60)`.
  - `'after a failed handshake, no new attempt until session_retry_at, then exactly one'`: fail at `T0`; at `T0 + 59` the fetch count is still 1 and the call rejects; at `T0 + 60` the count is 2 (Review Focus 3).
  - `'failed refresh returns the stored session while unexpired, throws once expired'`: store at `T0`; with a failing fetch, a call at `EXP − 600` returns the stored session (`expiresAt === EXP`), and a call at `EXP` rejects.
  - `'corrupt stored session is treated as missing'`: `setMeta('session', '{oops')`; `getSession` fetches and returns the new session, and the row is now valid JSON.
  - `'OAQ_API_KEY never leaks into errors or logs'`: spy on `console.log`, `console.warn` and `console.error`, with the key env. The fetch rejects with `new TypeError('connect failed: ' + url)`. The thrown error's `message`, plus every spy call's arguments joined, contain neither `sec+r&t=` nor `sec%2Br%26t%3D`. Then repeat on a successful handshake (Review Focus 4).
  - `'logs are single-line JSON with an event field'`: across one success and one failure, `console.log` is called exactly twice, with events `session_refreshed` and then `session_handshake_failed`. Each argument parses with `JSON.parse`, has a string `event`, and contains no `\n`. Against the stub this fails, because it logs nothing.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/session.test.ts`. Expected: every test fails on an assertion, not an import error. The causes are a `NaN` `expiresAt`, a resolve where a rejection was expected, or a fetch count of 0.

- [ ] **Step 4: Implement `isFresh` and `getSession`** as specified above. Compute `nowSec = Math.floor(now.getTime() / 1000)` once per call. In the `catch`, log only `reason` and `status`, never `e.message`.

- [ ] **Step 5: Verify.** Run `pnpm --filter @airtruth/worker test`, then `pnpm check`; both should be green. Then confirm the leak test catches a regression: temporarily add `message: String(e)` to the failure log. The leak test must fail; revert.

- [ ] **Step 6: Commit** `feat(worker): cached OAQ handshake with backoff and key secrecy`.

---

### Task 3: `GET /v1/session`, the app factory and docs sync

**Files:**
- Create: `worker/src/index.ts`
- Modify: `worker/wrangler.toml` (`main = "src/index.ts"`), `worker/README.md`, `README.md` (the worker line), `.claude/rules/worker.md` (pool-workers → vitest-plugin), `CLAUDE.md` (Layout: `worker/` is no longer a placeholder), `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` (Tech Stack line and Task 6: D1, D2, D3, D4; drop the vitest pin, `worker-configuration.d.ts` and `.prettierignore`), `docs/tech/2026-10-22-airtruth-1.0-technology.md` (ADR line 245: the test integration package), `docs/governance/accepted-risks.md` (A6, D8)
- Test: `worker/test/app.test.ts`

**Interfaces:**
- Consumes: `getSession`, `isFresh`, `SessionUnavailableError`, `Session` (Task 2); `Env` (Task 1).
- Produces:
  - `type AppDeps = { fetch?: typeof fetch; now?: () => Date }`
  - `createApp(deps: AppDeps = {}): Hono<{ Bindings: Env }>`. The root app has only `app.route('/v1', v1)` and `app.onError`. `export default createApp()`; Task 9 later turns the default export into `{ fetch: app.fetch, scheduled }`.
  - `GET /v1/session`:
    - It reads `const t = now()` once and passes `t` to both `getSession` and `isFresh`.
    - If the session is fresh: `200` with exactly `{ baseUrl, signature, expiresAt }` and `Cache-Control: public, max-age=min(300, expiresAt − now − 1800)` (so no HTTP cache keeps it past the point where it stops being fresh) (added by the final review).
    - If the session is not fresh, or `SessionUnavailableError` is thrown: `502 { error: 'upstream' }` with `Cache-Control: no-store`.
  - `onError`: `500 { error: 'internal' }` with `Cache-Control: no-store`, and logs `unhandled_error` `{ name }`.

- [ ] **Step 1: Stub** `createApp` so that the `/v1/session` route returns `503 {}`. That gives the tests a status to fail on.

- [ ] **Step 2: Write the failing tests** (`app.request(path, {}, env)`; `beforeEach` clears `meta`):
  - `'GET /v1/session returns the session JSON with a 5-minute public cache'`: at `T0` with a good handshake, the status is `200`; `await res.json()` deep-equals `{ baseUrl: 'https://oaq.notf.in/v1/', signature: signature(EXP), expiresAt: EXP }`; `cache-control` is `'public, max-age=300'`.
  - `'GET /session is 404'`.
  - `'GET /v1/session is 502 no-store when the only session is inside its last 30 minutes'`: store at `T0`; with a failing fetch at `EXP − 1800`, the status is `502`, the body is `{ error: 'upstream' }` and `cache-control` is `'no-store'` (Review Focus 2).
  - `'GET /v1/session is 502 no-store when there is no session'`.
  - `'the key never appears in the response'`: with the key env and a good handshake, `res.status` is `200`, and neither `await res.text()` nor `JSON.stringify([...res.headers])` contains the key or its encoding.
  - `'an unexpected error is 500 internal with no detail'`: the env `DB` is `{ prepare() { throw new Error('boom secret') } } as unknown as D1Database`. The status is `500`, the body is exactly `{ error: 'internal' }`, and no console output contains `'boom secret'`.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/app.test.ts`. Expected: status assertions fail (`503` ≠ `200` or `502`); the 404 test passes.

- [ ] **Step 4: Implement** `createApp` and the route as specified, and add `main = "src/index.ts"` to `wrangler.toml` (D4: `const doFetch = deps.fetch ?? fetch`, then call `doFetch`).

- [ ] **Step 5: Smoke-test the real worker.**
  1. `pnpm --filter @airtruth/worker exec wrangler d1 migrations apply DB --local`, then `pnpm --filter @airtruth/worker dev`.
  2. In another shell, `curl -i http://localhost:8787/v1/session`. Expected: `200`, `cache-control: public, max-age=300`, and a live `signature` with `Expires` about 24 h ahead (keyless, P6).
  3. `curl -i http://localhost:8787/session`. Expected: `404`.
  4. Stop the dev server and delete `worker/.wrangler/state`.

- [ ] **Step 6: Docs.**
  - `worker/README.md`: what the worker does, and the local steps (`d1 migrations apply DB --local`, an optional key in untracked `worker/.dev.vars`, `wrangler dev`, deleting `.wrangler/state` after editing `0001` in place).
  - Then the deploy steps, marked as needing an account: `wrangler d1 create airtruth`, copying the `database_id` into `wrangler.toml`, `d1 migrations apply DB --remote`, `wrangler secret put OAQ_API_KEY`.
  - The root `README.md` worker line points to it.
  - Then the other files in the Modify list. In `accepted-risks.md`, add a row in its four columns. Id: `A6`. What is open: "The `/v1` prefix is in place (Task 6); the deprecation policy in `docs/api/` is not written yet." Why: "It describes how `/v1` is retired, and no route has a successor yet." Revisit: "Task 9b, `docs/api/worker-v1.md`."

- [ ] **Step 7: Verify.** Run `pnpm check`; it should be green. Then search for leftovers: `git grep -n "vitest-pool-workers\|worker-configuration\|airtruth-worker" -- docs .claude CLAUDE.md README.md` should list only historical mentions in the Task 5 plan and accepted-risks, if any.

- [ ] **Step 8: Commit** `feat(worker): GET /v1/session; sync plan, spec and docs`. Push with `git push -u origin feat/worker-scaffold`. Open the PR titled `feat(worker): scaffold, D1 schema and OAQ session proxy` with `Closes #7`. The body notes that the work landed as several commits (merge method is free per the owner; a squash yields the single commit the master plan names) and lists decisions D1–D8. Edit issue #7's Deliverables to read `@cloudflare/vitest-plugin` instead of `@cloudflare/vitest-pool-workers`. Write the PR body to a file for `gh pr create --body-file`.
