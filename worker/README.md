# worker

The Cloudflare Worker (Hono + D1) behind AirTruth. Today it serves these
routes:

- `GET /v1/session` performs the OAQ handshake (with the API key, when one
  is set) and hands the app the short-lived signature, so the key never
  ships in the app.
- `GET /v1/aqi/:provider/:stationId` returns one station's computed AQI,
  band, dominant pollutant, `capped`/`complete`/`stale` flags and reading
  age, for the 1.1 home screen widgets. It reads the five OAQ feeds from a
  D1 cache refreshed at most every 15 minutes; a provider whose feed fails
  keeps its previous stations. `404` is an unknown station; `502` means
  that provider has never been fetched.

- `PUT /v1/alerts/:installId` and `DELETE /v1/alerts/:installId` store and
  remove an alert registration: push token, digest time and time zone,
  threshold band, places (rounded coordinates or station ids, with their
  labels) and the consent time. Each install proves ownership with
  `Authorization: Bearer <secret>` (43 base64url characters); the worker
  keeps only its SHA-256, and the first PUT claims the id. The request
  schema is `RegistrationSchema` in `@airtruth/aqi`.
- `GET /v1/feeds/latest` serves every cached station in one response, for
  the app's proxy data path (A1).
- `GET /v1/config` serves the remote config byte for byte, with an Ed25519
  signature in `X-Config-Signature` (A3).
- `GET /v1/health` reports D1 and the ages of the last feed round and cron
  run, for the uptime monitor (R2).

Every route, status code and header is in `docs/api/worker-v1.md`. Every
route has a per-IP rate limit (`RL_ALERTS`, `RL_READ` in `wrangler.toml`;
see `docs/governance/cloudflare-rate-limits.md`). Logs are JSON lines
written only through `src/log.ts`, and counts go to Workers Analytics
Engine (`METRICS`).

The 15-minute cron (`[triggers]` in `wrangler.toml`) sends each
registration's morning digest once per local day and a threshold push when a
place with alerts on crosses up into its threshold band, through the Expo
Push API (`EXPO_ACCESS_TOKEN` is optional: needed only with Expo's enhanced
push security). Only fresh readings count; when no place has one, the digest
says so. A device Expo reports as unregistered is deleted, at once from the
push ticket or 15 minutes later from its receipt. A lock in D1 (`cron_lock`)
skips a tick delivered twice.

To run the cron locally: `pnpm exec wrangler dev --test-scheduled`, then
`curl "http://localhost:8787/__scheduled?cron=*/15+*+*+*+*"`.

Every route lives under `/v1/`. If the worker cannot get a session with more
than 30 minutes left, `/v1/session` answers `502` and the app uses OAQ's
keyless handshake instead.

## Test

```bash
pnpm --filter @airtruth/worker test       # runs inside workerd, against a local D1
pnpm --filter @airtruth/worker typecheck
```

Tests never touch the network: `fetch` and the clock are passed in.

## Run locally (no Cloudflare account needed)

```bash
cd worker
pnpm exec wrangler d1 migrations apply DB --local
pnpm dev                                   # wrangler dev on http://localhost:8787
curl -i http://localhost:8787/v1/session
curl -i http://localhost:8787/v1/aqi/cpcb/103
curl -i http://localhost:8787/v1/feeds/latest
curl -i http://localhost:8787/v1/config
curl -i http://localhost:8787/v1/health
```

Without a key the worker uses OAQ's keyless handshake. To test with a key,
put `OAQ_API_KEY=...` in `worker/.dev.vars`, which is gitignored. Never
commit the key. `/v1/config` needs `CONFIG_SIGNING_KEY=...` there too: make
a throwaway pair with `node worker/scripts/gen-config-key.mjs` (from the repo
root) and delete it afterwards.

`migrations/0001_init.sql` is edited in place until the first deploy. After
editing it, delete `worker/.wrangler/state` before applying again: local D1
records `0001` as applied and would skip your change.

## Deploy

Two workers on the `ayeriq-ai` workers.dev subdomain (Task 22 step 0):

| Environment | Worker             | URL                                              | D1                 | Deployed by                                                                                     |
| ----------- | ------------------ | ------------------------------------------------ | ------------------ | ----------------------------------------------------------------------------------------------- |
| production  | `airtruth`         | `https://airtruth.ayeriq-ai.workers.dev`         | `airtruth`         | a `v*` tag on a commit on `main`, or a manual `deploy-worker` run with `production` from `main` |
| staging     | `airtruth-staging` | `https://airtruth-staging.ayeriq-ai.workers.dev` | `airtruth-staging` | every push to `main` that touches the worker, `packages/aqi` or the lockfile                    |

The top level of `wrangler.toml` is production and `[env.staging]` is
staging, so every wrangler command for staging takes `--env staging`.
Staging has its own D1, rate-limit namespaces (2001, 2002) and metrics
dataset (`airtruth_staging`); `scripts/envs.test.mjs` checks that none of
them falls back to production's.

`.github/workflows/deploy-worker.yml` runs the worker's typecheck and tests,
applies the D1 migrations, deploys, and then checks `/v1/health` (200 passes;
503 warns, because a new worker answers 503 until its first cron; anything
else fails). It needs two repository secrets: `CLOUDFLARE_WORKERS_API_TOKEN`
(a custom token for this account only: Workers Scripts Edit and D1 Edit) and
`CLOUDFLARE_ACCOUNT_ID`. Without the token it tests and skips the deploy.

Secrets, set once per worker with `pnpm exec wrangler secret put <NAME>`
(add `--env staging` for staging):

- `CONFIG_SIGNING_KEY`: the private half of the remote config key pair.
  Each environment has its own pair, so a staging config never verifies in a
  production build (Task 11b, D18). The public halves are in
  `app/app.config.ts` `CONFIG_PUBLIC_KEYS`. For a new pair, pipe the
  private key straight into the secret store so it is never shown:
  `node --experimental-strip-types -e "import('./scripts/config-key.ts').then(async (m) => { const k = await m.generateConfigKey(); process.stderr.write(k.publicKey + '\n'); process.stdout.write(k.privateKey); })" | pnpm exec wrangler secret put CONFIG_SIGNING_KEY --env staging`.
  Production's private key lives only in the secret store and the owner's
  password manager; rotation is in Task 24's `secret-rotation.md`. Without
  this secret `/v1/config` answers 503.
- `OAQ_API_KEY`: only for the OAQ session proxy (see the root README for
  how to get a key). Set on staging and production since 1 January 2027.
  The key expires on 1 January 2028. Regenerating it on the OAQ account page
  invalidates the old key at once, so set the new one on both workers in the
  same sitting (#148).
- `EXPO_ACCESS_TOKEN`: optional, needed only with Expo's enhanced push
  security. Not set yet.

The remote config is the `config` row of the `meta` table, seeded by
`migrations/0001_init.sql`. Change it on staging first:

```bash
pnpm exec wrangler d1 execute DB --remote --env staging --command "UPDATE meta SET value = json_set(value, '$.maintenanceMessage', 'Back soon') WHERE key = 'config'"
```

Applied migrations are frozen: every schema change is a new numbered file in
`migrations/`, never an edit to an applied one (`scripts/envs.test.mjs` pins
the hash of `0001_init.sql`).
