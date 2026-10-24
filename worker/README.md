# worker

The Cloudflare Worker (Hono + D1) behind AirTruth. Today it serves one
route, `GET /v1/session`: it performs the OAQ handshake (with the API key,
when one is set) and hands the app the short-lived signature, so the key
never ships in the app. Later tasks of
[the 1.0 plan](../docs/superpowers/plans/2026-10-22-airtruth-1.0.md) add the
station AQI endpoint, alert registration, the 15-minute scheduler and Expo
push.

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
```

Without a key the worker uses OAQ's keyless handshake. To test with a key,
put `OAQ_API_KEY=...` in `worker/.dev.vars`, which is gitignored. Never
commit the key.

`migrations/0001_init.sql` is edited in place until the first deploy. After
editing it, delete `worker/.wrangler/state` before applying again: local D1
records `0001` as applied and would skip your change.

## Deploy (needs a Cloudflare account)

1. `pnpm exec wrangler d1 create airtruth`, then copy the `database_id` it
   prints into `wrangler.toml` in place of the all-zero placeholder.
2. `pnpm exec wrangler d1 migrations apply DB --remote`
3. `pnpm exec wrangler secret put OAQ_API_KEY` (see the root README for how
   to ask OAQ for a key).
4. `pnpm exec wrangler deploy`

After the first deploy, every schema change is a new numbered file in
`migrations/`, never an edit to an applied one.
