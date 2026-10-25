# Cloudflare rate limits (S2)

How the worker limits abuse in 1.0, and what to change when a custom domain arrives.

## What is enforced

The worker uses the **Workers Rate Limiting binding** (`[[ratelimits]]` in `worker/wrangler.toml`), applied by `worker/src/ratelimit.ts` before any route handler runs. A limited request costs no D1 call, and a refused PUT body is never read.

| Binding     | Namespace | Limit               | Routes                                                                |
| ----------- | --------- | ------------------- | --------------------------------------------------------------------- |
| `RL_ALERTS` | `1001`    | 60 per 60 s per IP  | `/v1/alerts/*`                                                        |
| `RL_READ`   | `1002`    | 300 per 60 s per IP | `/v1/session`, `/v1/aqi/*`, `/v1/feeds/*`, `/v1/config`, `/v1/health` |

- **Over the limit:** `429 {"error":"rate_limited"}` with `Retry-After: 60` and `Cache-Control: no-store`, plus a `rate_limited` metric (blob1 = route label).
- **Key:** the `CF-Connecting-IP` header. Requests without it share one bucket, `unknown`. That only happens in local runs and tests; Cloudflare always sets the header in production.
- **Shared counters:** bindings with the same `namespace_id` on one account share counters, even across Workers, so staging and production need different ids (Task 22).

## Why not WAF rules

1.0 runs on `workers.dev`, which has no zone of ours, and dashboard WAF rate-limiting rules need a zone. Even with a zone, the Free plan allows one WAF rate-limit rule with a 10-second period. The binding works on `workers.dev` and costs nothing extra.

## What the limits are and are not

- **Approximate.** Counts are kept per Cloudflare location and are eventually consistent, so a burst can pass more than the limit before it takes effect. A strict global limit would need a Durable Object, which is not worth it for abuse ceilings.
- **Per IP, not per user.** Indian mobile carriers put many subscribers behind one CGNAT address, so many real users can share one IP. 300 a minute is far above what one phone sends (one session, one config and a few widget reads an hour), but a busy CGNAT exit could reach it. The limits are ceilings against abuse, not quotas.
- **Watching for false positives:** the `rate_limited` metric by route shows them. If real users hit the read limit, raise it in `wrangler.toml` and redeploy; no app change is needed.

## When a custom domain exists

Once the worker moves to its own domain (spec §11 recommends one before the iOS release), consider a WAF rate-limiting rule as an outer layer. It counts at the edge before the Worker runs, so abusive traffic would not even cost a Worker invocation. Keep the binding as the inner layer: it is tested, and it travels with the code.
