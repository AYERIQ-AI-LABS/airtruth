# Task 22 Step 0: Environments and Pipelines — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A staging and a production worker on Cloudflare, each with its own D1, rate-limit namespaces and config signing key. CI deploys staging on every merge to `main` and production on `v*` tags or a manual run. EAS `preview` builds talk to staging and `production` builds to production. The remote-config checks deferred from Task 11b run over HTTPS on staging. Issue #15.

**Architecture:** One `worker/wrangler.toml`: its top level is production (`airtruth`), and `[env.staging]` (`airtruth-staging`) declares every binding again, because wrangler does not inherit bindings into an environment. A Node test reads both through wrangler's own `unstable_readConfig`, so it sees exactly what `deploy` sees. `app/app.config.ts` becomes a function of `APP_VARIANT`, which each `eas.json` profile sets. `.github/workflows/deploy-worker.yml` applies D1 migrations and then runs `wrangler deploy`. `.github/workflows/release.yml` checks and queues the production EAS build on tags.

**Tech Stack:** wrangler 4.152.0 (lockfile), `node:test`, Jest (`jest-expo`), GitHub Actions, EAS Build.

**Spec:** master plan `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 22 Step 0 and its Interfaces (E1, E6); `docs/tech/2026-10-22-airtruth-production-readiness.md` E1, E6; Task 11b plan D18 and second code review M8 (staging signs with its own key); Task 7 plan D9 (Workers Free CPU) and D10 (D1 statement size); `docs/governance/cloudflare-rate-limits.md` (shared counters); issue #15 and its comment (rate-limit namespaces, `CONFIG_SIGNING_KEY`). Readiness ids: **E1, E6** (closed by this PR).

## Probe findings

Baseline: `main` at `7d47396`. Branch `ci/environments`, worktree `.claude/worktrees/task22-env`.

1. **P1: wrangler is not logged in** on this machine. The repository has only the Pages-scoped `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets, and the token cannot deploy Workers or touch D1.
2. **P2: wrangler does not inherit bindings into an environment.** Resolving `--env staging` with no `[env.staging]` block gives name `airtruth-staging` but production's D1 (`airtruth`) and rate-limit namespaces `1001`/`1002`; `d1_databases`, `ratelimits` and `analytics_engine_datasets` must each be declared again. `observability` and `triggers` are inherited. Probed with `unstable_readConfig({ config: 'wrangler.toml', env: 'staging' })`, which wrangler 4.152.0 exports.
3. **P3: GitHub Environments are not available** for a private repository on the free org plan. `GET /repos/…/environments` returns `[]`, and the protection rules need a paid plan or a public repository. So `docs/governance/branch-protection.md` § Environments cannot be applied yet.
4. **P4: the remote config is already seeded.** `migrations/0001_init.sql` inserts `meta.config` (`minAppVersion` `1.0.0`). `/v1/config` therefore needs only `CONFIG_SIGNING_KEY` to answer 200. Changing the config is one `wrangler d1 execute … --remote` `UPDATE`.
5. **P5: `expo-updates` is not installed.** Update channels, `runtimeVersion` and `updates.url` need it and a new native build. They belong to Step 4b (rollback drill), not here.
6. **P6: `appVersionSource: "local"` with a dynamic `app.config.ts`.** EAS cannot write an incremented `versionCode` back into a TypeScript config, so the master plan's `autoIncrement` cannot work with a local version source. That is a Step 4 decision.
7. **P7: `jest.setup.js` mocks `expo-constants` with `app.config.ts`'s default export**, and `jestSetup.test.ts` pins "no `workerUrl`". The default export with `APP_VARIANT` unset must therefore keep having no worker URL and the production public key.
8. **P8: `0001_init.sql` is "edited in place until the first deploy"** (`worker/README.md`). This step is the first deploy, so from now on the file is frozen.

## Decisions

Rows marked **(owner)** were the owner's calls on 29 October 2026. The other rows take the recommended option.

| #   | Question | Decision |
| --- | -------- | -------- |
| D1  | Worker host **(owner)** | `workers.dev`: `https://airtruth.<subdomain>.workers.dev` (production) and `https://airtruth-staging.<subdomain>.workers.dev` (staging). `<subdomain>` is the account's workers.dev subdomain, read after login (Task 1). A custom domain would mean moving ayeriq.com's DNS off Netlify. `workers_dev = true` and `preview_urls = false` are explicit in both environments. |
| D2  | Workers plan **(owner)** | Free. Measure on staging: tail at least two cron runs and one cold `/v1/aqi` refresh, and look for `exceededCpu`. Move to Paid only if it shows. Record the result in accepted-risks (Task 7, D9). |
| D3  | When production first exists **(owner)** | Now. Both D1 databases are created in this step. `deploy-worker.yml` deploys production on `v*` tags and on a manual run from `main`. Production's first deploy and its `/v1/config` 200 check are part of this step. |
| D4  | Staging bindings (P2) | `[env.staging]`: name `airtruth-staging`; D1 binding `DB` → database `airtruth-staging` with its own id; `RL_ALERTS` namespace `2001`, `RL_READ` namespace `2002`, with production's limits; Analytics Engine dataset `airtruth_staging`. Pinned by `worker/scripts/envs.test.mjs`. |
| D5  | Staging key pair | A separate pair (Task 11b D18, M8). The private key is generated and piped straight into `wrangler secret put CONFIG_SIGNING_KEY --env staging`, never printed or written to disk. That is safe to do from this session because a staging-signed body is accepted only by `development` and `preview` builds. The public key goes into `app.config.ts`. **Production's private key stays with the owner**, who sets it from their password manager. |
| D6  | App variants (P7) | `APP_VARIANT` ∈ `development`, `preview`, `production`; unset or empty means `local`. `local`: no `workerUrl`, the production public key (today's behaviour, so Jest and `pnpm start` without the variable are unchanged). `development` and `preview`: the staging URL and the staging key. `production`: the production URL and key. Any other value throws when the config loads, so a mistyped profile fails the build instead of shipping without a worker. Same package id in every variant, so a preview build replaces the dev build on a phone. That keeps one FCM setup for Task 19. |
| D7  | `eas.json` | `development` gets `env.APP_VARIANT: development` (`development-simulator` inherits it). New `preview`: internal distribution, Android `apk`, `APP_VARIANT: preview`. New `production`: `APP_VARIANT: production`, Android `app-bundle`. No `channel` (P5) and no `autoIncrement` (P6): Step 4 decides both. **Decided 17 December:** `appVersionSource: "remote"` and `autoIncrement` on `production` only. |
| D8  | CI secrets (P3) | Repository secrets, because environments are unavailable: `CLOUDFLARE_WORKERS_API_TOKEN` (a new token: Account → Workers Scripts Edit and D1 Edit, this account only), so the Pages token stays Pages-only, and `EXPO_TOKEN` for `release.yml`. The existing `CLOUDFLARE_ACCOUNT_ID` is reused. Without a token, the deploy job prints a notice and stays green, as `site.yml` does. Production is guarded by "tag, or a manual run whose ref is `main`"; there is no required reviewer until the repository is public (#51). That goes in accepted-risks. |
| D9  | Deploy order | Install → worker typecheck and tests → `wrangler d1 migrations apply DB --remote [--env staging]` → `wrangler deploy [--env staging]` → smoke. The wrangler is the lockfile's (`pnpm --filter @airtruth/worker exec wrangler`), not `wrangler-action`, so one version is in use and there is no new third-party action. One concurrency group per target, never cancelled mid-deploy. Paths for the `main` trigger: `worker/**`, `packages/aqi/**`, `pnpm-lock.yaml`, the workflow. |
| D10 | Smoke check | `GET /v1/health`: 200 passes; 503 is a warning annotation, because a fresh deploy answers 503 until its first cron (Task 9b owner decision); anything else fails the job. `/v1/config` is not smoke-tested in CI, because a missing secret is an owner action, not a deploy fault. Task 5 checks it by hand. |
| D11 | Frozen migrations (P8) | `envs.test.mjs` pins the SHA-256 of `0001_init.sql`. A later schema change is a new numbered file; changing the pin needs a reviewer to see the reason. |
| D12 | `release.yml` | On `v*` tags: `pnpm check`, then `pnpm dlx eas-cli@<exact version> build --profile production --platform android --non-interactive --no-wait`, which prints the build URL. The SBOM is deferred to 1.1 (#39, S5). It needs the Android upload key on EAS, which the owner's first interactive production build creates (Step 4); until then a tag run fails at the build step, and the README says so. It skips with a notice when `EXPO_TOKEN` is unset. |
| D13 | `OAQ_API_KEY`, `EXPO_ACCESS_TOKEN` | Not set: #50 has not been sent, and the keyless handshake works (Task 6). `EXPO_ACCESS_TOKEN` is needed only with Expo's enhanced push security, which is off. The worker README says when to add each. |

## Global Constraints

- `OAQ_API_KEY` and production `CONFIG_SIGNING_KEY` never pass through a session, a log or the repository (CLAUDE.md; Task 9b).
- Staging and production share no D1, rate-limit namespace, Analytics Engine dataset or signing key.
- Third-party actions are pinned to a commit SHA and listed in `docs/governance/branch-protection.md` (no new ones are planned).
- Invocation logs stay off in both environments (PR #94; privacy policy).
- Keep the plan and spec in sync: the master plan's Task 22 Step 0 text, `worker/README.md`, `app/README.md`, branch-protection, accepted-risks and readiness E1/E6 are updated in this PR.

## Review Focus

1. **Staging silently using production's D1 or rate limits** because a binding was not redeclared (P2): `envs.test.mjs` compares the resolved configs.
2. **A store build without a worker, or with the staging key**, from a mistyped or missing `APP_VARIANT`: the variant tests and the `eas.json` test.
3. **`0001_init.sql` edited after the first deploy**, so the remote schema drifts without an error: the hash pin (D11).
4. **A production deploy from a branch** through the manual run: the workflow refuses unless the ref is `main` (checked by hand in Task 5, step 6).
5. **A deploy that ships code before its migration**: migrations run first, and a failed migration stops the job before `wrangler deploy` (Task 3).

---

### Task 0: Owner actions (before Task 1)

- [x] **O1:** In the VS Code prompt, run `! pnpm --dir worker exec wrangler login` and approve in the browser. Expected after: `pnpm --dir worker exec wrangler whoami` shows the account.
- [x] **O2:** (Done 30 October, as a custom token: Workers Scripts Edit and D1 Edit, this account only.) Create a Cloudflare API token from the "Edit Cloudflare Workers" template, plus **Account → D1 → Edit**, limited to this account. Add it as the repository secret `CLOUDFLARE_WORKERS_API_TOKEN`.
- [x] **O3 (after Task 5, step 2, when production exists):** `pnpm --dir worker exec wrangler secret put CONFIG_SIGNING_KEY`, pasting production's private key from the password manager.
- [ ] **O4 (can wait until Step 4):** an Expo robot access token as the repository secret `EXPO_TOKEN`.

### Task 1: Worker environments

**Files:**
- Modify: `worker/wrangler.toml`, `worker/package.json` (`test`: `vitest run && node --test "scripts/*.test.mjs"`)
- Create: `worker/scripts/envs.test.mjs`

**Interfaces:**
- Produces: workers `airtruth` and `airtruth-staging`; D1 `airtruth` and `airtruth-staging` (real ids); the account `<subdomain>` that Tasks 2, 3 and 5 use.

- [x] **Step 1: Write the failing tests** in `worker/scripts/envs.test.mjs` (`node:test`, `node:assert/strict`). `resolved(env)` wraps `unstable_readConfig({ config: 'wrangler.toml', env }, { hideWarnings: true })`, with `cwd` set to `worker/`.

```js
test('staging is its own worker with its own D1', ...);
// prod.name === 'airtruth', staging.name === 'airtruth-staging'
// both have one d1 binding 'DB'; database_name 'airtruth' / 'airtruth-staging'
// both ids match a UUID, neither is '00000000-0000-0000-0000-000000000000', ids differ
test('staging rate limits use their own namespaces with the same limits', ...);
// names RL_ALERTS, RL_READ in both; staging namespace ids 2001/2002, prod 1001/1002;
// simple limits equal per name (60/60 and 300/60)
test('staging writes metrics to its own dataset', ...);
// binding METRICS; dataset 'airtruth' vs 'airtruth_staging'
test('both environments keep invocation logs off and the 15-minute cron', ...);
// observability.enabled true, observability.logs.invocation_logs false, triggers.crons ['*/15 * * * *']
test('both are served on workers.dev only, with no preview URLs', ...);
// workers_dev true, preview_urls false
test('0001_init.sql is frozen after the first deploy (D11)', ...);
// sha256(readFileSync('migrations/0001_init.sql')) === '<hash of the file at this commit>'
```

- [x] **Step 2: Run** `pnpm --filter @airtruth/worker exec node --test "scripts/*.test.mjs"`. Expected: the first, second, third and fifth tests FAIL on assertions (staging resolves production's bindings, the placeholder id, no `workers_dev` key); the fourth and the hash test PASS.

- [x] **Step 3: Create the databases** (needs O1): `pnpm exec wrangler d1 create airtruth` and `pnpm exec wrangler d1 create airtruth-staging`. Read `<subdomain>` from `GET /accounts/{id}/workers/subdomain` (`wrangler whoami` shows the account id), or register one in the dashboard if the account has none, and **ask the owner before registering**, because the name is public and permanent in shipped builds.

- [x] **Step 4: Edit `wrangler.toml`.** Put the real production id at the top level, plus `workers_dev = true` and `preview_urls = false`. Add `[env.staging]` with D4's bindings (`[[env.staging.d1_databases]]`, `[[env.staging.ratelimits]]`, `[[env.staging.analytics_engine_datasets]]`). Replace the placeholder comment with one saying the ids are real and that local runs and tests use them only as keys. Then `pnpm --filter @airtruth/worker test`. Expected: the node tests and the existing vitest suite PASS (the vitest plugin still runs against a local D1).

- [x] **Step 5: Deploy staging and create its key.** From `worker/`: `wrangler d1 migrations apply DB --remote --env staging`, then `wrangler deploy --env staging`. Then the D5 pipe: a one-line `node` script imports `generateConfigKey` from `scripts/config-key.ts`, writes only `privateKey` to stdout into `wrangler secret put CONFIG_SIGNING_KEY --env staging`, and writes `publicKey` to stderr, which Task 2 takes. Expected: `curl -i https://airtruth-staging.<subdomain>.workers.dev/v1/config` → 200 with `X-Config-Signature`.

- [x] **Step 6: Commit** `ci(worker): staging and production wrangler environments`.

### Task 2: App variants and EAS profiles

**Files:**
- Modify: `app/app.config.ts`, `app/eas.json`, `app/__tests__/appConfig.test.ts`, `app/jest.setup.js` (comment only)
- Create: `app/__tests__/easConfig.test.ts`

**Interfaces:**
- Consumes: `<subdomain>` and the staging public key (Task 1, step 5).
- Produces, from `app/app.config.ts`:
  - `type AppVariant = 'local' | 'development' | 'preview' | 'production'`
  - `appVariant(raw: string | undefined): AppVariant`
  - `appConfigFor(variant: AppVariant): ExpoConfig`
  - `WORKER_URLS: { staging: string; production: string }`
  - `CONFIG_PUBLIC_KEYS: { staging: string; production: string }`
  - `default`: `appConfigFor(appVariant(process.env.APP_VARIANT))`

- [x] **Step 1: Write the failing tests.**

```ts
// appConfig.test.ts (existing tests stay, they now read the default = local)
test('APP_VARIANT unset or empty is local: no workerUrl, the production public key', ...);
test.each(['development', 'preview'])('%s talks to staging with the staging key', ...);
// extra.workerUrl === WORKER_URLS.staging, extra.configPublicKey === CONFIG_PUBLIC_KEYS.staging
test('production talks to production with the production key', ...);
// extra.configPublicKey === 'UmDmbB-RlET6ug895Fy8uETuUwL59kMzSgDvb3ZtDJE'
test('an unknown APP_VARIANT throws, naming the value', ...); // appVariant('prod') throws /prod/
test('every worker URL is an https origin that workerUrlFrom keeps as is', ...);
// workerUrlFrom({ workerUrl: u }) === u for both; staging host starts with 'airtruth-staging.'
test('staging and production keys differ and are 43 base64url characters', ...);
test('every variant keeps the ids, plugins and Android settings of local', ...);
// appConfigFor(v) equals appConfigFor('local') except extra.workerUrl and extra.configPublicKey

// easConfig.test.ts
test('each build profile sets its APP_VARIANT', ...);
// development → 'development'; development-simulator extends development;
// preview → 'preview'; production → 'production'
test('preview is an internal APK and production an app bundle', ...);
// preview: distribution 'internal', android.buildType 'apk'; production: android.buildType 'app-bundle'
test('no profile sets a channel or autoIncrement yet (P5, P6)', ...);
test('the version source stays local', ...); // cli.appVersionSource === 'local'
```

- [x] **Step 2: Run** `pnpm --filter @airtruth/app exec jest __tests__/appConfig.test.ts __tests__/easConfig.test.ts`. Expected: FAIL on missing exports and assertions.

- [x] **Step 3: Implement** `app.config.ts` per the Interfaces and D6, with `appConfigFor` spreading the shared object and setting only `extra.workerUrl` (omitted for `local`) and `extra.configPublicKey`; then `eas.json` per D7. Update the comment in `jest.setup.js` that says `workerUrl` stays absent, so it explains why: the default export is the `local` variant.

- [x] **Step 4: Run** the two files, then `pnpm --filter @airtruth/app test`. Expected: PASS, and `jestSetup.test.ts` passes unchanged.

- [x] **Step 5: Commit** `feat(app): build variants point preview at staging and production at production`.

### Task 3: `deploy-worker.yml`

**Files:**
- Create: `.github/workflows/deploy-worker.yml`

**Interfaces:**
- Consumes: secrets `CLOUDFLARE_WORKERS_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; `<subdomain>`.

Configuration, not code, so there is no unit test. Task 5 proves it on GitHub.

- [x] **Step 1: Write the workflow** per D8–D10.
  - Triggers: `push` to `main` with D9's paths; `push` of tags `v*`; `workflow_dispatch` with input `target`, a choice of `staging` or `production`.
  - `permissions: contents: read`.
  - A first step sets `TARGET`: `production` for a tag or a dispatch of `production`, otherwise `staging`. It fails with `::error::` when the dispatch target is `production` and `github.ref != 'refs/heads/main'`.
  - `concurrency: deploy-worker-<target>`, `cancel-in-progress: false`. Compute the target in the `concurrency` expression from the same inputs.
  - Setup as in `ci.yml` (the same pinned `pnpm/action-setup` SHA).
  - `pnpm --filter @airtruth/worker typecheck` and `test`.
  - Then, guarded by a non-empty token as in `site.yml`, the migrations and deploy commands with `--env staging` for staging only.
  - Finally the D10 smoke check with `curl -s -o body -w '%{http_code}'`.

- [x] **Step 2: Check it** with `pnpm exec prettier --check .github/workflows/deploy-worker.yml`, then `pnpm check`. Expected: green.

- [x] **Step 3: Commit** `ci(ci): deploy the worker to staging on main and to production on tags`.

### Task 4: `release.yml`

**Files:**
- Create: `.github/workflows/release.yml`

- [x] **Step 1: Write the workflow** per D12.
  - Trigger: `push` of tags `v*`.
  - `permissions: contents: read`.
  - Setup as in `ci.yml`, then `pnpm check`.
  - The EAS step runs from `app/` with `EXPO_TOKEN` from secrets and skips with a notice when it is unset. The eas-cli version is pinned exactly: take the current version that is at least one day old (pnpm's release age).

- [x] **Step 2:** `pnpm check`. Expected: green.

- [x] **Step 3: Commit** `ci(release): check and queue the production Android build on v tags`.

### Task 5: First deploys and on-account checks

Manual. Each result goes into the PR body and the master plan's Step 0 (Task 6).

- [x] **Step 1:** (Skipped by a ledgered ruling: only `app/` changed after the staging deploy, so staging already ran the final worker code.) Staging was deployed in Task 1, step 5. Redeploy it from this branch, so it runs the final code: `wrangler deploy --env staging`.

- [x] **Step 2: Production deploy.** `wrangler d1 migrations apply DB --remote`, then `wrangler deploy`. Then the owner does O3.

- [x] **Step 3: HTTPS checks on both.** Expected:
  - `curl -i https://<host>/v1/config` → 200 with `X-Config-Signature`.
  - The signature verifies against that environment's public key, using `verifyConfig`-equivalent code from `worker/scripts/config-key.ts`'s test helpers or `@noble/ed25519` in a one-off node script. Staging's body must **not** verify against the production key.
  - `/v1/health` → 200 after the first cron (up to 15 minutes).
  - `/v1/session` → 200.

- [x] **Step 4: D10 and CPU (D2).** Tail each environment with `wrangler tail --env staging --format json` through two cron runs and one cold `/v1/aqi/cpcb/<id>`. Expected: `/v1/health` lists no failed provider, so the CPCB row was written. Record each invocation's `outcome` (`ok` or `exceededCpu`). If `exceededCpu` appears, stop and ask the owner about Paid.

- [x] **Step 5: Preview build and remote-config checks (Task 11b D18).** Run `eas build --profile preview --platform android` and install the APK on the owner's phone over adb. Then:
  - (a) The app shows live data, and `/v1/session` is used (wrangler tail shows it).
  - (b) Run `UPDATE meta SET value = json_set(value, '$.minAppVersion', '9.0.0') WHERE key = 'config'` on staging. After a cold start (or once the hourly check is due), the block screen shows within 5 minutes of foregrounding.
  - (c) Set it back to `1.0.0`; the tabs return within 5 minutes (the 5-minute retry while blocked).
  - (d) Repeat the Task 11b gate, banner and data path checks: `dataPath` `proxy` → the stations come from the worker; a maintenance message → the banner.
  - Restore staging's config exactly as seeded.

- [x] **Step 6: Pipeline proof (after merge).** Done 30 October: all three results as expected (master plan Step 0, as built).
  - The merge itself is the "trivial change": the run on `main` deploys staging, and the smoke check passes.
  - Run the workflow manually with `production` from `main` → it deploys.
  - Run it with `production` from a branch → it fails at the ref check.

### Task 6: Documents

**Files:**
- Modify: `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` (Task 22 Step 0 as built, with D1–D13 in short; Step 4 notes P5/P6 open), `worker/README.md` (§ Deploy rewritten: environments, which secrets each needs, CI, frozen migrations, how to change the config), `app/README.md` (`APP_VARIANT`, the preview build), `docs/governance/branch-protection.md` (§ Environments: not available while private, so repository secrets with production guarded by ref; the secrets list), `docs/governance/accepted-risks.md` (D8's missing reviewer; the D2 measurement replacing the Task 7 D9 row's "revisit"), `docs/tech/2026-10-22-airtruth-production-readiness.md` (E1 and E6 closed, with dates)

- [x] **Step 1: Edit** the files above, with the results from Task 5.
- [x] **Step 2:** `pnpm check`. Expected: green.
- [x] **Step 3: Commit** `docs(docs): Task 22 step 0 environments as built`.
- [x] **Step 4:** Open the PR titled `chore(release): staging and production environments, worker deploy pipeline` (the title #15 names) with `Closes #15`, and tick both of #15's checklist items.
