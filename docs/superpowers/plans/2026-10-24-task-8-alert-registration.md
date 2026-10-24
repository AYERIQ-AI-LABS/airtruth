# Task 8: Alert registration endpoints — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `PUT` and `DELETE /v1/alerts/:installId`, authenticated with a per-install bearer secret (S1, worker half), storing a validated registration with its consent timestamp (the S9 consent field; the policy half of S9 is Task 21b). The schemas live in `@airtruth/aqi`, so the app (Task 19) builds exactly what the worker accepts.

**Architecture:** `packages/aqi/src/registration.ts` holds the zod schemas: `InstallIdSchema`, `PlaceSchema`, `RegistrationSchema`. The worker gains three pieces:
- `auth.ts`: bearer parsing, SHA-256 and a constant-time compare.
- Registration functions in `db.ts`. A single guarded upsert makes "the first PUT claims the id" atomic.
- The two routes in `index.ts`.

The scheduler (Task 9) reads registrations through `listRegistrations` and never parses request bodies itself.

**Tech Stack:** As in Tasks 6–7: TypeScript 5.9, Hono 4.13, zod 4.6, D1, `@cloudflare/vitest-plugin`, Vitest 5, fast-check 4. New: Hono's `bodyLimit` middleware (`hono/body-limit`, already in the `hono` package).

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §11 (alert registration), §14 (privacy); `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 8, plus its consumers § Task 9 (scheduler), § Task 12 (place keys, install id) and § Task 19 (app registration); `docs/tech/2026-10-22-airtruth-production-readiness.md` S1, S9; issue #9.

## Probe findings that shaped this plan

Baseline: `main` at `9c7663f` (Task 7 merged), 221 + 70 tests green. Branch `feat/alert-registration`, worktree `.claude/worktrees/alert-registration`. The probes ran on 24 October in workerd through `@cloudflare/vitest-plugin`; nothing from them is committed.

1. **P1: constant-time compare.** `crypto.subtle.timingSafeEqual` exists in workerd. It returns `true` for equal byte arrays and `false` otherwise.
2. **P2: atomic claim.** `INSERT … ON CONFLICT(id) DO UPDATE SET … WHERE t.secret = excluded.secret` reports `meta.changes`:
   - 1 on the first insert;
   - 1 on an update with the same secret;
   - 0 on an update with a different secret, leaving the row unchanged.

   So one statement both claims a new id and refuses a wrong secret, with no read-then-write race.
3. **P3: `json_each`.** It works in D1 (`SELECT value FROM json_each(?)`). That deletes `place_state` rows for removed places in one statement.
4. **P4: time zones.** `Intl.DateTimeFormat(…, { timeZone })` accepts `Asia/Kolkata`, `Asia/Calcutta` and `UTC`, and rejects `Mars/Phobos` and `''`. It also accepts `+05:30`, in both workerd and Node 22 (ES2024 offset zones), and that is not an IANA name. The schema therefore requires an IANA shape as well as `Intl` acceptance.

## Decisions (need owner sign-off before Task 1 starts)

| #   | Question | Recommended |
| --- | -------- | ----------- |
| D1  | Install secret format | Exactly 43 characters of base64url: 32 random bytes, unpadded (`/^[A-Za-z0-9_-]{43}$/`), as Task 19 generates. Anything else in `Authorization: Bearer` gets `401 { error: 'unauthorized' }` with `WWW-Authenticate: Bearer`. It is stored as lowercase hex SHA-256 in `secret_hash`, and compared with `crypto.subtle.timingSafeEqual` over the hex bytes (P1). |
| D2  | Order of checks | Malformed `installId` → `400 { error: 'invalid install id' }`. Then a missing or malformed bearer → `401`. Then an existing row with another hash → `403 { error: 'forbidden' }`. Then the body: over 16 KB → `413`, not JSON → `400 { error: 'invalid json' }`, schema failure → `400 { error: 'invalid registration', issues }` (zod issues, issue #9). Authentication comes before body validation, so a stranger learns nothing from validation errors. The size check is the exception: `bodyLimit` runs as middleware before the handler, so an oversized body gets `413` before any auth check. That is harmless, since it reveals nothing. Every alerts response is `Cache-Control: no-store`. |
| D3  | First PUT claims the id | One guarded upsert (P2), so two first PUTs racing with different secrets cannot both win. If it reports 0 changes, the answer is `403`. |
| D4  | Fields kept across a PUT | `last_digest_date` is never touched by a PUT, so a settings change after the morning digest cannot cause a second digest that day. `place_state` rows for place keys no longer in the registration are deleted (P3); rows for kept keys stay, preserving threshold hysteresis. When the PUT changes `threshold_band`, every `place_state` row of the install is deleted instead. The old `last_band` and `armed` were judged against the old threshold, and a reset lets a place already above the new threshold push at the next cron, which is what a user who just lowered it expects. |
| D5  | Threshold storage | `thresholdBand` `'poor' \| 'very_poor' \| 'severe'` is stored as `bandIndex(band)` (3, 4, 5), the integer Task 9's `thresholdDecision` compares. `StoredRegistration` exposes it as `thresholdIndex: number`, so it is not confused with `Registration.thresholdBand`, which is a string. |
| D6  | Place names | `name` is kept: the digest says "Riya's school is Very Poor". It is trimmed, 1–40 characters, and shown nowhere but in the user's own pushes. Owner decision, 24 October: keep the labels (option 1 of 3; the alternatives were no labels, so the digest says "Place 1", or labels plus a hint where places are named). This is user-entered text sent to the worker, so Task 21b's privacy policy must name it next to the rounded coordinates. Spec §11's "no names" means account and person names, which the app never collects. Recorded in spec §11 and §14 (§14 says only rounded coordinates leave the device), in the technology doc's privacy line ("No user names … anywhere"), and in Task 21b's text. Task 12's `add` and `rename` must cap names at 40 characters, trimmed, or every PUT from that install is `400` and alerts fail silently. Recorded in Task 12's text. |
| D7  | Place shape | Every place carries `alerts: boolean`, as in the master plan. The app sends every saved place. The morning digest covers all of them (spec §2: "covering all saved places"), and `alerts` only says whether that place also gets threshold pushes (spec §7.2). Task 19's "only places with `alerts: true`" becomes "every place, with its `alerts` flag", and Task 9 runs `thresholdDecision` only on places with `alerts: true`. Both changes are recorded in the master plan. `key`: `/^[A-Za-z0-9_-]{1,64}$/`, unique within a registration (Task 12's generator must comply). `station`: `provider: ProviderId` and `stationId` of 1–64 characters. `point`: `lat` in [−90, 90] and `lon` in [−180, 180], both finite, rounded half away from zero to 3 decimals by the schema's own transform, so the app and the worker produce the same value. 0 to 10 places (`MAX_PLACES = 10`). |
| D8  | Other fields | `pushToken`: `/^Expo(nent)?PushToken\[[^\]\s]{1,200}\]$/`. Expo issues both prefixes, and `isExpoPushToken` accepts both, so this widens the master plan's `ExponentPushToken` only. `tz`: matches `/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)*$/` and is accepted by `Intl.DateTimeFormat` (P4). `digestTime`: `/^([01]\d\|2[0-3]):[0-5]\d$/`. `consentAt`: a date-time with a UTC offset (`parseTimestamp` from the same package). Unknown keys are rejected (`z.strictObject`), so a typo in the app fails loudly. (In this table the `digestTime` alternation bar is escaped with a backslash for Markdown; the code regex has no backslash there.) |
| D9  | DELETE | A malformed `installId` → `400`, as for PUT. A missing or malformed bearer → `401`. An unknown id with any secret → `204` (issue #9). A known id with the wrong secret → `403`. A known id with the right secret deletes the registration and its `place_state` rows in one `db.batch` → `204`. A second DELETE → `204`. |
| D10 | Idle deletion versus active users | `deleteIdleRegistrations(db, before)` removes rows (and their `place_state`) whose `updated_at` is older than `before` (Task 9 passes now − 90 days). Task 19 syncs only on store changes, so a happy user who never touches settings would lose alerts after 90 days. The master plan's Task 19 therefore gains a heartbeat: re-PUT on app foreground when the last successful sync is over 7 days old. Recorded in Task 19's text; this task only stores `updated_at` on every PUT. |
| D11 | Lost secret | If the app's `installId` survives but its secret does not (an Android restore copies MMKV but not Keystore keys), every PUT is `403` forever. Task 19's 403 handling must therefore generate a new `installId` along with a new secret, not just clear local state. Recorded in Task 19's text. `allowBackup=false` (S6, Task 22) narrows the case but does not remove it. If the Expo push token survives too, the abandoned registration keeps pushing to the same phone alongside the new one until it idles out (90 days). Purging it automatically needs the push token as a lookup key, which is a later change; it is noted in Task 19's text. |
| D12 | Logs | `registration_saved { id, places }`, `registration_deleted { id }`, `registration_forbidden { id }`. `id` is the first 8 hex characters of SHA-256(installId), as Task 9b's `log.ts` will require. The push token, secret, hash and coordinates are never logged. |

## Global Constraints

- Routes live under the `/v1` sub-app. Logs are single-line JSON with an `event` field. `fetch`, `now` and D1 are injected (`createApp({ fetch, now })`) (`.claude/rules/worker.md`).
- Schemas shared by the app and the worker live only in `@airtruth/aqi`, exported through `src/index.ts`. The worker never re-declares a registration field (CLAUDE.md, `.claude/rules/aqi.md`).
- No secret, hash, push token or coordinate appears in a log line or an error body.
- `worker/migrations/0001_init.sql` is edited in place (no deploy has happened yet; Task 6 rule). After editing it, local runs delete `worker/.wrangler/state`.
- TDD per CLAUDE.md: stubs first, so new tests fail on assertions, never on import errors. Use fast-check where an input range matters (rounding, time zones).
- Fixture values:
  - install id `'abcdefghijklmnop0123'` (20 characters);
  - secrets `SECRET_A = 'A'.repeat(43)` and `SECRET_B = 'B'.repeat(43)`;
  - clock `NOW_IST` (Task 7 fixtures);
  - push token `'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]'`;
  - `tz` `'Asia/Kolkata'`, `digestTime` `'07:30'`.
- Every commit leaves `pnpm check` green and ends with the `Co-Authored-By:` trailer of the model that wrote it. On Windows, pass messages as PowerShell `@'…'@` here-strings.
- The PR title is `feat(worker): alert registration endpoints`, and the body says `Closes #9`.

## Review Focus

1. Two first PUTs for the same id with different secrets, arriving together. Exactly one may own the id, and the other gets `403` (D3). Test in Task 2.
2. A user changes their digest time at 08:00, after the 07:30 digest was sent. They must not get a second digest that day, so `last_digest_date` survives the PUT (D4). Test in Task 2.
3. A request with a valid secret for a different install id, or a malformed `Authorization` (`Basic …`, `Bearer` with spaces, a 42-character secret), must never be accepted. Tests in Task 3.
4. A body with `lat: 28.5512005` stores `28.551`, `-0.0004` stores `0` (never `-0`), and `NaN` or `Infinity` is rejected. Tests in Task 1.
5. A time zone that `Intl` accepts but that is not IANA (`+05:30`), and a removed place whose `place_state` would otherwise linger and keep a stale hysteresis state. Tests in Tasks 1 and 2.

## File structure

```
packages/aqi/src/registration.ts   InstallIdSchema, PlaceSchema, RegistrationSchema, MAX_PLACES,
                                   THRESHOLD_BANDS, roundCoord, types Place, Registration
packages/aqi/src/index.ts          + exports
packages/aqi/test/registration.test.ts
worker/migrations/0001_init.sql    + secret_hash, consent_at; index on updated_at
worker/src/auth.ts                 bearerSecret, sha256Hex, sameHash, idTag
worker/src/db.ts                   + getSecretHash, upsertRegistration, deleteRegistration,
                                     listRegistrations, deleteIdleRegistrations, StoredRegistration
worker/src/index.ts                + PUT/DELETE /v1/alerts/:installId
worker/test/registration.test.ts   db functions and routes
worker/test/fixtures.ts            + registration fixtures
docs/... README                    (Task 3 sync)
```

---

### Task 1: Shared schemas in `@airtruth/aqi`

**Files:**
- Create: `packages/aqi/src/registration.ts`, `packages/aqi/test/registration.test.ts`
- Modify: `packages/aqi/src/index.ts`

**Interfaces:**
- Consumes: `ProviderId`, `parseTimestamp` (`station.ts`).
- Produces:
  - `MAX_PLACES = 10`; `THRESHOLD_BANDS = ['poor', 'very_poor', 'severe'] as const`.
  - `roundCoord(x: number): number`: half away from zero to 3 decimals, never `-0`; `NaN` stays `NaN`.
  - `InstallIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/)`.
  - `PlaceSchema`: a discriminated union on `kind`. Both variants have `key`, `name` and `alerts: boolean` (D6, D7).
  - `RegistrationSchema`: a `z.strictObject` with `pushToken`, `tz`, `digestTime`, `digestEnabled: boolean`, `thresholdBand: z.enum(THRESHOLD_BANDS)`, `places` (0–10 entries, keys unique), and `consentAt` (D8).
  - Types `Place = z.output<typeof PlaceSchema>` and `Registration = z.output<typeof RegistrationSchema>`.

- [ ] **Step 1: Stub** `registration.ts` with the real constants, a `roundCoord` that returns `x`, and schemas that accept anything (`z.any()` cast to the right output type). Export them all from `index.ts`.

- [ ] **Step 2: Write the failing tests:**
  - `'a valid registration parses, with coordinates rounded to 3 decimals'`: a point at `28.5512005, 77.2735737` parses to `28.551, 77.274`. A station place keeps `provider` and `stationId`.
  - `test.each` over the rounding cases `[28.5512005, 28.551]`, `[-0.0004, 0]`, `[12.3456, 12.346]`, `[-12.3456, -12.346]`, `[90, 90]`: `'roundCoord(%d) is %d'`. Check `Object.is(roundCoord(-0.0004), 0)`. Avoid literal `…5` ties such as 12.3455: as a double it is 12.345499…, so it correctly rounds down.
  - Property: for every finite `fc.double({ min: -180, max: 180, noNaN: true })`, `|roundCoord(x) − x| ≤ 0.0005 + 1e-9`, and `roundCoord(x) * 1000` is within `1e-6` of an integer.
  - `test.each` over invalid registrations, each giving `success: false`:
    - push token `'abc'`;
    - `tz` of `'+05:30'`, `'Mars/Phobos'` or `''`;
    - `digestTime` of `'7:30'` or `'24:00'`;
    - 11 places;
    - two places with the same key;
    - a place key with a space;
    - a place without `alerts`;
    - a name of 41 characters, or blank after trim;
    - `lat` of `NaN`, `Infinity` or `91`;
    - an unknown provider;
    - `consentAt` with no offset;
    - an extra top-level key.
  - `'ExpoPushToken and ExponentPushToken are both accepted'`.
  - `'Asia/Calcutta and UTC are accepted time zones'`.
  - `'InstallIdSchema accepts 16–64 url-safe characters only'`: 15, 16, 64, 65 characters, and one with `/`.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/aqi exec vitest run test/registration.test.ts`. Expected: the invalid cases parse successfully against the stubs and the rounding cases return the input, so every test fails on an assertion.

- [ ] **Step 4: Implement** the schemas per D6–D8. `roundCoord(x) = (Math.sign(x) * Math.round(Math.abs(x) * 1000)) / 1000 + 0`. The trailing `+ 0` turns `-0` into `0` without masking `NaN`, as `|| 0` would. The `tz` check is a `.refine` that tries `new Intl.DateTimeFormat('en', { timeZone })`.

- [ ] **Step 5: Verify.** `pnpm --filter @airtruth/aqi test`, then `pnpm check`. Expected: both green.

- [ ] **Step 6: Commit** `feat(aqi): shared alert registration schemas`.

---

### Task 2: Schema columns and registration storage

**Files:**
- Modify: `worker/migrations/0001_init.sql`, `worker/src/db.ts`, `worker/test/fixtures.ts`
- Create: `worker/test/registration.test.ts`

**Interfaces:**
- Consumes: `Registration`, `bandIndex` (Task 1, `@airtruth/aqi`).
- Produces (`db.ts`):
  - `interface StoredRegistration { installId: string; pushToken: string; tz: string; digestTime: string; digestEnabled: boolean; thresholdIndex: number; places: Place[]; consentAt: string; lastDigestDate: string | null; updatedAt: string }` (D5).
  - `getSecretHash(db, installId): Promise<string | null>`
  - `upsertRegistration(db, installId, secretHash, reg: Registration, now: Date): Promise<'saved' | 'forbidden'>`:
    1. Read the stored `threshold_band`, if any.
    2. Run the D3 guarded upsert, which never touches `last_digest_date`. Zero changes → `'forbidden'`.
    3. On `'saved'`: if a stored threshold existed and differs from the new one, delete every `place_state` row of the install. Otherwise run `DELETE FROM place_state WHERE install_id = ? AND place_key NOT IN (SELECT value FROM json_each(?))` (D4).

    `updated_at` and `consent_at` are written as given (`now.toISOString()`; `reg.consentAt`).
  - `deleteRegistration(db, installId): Promise<void>`: a `db.batch` of the two `DELETE`s.
  - `listRegistrations(db, cursor: string | null = null, limit = 500): Promise<{ rows: StoredRegistration[]; nextCursor: string | null }>`.
    - Rows are ordered by `install_id`, with `install_id > cursor`.
    - Page fullness and `nextCursor` are computed on the raw fetched rows, before any are skipped. `nextCursor` is the last fetched id when `limit` rows came back, otherwise `null`. So a corrupt row can never end the paging early.
    - A row whose `places_json` does not parse is skipped and logged as `registration_corrupt { id }`.
  - `deleteIdleRegistrations(db, before: Date): Promise<number>` (the rows removed). One `db.batch`: first `DELETE FROM place_state WHERE install_id IN (SELECT install_id FROM registrations WHERE updated_at < ?)`, then the `registrations` delete. The order matters: the reverse would leave orphans.
  - Migration: `registrations` gains `secret_hash TEXT NOT NULL` and `consent_at TEXT NOT NULL`, plus `CREATE INDEX registrations_updated_at ON registrations (updated_at)`.

- [ ] **Step 1: Migration and stubs.** Edit `0001_init.sql`. Stub the five functions to return `null`, `'saved'` (without writing), nothing, `{ rows: [], nextCursor: null }` and `0`.

- [ ] **Step 2: Write the failing tests** in `test/registration.test.ts` (`beforeEach` clears `registrations`, `place_state` and `meta`):
  - `'migration adds secret_hash and consent_at'`: `PRAGMA table_info(registrations)` lists both, `NOT NULL`.
  - `'the first upsert stores the hash, places and the band index'`: the fixture `Registration` is `RegistrationSchema.parse(raw)`, since rounding happens in the schema, not in `db.ts`. Result `'saved'`. `getSecretHash` returns the hash. `listRegistrations` gives `thresholdIndex: 4` for `'very_poor'`, the parsed (rounded) places with their `alerts` flags, and `consentAt`.
  - `'a different secret is forbidden and changes nothing'`: the second upsert with hash B gives `'forbidden'`, and the stored push token is still A's (Review Focus 1).
  - `'two first upserts racing with different secrets: exactly one wins'`: `Promise.all` of both gives one `'saved'` and one `'forbidden'`.
  - `'an update keeps last_digest_date'`: set it with SQL, then upsert again with a new `digestTime`. The date is unchanged (Review Focus 2).
  - `'removed places lose their place_state; kept places keep it'`: insert `place_state` for keys `home` and `school`, then upsert with only `home`. Only `home`'s row remains (Review Focus 5).
  - `'deleteRegistration removes the row and its place_state, and is idempotent'`.
  - `'listRegistrations pages by cursor'`: with 5 rows and `limit = 2`, the pages are 2, 2 and 1. `nextCursor` is set, set, then `null`, and the ids are in ascending order.
  - `'a changed threshold resets every place_state row of the install'`: with `place_state` for `home`, an upsert changing `'very_poor'` to `'poor'` that keeps `home` leaves no row (D4).
  - `'a corrupt places_json row is skipped and logged, and paging still reaches the rows after it'`: with 3 rows, `limit = 2` and the middle row corrupt, page 1 has 1 row and a non-null `nextCursor`, and page 2 has the third row.
  - `'deleteIdleRegistrations removes rows idle 90 days, with their place_state'`: `updated_at` values at now − 91 d and now − 89 d, with `before = now − 90 d`, return `1`.

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/worker exec vitest run test/registration.test.ts`. Expected: the migration test passes. The rest fail on assertions (a `null` hash, empty pages, `'saved'` where `'forbidden'` was expected).

- [ ] **Step 4: Implement** per the Interfaces and D3–D5. Bind `digest_enabled` as `1` or `0`, and read it back as a boolean.

- [ ] **Step 5: Verify.** Worker tests and `pnpm check` are green. Then a mutation check: remove the `WHERE registrations.secret_hash = excluded.secret_hash` clause. The forbidden test and the race test must fail. Revert.

- [ ] **Step 6: Commit** `feat(worker): registration storage with an atomic first-PUT claim`.

---

### Task 3: Auth, the routes, and docs sync

**Files:**
- Create: `worker/src/auth.ts`
- Modify: `worker/src/index.ts`, `worker/test/registration.test.ts`, `worker/README.md`, `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`:
  - Task 8 Interfaces: D1–D12.
  - Task 9: it consumes `StoredRegistration` (`thresholdIndex`) and `listRegistrations`; the digest covers every place; `thresholdDecision` runs only on places with `alerts: true`.
  - Task 12: place keys match `^[A-Za-z0-9_-]{1,64}$`; names are capped at 40 characters, trimmed; `installId` is 32 url-safe characters.
  - Task 19: it sends every place with its `alerts` flag (not only `alerts: true`); the 7-day heartbeat (D10); a new install id with the new secret on 403, and the duplicate-push note (D11).
  - Task 21b: the policy names place labels (D6).

  Also `docs/superpowers/specs/2026-10-22-airtruth-design.md` (§11: what a registration stores, including place names and the bearer secret; §14: place labels as well as rounded coordinates leave the device when alerts are on), `docs/tech/2026-10-22-airtruth-1.0-technology.md` (route table, `registrations` columns, and the privacy line on names), `docs/tech/2026-10-22-airtruth-production-readiness.md` (the S9 row's Plan column gains `8`, for the consent field), and `docs/governance/accepted-risks.md` (S1: the worker half is closed here, and the app half closes in Task 19).

**Interfaces:**
- Produces:
  - `auth.ts`:
    - `bearerSecret(header: string | undefined): string | null` (D1);
    - `sha256Hex(text: string): Promise<string>`;
    - `sameHash(a: string, b: string): boolean` (`timingSafeEqual` over UTF-8 bytes, `false` on a length mismatch);
    - `idTag(installId: string): Promise<string>` (8 hex characters).
  - Routes `PUT /v1/alerts/:installId` and `DELETE /v1/alerts/:installId`, per D2, D3 and D9. The PUT has `bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'too large' }, 413, NO_STORE) })`. Without `onError`, Hono throws `HTTPException(413)`, and the app's own `onError` turns it into a 500. Both routes use `now()` from `createApp` deps for `updated_at`.

- [ ] **Step 1: Stub** `auth.ts` (`bearerSecret` returns `null`; the others return `''` or `false`) and both routes returning `503 {}`.

- [ ] **Step 2: Write the failing tests** (route block in `registration.test.ts`, through `createApp({ now: () => new Date(NOW_IST) }).request(...)`):
  - `'PUT with a new id and a bearer stores it: 204 no-store'`. Then `getSecretHash` equals `sha256Hex(SECRET_A)`.
  - `'PUT stores 28.5512005 as 28.551'`.
  - `'the same id with another secret is 403 and changes nothing'`.
  - `test.each` over authorization headers `[none, 'Basic xyz', 'Bearer', 'Bearer ' + 42 chars, 'Bearer ' + 44 chars, 'Bearer  ' + SECRET_A (two spaces), 'bearer ' + SECRET_A]`: `'Authorization %s is 401 with WWW-Authenticate'` (Review Focus 3). Lowercase `bearer` is rejected as deliberate strictness: RFC 9110 §11.1 makes the scheme case-insensitive, but the only client is our app, which always sends `Bearer`.
  - `'an install id outside 16–64 url-safe characters is 400, for PUT and for DELETE'`.
  - `'an invalid push token is 400 with zod issues'`: `body.error === 'invalid registration'`, and `body.issues[0].path` includes `'pushToken'`.
  - `'11 places is 400'`. `'a non-JSON body is 400 invalid json'`. `'a 17 KB body is 413'`.
  - `'a wrong secret is 403 even when the body is invalid'` (D2 order).
  - `'DELETE is 204 twice and removes place_state'`.
  - `'DELETE of an unknown id is 204 with any secret; without a header it is 401'`.
  - `'DELETE with the wrong secret is 403 and deletes nothing'`.
  - `'logs carry the id tag only'`: across a PUT, a 403 and a DELETE, no `console.log` line contains the install id, either secret, the push token or `28.551`. Each has `event` and an 8-character `id`.

- [ ] **Step 3: Run to verify failure.** Expected: the status assertions fail (`503`), with every earlier test still green.

- [ ] **Step 4: Implement** `auth.ts` and the routes.

- [ ] **Step 5: Smoke test.**
  1. Delete `worker/.wrangler/state`, then `pnpm --filter @airtruth/worker exec wrangler d1 migrations apply DB --local`, then `pnpm --filter @airtruth/worker dev` in the background.
  2. `curl -i -X PUT` a valid registration with `SECRET_A`: `204`. The same request with `SECRET_B`: `403`. `DELETE` with `SECRET_A`, twice: `204` both times.
  3. Stop the server (and any `workerd` process started from this worktree), then delete `worker/.wrangler/state`.

- [ ] **Step 6: Docs.** Make the edits in the Modify list. The master plan's Task 8 Interfaces take D1–D12. The accepted-risks S1 row reads: "the worker half is closed by Task 8; the app half (secret in `expo-secure-store`, sent as `Bearer`) is open until Task 19."

- [ ] **Step 7: Verify and commit.** `pnpm check` is green. Commit `feat(worker): authenticated PUT and DELETE /v1/alerts/:installId; sync plan, spec and docs`. Push with `git push -u origin feat/alert-registration`, and open the PR `feat(worker): alert registration endpoints` with `Closes #9`. The body lists D1–D12 and P1–P4, and flags D6 (place names leave the device), D10 and D11 for the owner. Write the body to a file for `gh pr create --body-file`.
