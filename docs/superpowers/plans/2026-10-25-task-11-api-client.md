# Task 11: App API client: session, feeds, validation, retry (Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app's data layer. It gets the OAQ signature from the worker and falls back to the keyless handshake. It fetches signed feeds, validates them with zod, re-handshakes exactly once on a 403, and backs off within a shared retry budget (R1). TanStack Query queries hold the stations, the last 96 readings and the provider attributions.

**Architecture:** `app/src/api/` holds plain async functions (`getSignature`, `fetchJson`, `fetchAllStations`) that take an `ApiDeps` object, which carries `fetch`, the key-value store, the clock, `random`, the retry budget and the worker URL (CLAUDE.md: pass I/O in as parameters). They are tested without React, a network or a device. React reaches them only through `queries.ts`, whose hooks read `ApiDeps` from a context that `app/_layout.tsx` provides. MMKV is not imported here: Task 12 (#12, running in parallel) owns `react-native-mmkv` and `app/src/store/storage.ts`, and this task declares the same `KeyValueStore` shape locally (D2).

**Tech Stack** (probe-verified on 25 October): `@tanstack/react-query`, `@tanstack/query-async-storage-persister` and `@tanstack/react-query-persist-client`, all 5.104.5 (published 19 October, over pnpm's one-day release age); `zod ^4.6.7` (already in the lockfile through `@airtruth/aqi`); Jest 30 with `jest-expo` and RNTL 14, as in Task 10.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §8 (Data and API), §9 (latest reading); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 11, Global Constraints, Review Focus 3; `docs/tech/2026-10-22-airtruth-production-readiness.md` R1; issue #11.

## Probe findings that shaped this plan

Baseline: `main` at `74e8e66`. Branch `feat/app-api-client`, worktree `.claude/worktrees/app-api-client`.

1. **P1: Keyless handshake.** `GET https://us-central1-oaqdms.cloudfunctions.net/brokerData?action=api_session` returns `{ baseUrl: "https://oaq.notf.in/v1/", signature: "URLPrefix=…&Expires=1793029135&KeyName=prod-key-1&Signature=…" }`. The signature covers the whole `v1/` prefix, so `meta/` and `provider=…/live/sensors/…` files take the same query string.
2. **P2: 403.** A data URL with a corrupted signature, or with none, answers `403`. That is the revoked or expired case of Review Focus 3.
3. **P3: Feeds.** All five `all_stations_latest.json` files answer 200 with `Cache-Control: public,max-age=300`. Sizes: cpcb 242 KB, airview 189 KB, oaq 7 KB, airnet 10 KB, aurassure 6 KB (about 455 KB a round, uncompressed).
4. **P4: `meta/providers.json` lists three providers, not five.** It holds `{ providers: [{ id, name, attribution }] }` for `cpcb` ("State & Central Pollution Control Board, Government of India"), `airnet` ("Center for Study of Science, Technology and Policy (CSTEP)") and `aurassure` ("Aurassure's University Clean Air Network"). `airview` and `oaq` have no live attribution (D6).
5. **P5: `last24h.json`.** `provider=cpcb/live/sensors/103/last24h.json` matches the 24 October finding: `{ meta: { id, name, city, columns, parameters }, data }`. Here `columns[0]` is `timestamp_ist`, there are 96 rows, each `[iso+05:30, ...(number | null)]`, and `parameters` is a record keyed by column, each entry `{ label, unit, type }`. One station per provider (airview 10091, oaq 44112, airnet 12031, aurassure 14151) has the same shape, with a string `city` and its own column set. The aurassure file starts on 7 September, which confirms that a file can be weeks old.
6. **P6: MMKV under Jest.** `react-native-mmkv` 4.3.2 mocks itself when `JEST_WORKER_ID` is set, but its index imports `react-native-nitro-modules`, which throws under jest-expo unless `jest.mock('react-native-nitro-modules', () => ({ NitroModules: {} }))` is in `jest.setup.js`. The Task 12 session confirmed this and adds that line. This task imports no MMKV code, so it needs neither.
7. **P7: TanStack Query retries by default** (3 retries per query). Left on, that multiplies `fetchJson`'s own attempts to 12 per feed and bypasses the R1 budget (D4).

## Decisions (signed off by the owner on 25 October, 21:30 IST)

| #   | Question | Recommended |
| --- | -------- | ----------- |
| D1  | Dependency ownership with Task 12 (agreed with the #12 session, 25 October) | #11 adds only the three `@tanstack/*` packages and `zod`. #12 adds `react-native-mmkv` 4.3.2, `react-native-nitro-modules` 0.37.1, `expo-dev-client`, `expo-crypto`, `zustand` and `app/eas.json`, and runs the first development build (owner's Option A). Whichever PR merges second re-runs `pnpm install` and resolves the `package.json` and lockfile conflict. |
| D2  | Storage seam | `app/src/api/deps.ts` declares `KeyValueStore = { getString(key: string): string \| undefined; set(key: string, value: string): void; remove(key: string): boolean }`, which MMKV satisfies. MMKV keys: `session` (this task) and `queryCache` (the persister); `places` and `settings` belong to #12. Until #12 merges, `_layout.tsx` gives the API an in-memory store (`createMemoryStore()`), so the session is re-handshaken after a restart (harmless), and it uses a plain `QueryClientProvider`. The PR that merges second swaps in `storage` from `app/src/store/storage.ts` and `PersistQueryClientProvider` with `createQueryPersister(storage)`, and replaces the local type with #12's import. **Outcome:** #12 merged first (#72, 25 October), so #71 did the swap: `ApiProviders` uses `storage` and `PersistQueryClientProvider`, `deps.ts` re-exports #12's `KeyValueStore`, and `memoryStore.ts` is gone (tests use MMKV's own Jest mock from `createMMKV()`). |
| D3  | Interface change from the master plan | The master plan's `getSignature(force)` and `fetchJson(path, schema, opts)` become `getSignature(deps, rejected?)` and `fetchJson(deps, path, schema, opts?)`. `rejected` is the signature that just drew a 403. It replaces `force` because a 403 on five parallel feeds must cause one handshake, not five: if the stored signature already differs from `rejected`, another call has refreshed it and that one is returned. Concurrent `getSignature` calls on one store share one in-flight promise. The master plan's Task 11 and 11b Interfaces are updated in this PR. |
| D4  | Retry policy details (R1) | At most 3 attempts per `fetchJson` call. Retried: network errors, a per-attempt timeout (60 s for data, body included; raised from 30 s after the final review, because the feeds are not gzipped and five download in parallel), 5xx and 429. Full-jitter backoff: `random() * min(30 000, 1 000 * 2^(retry-1))` ms. On 429 and 503 a `Retry-After` (seconds or HTTP-date) replaces the backoff; **a `Retry-After` above 30 s is not waited for, and the error surfaces at once**, so the client never sleeps past the cap and never retries early. Every retry takes one token from a `RetryBudget` of 20 per sliding 10 minutes, shared by all calls and kept in memory, so it resets on app restart. With no token left, the failure surfaces without a retry. The 403 re-sign retry counts as an attempt but takes no budget token. Other 4xx are not retried. TanStack's own `retry` is `false` (P7). After a 403 re-sign, the normal rules apply to the remaining attempt: a 403 → re-sign → 503 sequence backs off and makes the third attempt (budget permitting). If the re-sign itself fails, `getSignature`'s `ApiError(0, 'no session')` surfaces, not the 403. |
| D5  | Error shape | `class ApiError extends Error { status: number }`: an HTTP failure keeps its status. Schema or JSON failure is `status: 0`, message `invalid feed`. Network or timeout after the last attempt is `status: 0`, message `network`. No session at all is `status: 0`, message `no session`. The proxy base with no worker URL is `status: 0`, message `no worker` (Task 11b branches on it). Messages never contain a URL (the signature stays out of logs and crash reports). |
| D6  | Missing attributions (P4) | Live entries win per `id`. Missing ids come from a bundled list. The bundled `cpcb`, `airnet` and `aurassure` entries are P4's strings verbatim. **Provisional** bundled entries for the other two, from spec §1's wording: `airview` → name `AirView+`, attribution `Google AirView+ community sensors`; `oaq` → name `OAQ Bengaluru`, attribution `OAQ Bengaluru`. Ask OAQ for the official two strings in the #50 email, and comment on #50. Task 21 shows them. |
| D7  | Worker URL | No worker is deployed until Task 19 or 22, so `app.json` gets no `extra.workerUrl` now. `workerUrlFrom(extra)` returns `null` when the field is absent or not an `https:` URL, and with `null` `getSignature` goes straight to the keyless handshake. Task 22 step 0 adds the staging URL. |
| D8  | Partial feed failure | `fetchAllStations` fetches the five providers in parallel. A provider that fails keeps its stations from the previous result, as the worker does (Task 7), and is listed in `failed`. If all five fail, it throws the first provider's `ApiError`, and TanStack keeps the last (persisted) data. `rejected` from `parseFeed` is ignored in 1.0 (no analytics). |
| D9  | Session acquisition is not retried | One worker try, then one direct try, each with a 10 s `SESSION_TIMEOUT_MS` (the worker's handshake timeout), so a hung worker delays cold start by 10 s, not 30 s. The `FETCH_TIMEOUT_MS` (60 s) is for data files (cpcb is 242 KB, uncompressed). After a failed refresh, a stored session that is still valid serves without a new attempt for 60 s (`REFRESH_BACKOFF_MS`, as the worker's backoff), so an outage does not cost every fetch 20 s of timeouts (final review). When both fail, a stored session that is inside its 30-minute margin but not yet expired is still returned (as the worker's fallback does), unless it is the `rejected` one. Otherwise the call throws `ApiError(0, 'no session')`. React Native's fetch ignores `RequestInit.cache`, and iOS may serve the worker's `max-age=300` answer from the OS cache, so the safeguard is a comparison: on a forced refresh (`rejected` set), if the worker hands back the rejected signature, the keyless handshake is used instead. The test asserts that comparison. |
| D10 | Device check | Task 11 has no native code, and the first development build is #12's (D1). Seeing live data on the phone needs a screen, so it waits for Task 14. Expo Go still runs this task's code until #12 merges. The automated proof is the Jest suite plus `expo export --platform android` and `--platform ios`. |
| D11 | Offline detection | TanStack's `onlineManager` treats React Native as always online (there is no `navigator.onLine`). An offline refetch therefore runs, each attempt fails fast as a network error, D4 retries it twice (up to about 3 s of backoff and 2 budget tokens), and the query ends with `error` beside the cached `data`. That is accepted for 1.0. `@react-native-community/netinfo` is a native module, so wiring `onlineManager` to it belongs with the development build, at Task 14 (Now shows the offline state). **Done in Task 16** (its plan, D20): `watchNetwork()` feeds `onlineManager` from NetInfo, and the client's `networkMode: 'offlineFirst'` keeps an offline fetch failing as described here rather than pausing, so a reconnect now refetches what failed or went stale. |

## Global Constraints

- Every `expo-*` module except `expo-router` is imported only through `app/src/platform/`, so this task adds `app/src/platform/constants.ts` for `expo-constants` (master plan Global Constraints).
- Nothing is guarded by `Platform.OS`. Both `EXPO_OFFLINE=1 pnpm --filter @airtruth/app exec expo export --platform android` and `--platform ios` must bundle.
- Never put `OAQ_API_KEY`, or any `&token=`, in app code: the app's handshake URL is the keyless one (CLAUDE.md hard rule).
- No user-visible strings are added (errors are codes, not copy). If one is needed, it goes in `app/src/i18n/en.json`.
- Domain rules stay in `@airtruth/aqi`: feeds go through `FeedSchema` and `parseFeed`, never a copy (CLAUDE.md).
- Tests are Jest plus RNTL 14 (`render`, `renderHook` and `act` are async). TDD: stubs first, so each new test fails on an assertion, not an import error.
- Never commit `minimumReleaseAgeExclude` (Task 10 D4). After each install, `git diff pnpm-workspace.yaml` must be empty.
- Every commit leaves `pnpm check` green and ends with a `Co-Authored-By:` trailer naming the model in the session that wrote it, never copied from an earlier commit. On Windows, use PowerShell `@'…'@` messages.
- PR title `feat(app): signed OAQ client with worker session and retry`; the body says `Closes #11` and closes R1.

## Review Focus

1. A 403 on a data URL causes exactly one re-handshake and one retry, then surfaces `ApiError` 403, and never loops (master Review Focus 3). Test in Task 2.
2. Five feeds that all get a 403 at once cause one handshake, not five (D3). Test in Task 1 (concurrent `getSignature`) and Task 3 (`fetchAllStations`).
3. One provider down does not blank its stations on the map: the previous ones are kept (D8). Test in Task 3.
4. A `Retry-After: 120` (an OAQ incident) does not leave the app sleeping for two minutes or retrying early. It surfaces at once (D4). Test in Task 2.
5. A corrupt or foreign `session` value in storage (old app version, bad write) is ignored and refetched, never thrown. Test in Task 1.

---

### Task 1: Config, platform constants, and `getSignature`

**Files:**
- Create: `app/src/api/config.ts`, `app/src/api/deps.ts`, `app/src/api/memoryStore.ts`, `app/src/api/errors.ts`, `app/src/api/session.ts`, `app/src/platform/constants.ts`
- Modify: `app/package.json` (`zod`, the three `@tanstack/*` packages), `pnpm-lock.yaml`
- Test: `app/__tests__/apiSession.test.ts`, `app/__tests__/apiConfig.test.ts`

**Interfaces:**
- Consumes: `ProviderId` from `@airtruth/aqi`.
- Produces:
  - `config.ts`: `OAQ_BASE = 'https://oaq.notf.in/v1/'`; `HANDSHAKE_URL = 'https://us-central1-oaqdms.cloudfunctions.net/brokerData?action=api_session'`; `PROVIDERS: readonly ProviderId[] = ProviderId.options`; `REFRESH_MARGIN_SECONDS = 1800`; `FETCH_TIMEOUT_MS = 30_000`; `SESSION_TIMEOUT_MS = 10_000`; `workerUrlFrom(extra: Record<string, unknown>): string | null` (an `https:` URL with the trailing `/` removed, else `null`); `WORKER_URL = workerUrlFrom(extra)`.
  - `platform/constants.ts`: `export const extra: Record<string, unknown>` (from `Constants.expoConfig?.extra`, `{}` when absent).
  - `deps.ts`: `KeyValueStore` (D2); `interface ApiDeps { fetch: typeof fetch; store: KeyValueStore; now: () => number /* epoch ms */; random: () => number; budget: RetryBudget; workerUrl: string | null }`. `RetryBudget` is imported as a type from `client.ts` (Task 2). Until then, declare `budget: { take(now: number): boolean }` and narrow it in Task 2.
  - `memoryStore.ts`: `createMemoryStore(): KeyValueStore` (Map-backed; used by tests and by `_layout` until #12).
  - `errors.ts`: `class ApiError extends Error { readonly status: number; constructor(status: number, message: string) }`, `name = 'ApiError'`.
  - `session.ts`: `interface Session { baseUrl: string; signature: string; expiresAt: number /* unix s */ }`; `async function getSignature(deps: ApiDeps, rejected?: string): Promise<Session>` (D3, D9). `Expires` parsing follows the worker's rule (`worker/src/session.ts`: digits only and a safe integer). A handshake whose `Expires` is already inside the 30-minute margin counts as a failure. A worker body is accepted only if it is `{ baseUrl: https URL, signature: string, expiresAt: int }` and fresh.

- [ ] **Step 1: Add dependencies.** `pnpm --filter @airtruth/app add zod@^4.6.7 @tanstack/react-query@5.104.5 @tanstack/query-async-storage-persister@5.104.5 @tanstack/react-query-persist-client@5.104.5`. Expected: `git diff pnpm-workspace.yaml` is empty, and `pnpm install --frozen-lockfile` passes.

- [ ] **Step 2: Write stubs and the failing tests.** Stubs: `getSignature` throws `new Error('not implemented')`, and `workerUrlFrom` returns `undefined as never`. Build the tests on a helper `deps(overrides)` that uses `createMemoryStore()`, a `jest.fn` fetch routed by URL prefix, `now = () => Date.parse('2026-10-25T12:00:00Z')`, `random = () => 1` and `workerUrl = 'https://w.example'`. Each handshake body uses `Expires` = now + 24 h unless the test says otherwise.

```ts
// apiConfig.test.ts
test.each([
  [{}, null],
  [{ workerUrl: 'https://w.example/' }, 'https://w.example'],
  [{ workerUrl: 'http://w.example' }, null],
  [{ workerUrl: 42 }, null],
])('workerUrlFrom(%j) is %p', (extra, want) => expect(workerUrlFrom(extra)).toBe(want));
test('PROVIDERS is the aqi order', () => expect(PROVIDERS).toEqual(ProviderId.options));
test('the handshake URL is keyless', () => expect(HANDSHAKE_URL).not.toMatch(/token/i));

// apiSession.test.ts
test('worker 500 → direct keyless handshake is used and stored under "session"');
  // fetch calls: [`${workerUrl}/v1/session`, HANDSHAKE_URL]; store.getString('session') parses to the result
test('worker 502 and worker network error → direct handshake');
test('workerUrl null → only the handshake is fetched');
test('worker 200 with a fresh session → no handshake');
test('stored fresh session → no fetch at all');
test('stored session 29 minutes from expiry → refreshed');
test.each(['not json', '{"baseUrl":"x"}', '{"baseUrl":"http://a/","signature":"s","expiresAt":1}'])(
  'stored %p → ignored, refetched, not thrown');
test('rejected = stored signature → refreshes; worker returning the same signature → handshake used');
test('rejected ≠ stored signature (already refreshed by another call) → stored returned, no fetch');
test('five concurrent getSignature calls → one handshake');
test('both fail, stored session 10 minutes from expiry → stored returned');
test('both fail, nothing stored → ApiError status 0 "no session"');
test('a hung worker is abandoned at 10 s and the handshake used');
test('handshake Expires missing, non-numeric or inside the margin → treated as failure');
```

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/app exec jest __tests__/apiSession.test.ts __tests__/apiConfig.test.ts`. Expected: every test FAILs on an assertion or on `not implemented`, with no import errors.

- [ ] **Step 4: Implement** `config.ts`, `platform/constants.ts`, `session.ts`. Single-flight: `const inflight = new WeakMap<KeyValueStore, Promise<Session>>()`, cleared in `finally`. Each session fetch has its own `AbortController` timeout of `SESSION_TIMEOUT_MS`.

- [ ] **Step 5: Run to verify pass.** Same command, then `pnpm --filter @airtruth/app typecheck` and `pnpm lint`. Expected: all PASS.

- [ ] **Step 6: Commit** `feat(app): OAQ session with worker and keyless fallback`.

---

### Task 2: `fetchJson`, `ApiError` and `RetryBudget` (R1)

**Files:**
- Create: `app/src/api/client.ts`
- Modify: `app/src/api/deps.ts` (`budget: RetryBudget`)
- Test: `app/__tests__/apiClient.test.ts`

**Interfaces:**
- Consumes: `getSignature`, `ApiDeps`, `ApiError`, `WORKER_URL` semantics (`deps.workerUrl`).
- Produces:
  - `class RetryBudget { constructor(limit = 20, windowMs = 600_000); take(now: number): boolean }`: a sliding window of retry timestamps; `take` records and returns `true` while under `limit`.
  - `async function fetchJson<T>(deps: ApiDeps, path: string, schema: ZodType<T>, opts?: { base?: 'oaq' | 'proxy' }): Promise<T>`. `oaq` (the default): `${session.baseUrl}${path}?${session.signature}`. `proxy`: `${deps.workerUrl}/v1/${path}`, with no session and no 403 re-sign, and `ApiError(0, 'no worker')` when `workerUrl` is `null`. Retry rules D4, errors D5.
  - `MAX_ATTEMPTS = 3`, `BACKOFF_BASE_MS = 1000`, `BACKOFF_CAP_MS = 30_000`.

- [ ] **Step 1: Write the stub and the failing tests.** Stub `fetchJson` throws `not implemented`, and `RetryBudget.take` returns `false`. Use `jest.useFakeTimers()`. A stored fresh session avoids handshakes unless the test needs one. The fetch mock listens on `init.signal` and rejects with a `DOMException('Aborted', 'AbortError')` when it aborts, or the hung-fetch test proves nothing. Every time in a test comes from `deps.now()`, never `Date.now()`: fake timers freeze `Date` at real wall time, not at the injected clock. `S = z.object({ ok: z.literal(true) })`. Count data-URL calls with `calls(prefix)`.

```ts
test('403 → one re-handshake, exactly two data fetches, then success');
test('403 twice → ApiError 403, exactly two data fetches, one handshake, no third attempt');
test('403 then re-sign fails → ApiError 0 "no session", one data fetch');
test('403 → re-sign → 503 → 200: three data fetches, one handshake, one backoff');
test('schema failure → ApiError status 0 "invalid feed", one fetch, no retry');
test('non-JSON body → ApiError status 0 "invalid feed"');
test('503 then 200 → resolves after one backoff of 1000 ms');
  // advanceTimersByTimeAsync(999): 1 call; advanceTimersByTimeAsync(1): 2 calls; resolves
test('429 Retry-After: 2 → second fetch at 2000 ms, not before');
test('503 Retry-After as HTTP-date 5 s ahead → waits 5000 ms');
test('429 Retry-After: 120 → ApiError 429 after one fetch, no wait');
test('500 three times → ApiError 500 after three fetches (waits 1000 then 2000 ms at random=1)');
test('random = 0.5 halves the delay (full jitter)');
test('network error then 200 → resolves after one backoff');
test('a hung fetch is aborted at 60 s and retried');
test('404 → ApiError 404, no retry');
test('budget exhausted (20 takes in the window) → 503 surfaces after one fetch');
test('budget refills: take() is true again 10 minutes after the oldest take');
test('base proxy → fetches `${workerUrl}/v1/feeds/latest` with no signature; workerUrl null → ApiError 0 "no worker"');
test('an ApiError message never contains the signature or a URL');
```

- [ ] **Step 2: Run to verify failure.** `pnpm --filter @airtruth/app exec jest __tests__/apiClient.test.ts`. Expected: FAIL on assertions.

- [ ] **Step 3: Implement** `client.ts`. Read the body with `res.text()`, then `JSON.parse`, then `schema.safeParse`. Cancel the body of a non-2xx response before retrying (`res.body?.cancel().catch(() => {})` where a body exists). Sleep with `setTimeout`, so fake timers drive it. An HTTP-date `Retry-After` is measured against `deps.now()`.

- [ ] **Step 4: Run to verify pass**, then run typecheck and lint. Expected: PASS.

- [ ] **Step 5: Commit** `feat(app): fetchJson with one re-sign on 403, backoff and retry budget`.

---

### Task 3: Stations, last 96 readings, providers, queries and the root layout

**Files:**
- Create: `app/src/api/schemas.ts`, `app/src/api/stations.ts`, `app/src/api/providers.ts`, `app/src/api/queries.ts`, `app/src/api/queryClient.ts`, `app/src/api/persister.ts`, `app/src/api/context.ts`, `app/__tests__/fixtures/last24h-cpcb-103.json`
- Modify: `app/app/_layout.tsx`
- Test: `app/__tests__/api.test.ts` (the master plan's file name: stations, schemas, providers, queries, persister)

**Interfaces:**
- Consumes: `fetchJson`, `ApiDeps`, `ApiError`, `RetryBudget`, `createMemoryStore`, `PROVIDERS`, `FeedSchema`, `parseFeed`, `Station`, `ProviderId`.
- Produces:
  - `schemas.ts`: `Last24hSchema = z.object({ meta: z.looseObject({ id: z.string(), name: z.string(), city: z.string(), columns: z.array(z.string()).min(1).refine(c => c[0] === 'timestamp_ist'), parameters: z.record(z.string(), z.looseObject({ label: z.string(), unit: z.string() })) }), data: z.array(z.tuple([z.string()], z.number().nullable())) })` and `type Last24h`; `ProvidersSchema = z.object({ providers: z.array(z.looseObject({ id: z.string(), name: z.string(), attribution: z.string() })) })`.
  - `stations.ts`: `interface StationsResult { stations: Station[]; failed: ProviderId[]; fetchedAt: number /* epoch ms */ }`; `async function fetchAllStations(deps: ApiDeps, previous?: StationsResult): Promise<StationsResult>` (D8); `feedPath(p) = \`provider=${p}/live/global/all_stations_latest.json\``.
  - `providers.ts`: `interface ProviderInfo { id: ProviderId; name: string; attribution: string }`; `BUNDLED_PROVIDERS: readonly ProviderInfo[]` (five, in `PROVIDERS` order, D6); `mergeProviders(live: { id: string; name: string; attribution: string }[]): ProviderInfo[]` (`PROVIDERS` order; unknown live ids dropped).
  - `queryClient.ts`: `createQueryClient(): QueryClient` (`retry: false` for queries and mutations, D4; `defaultOptions.queries.gcTime = PERSIST_MAX_AGE_MS`, so every query outlives the persister's `maxAge` and none is collected before it is saved); `watchAppFocus(): () => void` (an `AppState` listener that calls `focusManager.setFocused(state === 'active')`).
  - `persister.ts`: `createQueryPersister(store: KeyValueStore)` → `createAsyncStoragePersister({ storage: { getItem, setItem, removeItem } over store, key: 'queryCache', throttleTime: 1000 })`; `PERSIST_MAX_AGE_MS = 24 h`; `PERSIST_BUSTER = 'api-1'`, passed as `persistOptions.buster` and bumped whenever a persisted shape (`StationsResult`, `Last24h`, `ProviderInfo[]`) changes, so an old cache is dropped rather than fed back as `previous`.
  - `context.ts`: `ApiDepsContext = createContext<ApiDeps | null>(null)`; `useApiDeps(): ApiDeps` (throws when no provider).
  - `queries.ts`: `useAllStations()` → key `['stations']`, `staleTime` 15 min, `gcTime` 24 h, `queryFn` = `fetchAllStations(deps, queryClient.getQueryData(['stations']))`; `useLast24h(provider: ProviderId, id: string)` → `['last24h', provider, id]`, path `provider=${provider}/live/sensors/${encodeURIComponent(id)}/last24h.json`, `Last24hSchema`, `staleTime` 15 min; `useProviders()` → `['providers']`, `staleTime` 24 h, `meta/providers.json` → `mergeProviders`, and returns `data ?? BUNDLED_PROVIDERS` as `ProviderInfo[]` with the query state.
  - `_layout.tsx`: wraps the `ThemeProvider` in `QueryClientProvider` (one `createQueryClient()` per app, held in `useState`) and `ApiDepsContext.Provider` with `{ fetch: (input, init) => fetch(input, init), store: createMemoryStore(), now: Date.now, random: Math.random, budget: new RetryBudget(), workerUrl: WORKER_URL }` (D2). Build it once, in the same `useState` initialiser as the `QueryClient`: the layout re-renders on every theme change, and a fresh store or budget each time would drop the session, reset R1's budget and break the single-flight, and calls `watchAppFocus` in an effect. If `app/src/store/storage.ts` is on `origin/main` when this step runs, merge `main` first and use `storage` with `PersistQueryClientProvider` (`persistOptions: { persister: createQueryPersister(storage), maxAge: PERSIST_MAX_AGE_MS, buster: PERSIST_BUSTER }`) instead.

- [ ] **Step 1: Pin the fixture.** Fetch a live `provider=cpcb/live/sensors/103/last24h.json` with a keyless handshake. Keep `meta` whole and the first three rows of `data`. Re-check the four other providers' shape as P5 did; if one differs, loosen `Last24hSchema` and record it, and save it to `app/__tests__/fixtures/last24h-cpcb-103.json`. Station 103 is a CPCB reference station (CC BY-NC-SA 4.0 data, attributed as the aqi fixture is).

- [ ] **Step 2: Write stubs and the failing tests.**

```ts
test('Last24hSchema accepts the live fixture and keeps meta.columns[0] === "timestamp_ist"');
test('Last24hSchema rejects a file whose first column is not timestamp_ist, or a row whose first cell is not a string');
test('fetchAllStations fetches the five feed paths in PROVIDERS order and merges stations');
test('fetchAllStations: airview 503×3 → its previous stations kept, failed = ["airview"]');
test('fetchAllStations: all five fail → throws the cpcb ApiError');
test('fetchAllStations: five 403s at once → one handshake');
test('mergeProviders: live three + bundled two, in PROVIDERS order; live wins per id; unknown id dropped');
test('BUNDLED_PROVIDERS has all five providers with non-empty attribution');
test('createQueryClient: queries and mutations have retry false; queries gcTime is 24 h');
test('watchAppFocus: AppState "background" → focusManager.isFocused() false, "active" → true; returns an unsubscribe');
test('RootLayout re-rendered with another theme keeps the same ApiDeps.store');
test('createQueryPersister round-trips through the store under "queryCache"');
test('useAllStations: query key ["stations"], staleTime 15 min, gcTime 24 h');
  // renderHook inside QueryClientProvider + ApiDepsContext; read queryClient.getQueryCache().find({queryKey:['stations']}).options
test('useLast24h fetches the encoded sensor path and parses it with Last24hSchema');
test('useProviders returns BUNDLED_PROVIDERS before and when the fetch fails');
test('useApiDeps outside a provider throws');
```

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/app exec jest __tests__/api.test.ts`. Expected: FAIL on assertions.

- [ ] **Step 4: Implement**, including `_layout.tsx`. Existing `tabs.test.tsx` and `navigationTheme.test.tsx` must still pass, because the providers sit above the `ThemeProvider`.

- [ ] **Step 5: Run the whole app suite and bundle both platforms.** `pnpm --filter @airtruth/app test`, then `EXPO_OFFLINE=1 pnpm --filter @airtruth/app exec expo export --platform android --output-dir ../.export-check` and again with `ios`, then delete `.export-check`. Expected: all tests pass, and both bundles build.

- [ ] **Step 6: Sync the documents.**
  - Master plan § Task 11 Interfaces: `getSignature(deps, rejected?)`, `fetchJson(deps, path, schema, opts?)`, `ApiDeps`, `StationsResult`, D4's Retry-After cap, `retry: false`, the D2 storage seam and D7's absent `workerUrl`. Task 11b Consumes: the new `fetchJson` signature. The § Task 16 file list and Accounts table: the first dev build and `eas.json` moved to Task 12 (check whether #12 already made that edit, and do not duplicate it).
  - Spec §8: the live `providers.json` lists three providers, with bundled fallback for `airview` and `oaq` (D6).
  - Production readiness R1: mark it closed by this task.
  - Comment on #50 asking for the official `airview` and `oaq` attribution strings.

- [ ] **Step 7: Commit** `feat(app): station, trend and provider queries with persisted cache`.

---

### Task 4: Gate and PR

- [ ] **Step 1:** `pnpm check`. Expected: green (typecheck, lint, lint:smoke, format:check, test, check:advice, prod audit with only the two accepted GHSAs).
- [ ] **Step 2:** Push and open the PR titled `feat(app): signed OAQ client with worker session and retry`. The body covers D1–D10, says `Closes #11`, notes R1 closed, and says the device check is deferred to Task 14 (D10). Write it to a file and use `gh pr create --body-file`.
- [ ] **Step 3:** Run the final Fable review of the branch, then apply or answer each finding.
